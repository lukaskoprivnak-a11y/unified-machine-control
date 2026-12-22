/**
  Unimo plasma post processor for Autodesk Fusion (2D Profile cutting)

  Copyright (C) 2026  Lukáš Koprivňák

  This file may be distributed under the terms of the GNU GPLv3 license.

  Written from the public Autodesk post processor documentation, no code
  of another post is used. Plain old JavaScript on purpose (no let, =>).

  What it writes: millimetres, absolute, G0/G1/G2/G3 in XY only. M3 starts
  the whole pierce cycle of Unimo Core (safe height, touch-off, pierce
  height, Arc OK, pierce delay, cut height) with the values of the material
  chosen in Unimo Studio, M5 switches the torch off and lifts it. So the
  program has no Z and no G4: heights and delays live in one place.
  The width of the cut (kerf) is compensated by Fusion ("In computer").
*/

var PRODUCT = "Unimo";     // the only place with the name of the product

description = PRODUCT + " Plasma";
vendor = PRODUCT;
vendorUrl = "https://github.com/lukaskoprivnak-a11y/unified-machine-control";
legal = "Copyright (C) 2026 Lukas Koprivnak, GNU GPLv3";
certificationLevel = 2;
minimumRevision = 45917;
longDescription = "Plasma cutting with " + PRODUCT + " Core. Use 2D Profile with"
  + " Compensation Type 'In computer'. Heights, pierce delay and Arc OK are"
  + " handled by the machine from the material chosen in " + PRODUCT + " Studio.";

extension = "gcode";
setCodePage("ascii");

capabilities = CAPABILITY_JET;
tolerance = spatial(0.01, MM);
minimumChordLength = spatial(0.05, MM);
minimumCircularRadius = spatial(0.05, MM);
maximumCircularRadius = spatial(10000, MM);
minimumCircularSweep = toRad(0.01);
maximumCircularSweep = toRad(180);   // a full circle = two halves
allowHelicalMoves = false;
allowedCircularPlanes = (1 << PLANE_XY);

properties = {
  material: {
    title: "Material",
    description: "Name of the material as in the table of " + PRODUCT + " Studio"
      + " (only written to the header, choose it in Studio before the start).",
    type: "string",
    value: "",
    scope: "post"
  },
  thickness: {
    title: "Sheet thickness [mm]",
    description: "0 = the height of the stock in the setup.",
    type: "number",
    value: 0,
    scope: "post"
  },
  returnToZero: {
    title: "Return to X0 Y0 at the end",
    description: "Moves the torch to the work zero after the last cut.",
    type: "boolean",
    value: true,
    scope: "post"
  }
};

var xyFormat = createFormat({decimals: 3});
var feedFormat = createFormat({decimals: 0});
var infoFormat = createFormat({decimals: 2});

var powerOn = false;       // state requested by Fusion
var travel = [];           // moves with the torch off, not written yet
var cutNumber = 0;         // contours of the whole program
var sectionCut = 0;        // contours of the operation
var cutName = "";
var lastX;                 // last written position (text)
var lastY;
var lastFeed;
var lastWcs;

var LETTERS = {
  "á": "a", "ä": "a", "č": "c", "ď": "d", "é": "e", "ě": "e", "í": "i",
  "ĺ": "l", "ľ": "l", "ň": "n", "ó": "o", "ô": "o", "ö": "o", "ŕ": "r",
  "ř": "r", "š": "s", "ť": "t", "ú": "u", "ů": "u", "ü": "u", "ý": "y",
  "ž": "z", "ø": "d", "×": "x"
};

// Plain ASCII without the characters that would end or start a comment
function cleanText(text) {
  var out = "";
  var s = String(text === undefined || text === null ? "" : text);
  for (var i = 0; i < s.length; ++i) {
    var c = s.charAt(i);
    var low = c.toLowerCase();
    if (LETTERS[low] !== undefined) {
      c = c == low ? LETTERS[low] : LETTERS[low].toUpperCase();
    }
    if (c == "(" || c == ")" || c == ";" || c == "%") {
      c = " ";
    }
    if (c >= " " && c <= "~") {
      out += c;
    }
  }
  return out.replace(/\s+/g, " ").replace(/^ | $/g, "");
}

function writeComment(text) {
  writeln("(" + cleanText(text) + ")");
}

function onOpen() {
  unit = MM;
}

function sheetThickness() {
  var t = Number(getProperty("thickness")) || 0;
  if (t <= 0) {
    var box = getWorkpiece();
    t = box.upper.z - box.lower.z;
  }
  return t;
}

function writeHeader() {
  var feed = hasParameter("operation:tool_feedCutting")
    ? getParameter("operation:tool_feedCutting") : 0;
  var material = cleanText(getProperty("material"));
  writeComment(PRODUCT + " Fusion post" + (programName ? ": " + programName : ""));
  if (programComment) {
    writeComment(programComment);
  }
  writeComment("material: " + (material || "?") + " thickness "
    + infoFormat.format(sheetThickness()) + " mm"
    + (feed > 0 ? ", feed " + feedFormat.format(feed) + " mm/min" : "")
    + ", kerf " + infoFormat.format(tool.kerfWidth || 0) + " mm");
  writeln("G21 G90 G17 G40 G94");
}

function onSection() {
  if (currentSection.getType() != TYPE_JET) {
    error("Only cutting operations (2D Profile) are supported.");
    return;
  }
  if (tool.type != TOOL_PLASMA_CUTTER) {
    error("The tool of '" + operationName() + "' is not a plasma cutter.");
    return;
  }
  if (currentSection.getJetMode() != JET_MODE_THROUGH) {
    error("Cutting Mode of '" + operationName() + "' must be Through:"
      + " etching and vaporizing are not supported.");
    return;
  }
  if (currentSection.isMultiAxis()
      || !isSameDirection(currentSection.workPlane.forward,
        new Vector(0, 0, 1))) {
    error("The operation '" + operationName() + "' is not in the plane of"
      + " the sheet (check the Z axis of the setup).");
    return;
  }
  if (isFirstSection()) {
    writeHeader();
  }
  var wcs = currentSection.workOffset;     // 0 = the one active in Studio
  if (wcs > 6) {
    error("Work offset " + wcs + " is not supported, use 0 to 6"
      + " (0 = active, 1 to 6 = G54 to G59).");
    return;
  }
  if (lastWcs !== undefined && lastWcs != wcs && (wcs == 0 || lastWcs == 0)) {
    error("Work offset 0 cannot be mixed with other work offsets.");
    return;
  }
  if (wcs > 0 && wcs != lastWcs) {
    writeln("G" + (53 + wcs));
    lastX = lastY = undefined;
  }
  lastWcs = wcs;
  travel = [];
  sectionCut = 0;
  cutName = operationName();
}

function operationName() {
  return cleanText(getParameter("operation-comment", "")) || "cut";
}

function onRadiusCompensation() {
  if (radiusCompensation != RADIUS_COMPENSATION_OFF) {
    error("Set Compensation Type to 'In computer' (Passes tab of the 2D"
      + " Profile): the machine has no G41/G42, Fusion compensates the kerf.");
  }
}

// Moves with the torch off are kept until the torch is switched on: the
// ones after the last cut (lift, park) are not needed
function addTravel(x, y) {
  var sx = xyFormat.format(x);
  var sy = xyFormat.format(y);
  var n = travel.length;
  var px = n ? travel[n - 1][0] : lastX;
  var py = n ? travel[n - 1][1] : lastY;
  if (sx != px || sy != py) {
    travel.push([sx, sy]);
  }
}

function startCut() {
  ++cutNumber;
  ++sectionCut;
  writeln("(" + cutNumber + ": " + cutName + " cut " + sectionCut + ")");
  for (var i = 0; i < travel.length; ++i) {
    writeln("G0 X" + travel[i][0] + " Y" + travel[i][1]);
    lastX = travel[i][0];
    lastY = travel[i][1];
  }
  travel = [];
  writeln("M3");
  lastFeed = undefined;                    // F again after every pierce
}

function onPower(power) {
  if (power == powerOn) {
    return;
  }
  powerOn = power;
  if (power) {
    startCut();
  } else {
    writeln("M5");
  }
}

function feedWord(feed) {
  var f = feedFormat.format(feed);
  if (!(Number(f) > 0)) {
    error("The cutting feedrate of '" + operationName() + "' is 0.");
    return "";
  }
  if (f == lastFeed) {
    return "";
  }
  lastFeed = f;
  return " F" + f;
}

function onRapid(x, y, z) {
  if (powerOn) {
    error("Rapid move with the torch on in '" + operationName() + "'.");
    return;
  }
  addTravel(x, y);
}

function onLinear(x, y, z, feed) {
  if (!powerOn) {
    addTravel(x, y);
    return;
  }
  var sx = xyFormat.format(x);
  var sy = xyFormat.format(y);
  if (sx == lastX && sy == lastY) {
    return;                                // Z only: heights belong to M3
  }
  writeln("G1 X" + sx + " Y" + sy + feedWord(feed));
  lastX = sx;
  lastY = sy;
}

function onCircular(clockwise, cx, cy, cz, x, y, z, feed) {
  if (!powerOn) {
    addTravel(x, y);
    return;
  }
  if (getCircularPlane() != PLANE_XY || isHelical() || isFullCircle()) {
    linearize(tolerance);
    return;
  }
  var start = getCurrentPosition();
  var sx = xyFormat.format(x);
  var sy = xyFormat.format(y);
  if (sx == lastX && sy == lastY) {
    return;               // shorter than the resolution, never a full circle
  }
  writeln((clockwise ? "G2" : "G3") + " X" + sx + " Y" + sy
    + " I" + xyFormat.format(cx - start.x)
    + " J" + xyFormat.format(cy - start.y) + feedWord(feed));
  lastX = sx;
  lastY = sy;
}

function onRapid5D() {
  error("Multi-axis moves are not supported.");
}

function onLinear5D() {
  error("Multi-axis moves are not supported.");
}

function onDwell(seconds) {
  // the pierce delay is a part of M3
  if (!powerOn && seconds > 0) {
    writeln("G4 P" + createFormat({decimals: 3}).format(seconds));
  }
}

function onComment(text) {
  writeComment(text);
}

function onCommand(command) {
  switch (command) {
  case COMMAND_STOP:
  case COMMAND_OPTIONAL_STOP:
    if (powerOn) {
      error("A program stop is not allowed while the torch is on.");
      return;
    }
    writeln("M0");
    return;
  case COMMAND_POWER_ON:                   // done by onPower
  case COMMAND_POWER_OFF:
  case COMMAND_LOCK_MULTI_AXIS:
  case COMMAND_UNLOCK_MULTI_AXIS:
  case COMMAND_BREAK_CONTROL:
  case COMMAND_TOOL_MEASURE:
    return;
  }
  onUnsupportedCommand(command);
}

function onSectionEnd() {
  if (powerOn) {                           // never leave the torch on
    onPower(false);
  }
  travel = [];
}

function onClose() {
  if (cutNumber == 0) {
    error("There is nothing to cut in the program.");
    return;
  }
  if (getProperty("returnToZero")) {
    writeln("G0 X0 Y0");
  }
  writeln("M30");
}
