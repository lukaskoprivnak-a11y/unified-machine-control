# Unimo Studio – profiles (tubes and rectangular tubes): operator guide (version 0.8.1)

This guide describes the **Profile** mode of Prepare and Operation. From
**0.8.0** profiles are burned in the simulation (chapter 4e); on a real machine
it stays blocked until the administrator allows it. You prepare profiles, lay
them out on bars, price them and watch the **simulation** (the drawing sends
nothing to the machine).

## 1. Switching the mode
The switch **Sheet | Profile** is at the top of Prepare and Operation. The mode
is one for the whole system and cannot be switched while a program runs. Sheet
works as before.

## 2. The cards of Prepare in Profile mode
The cards are the same, in the same order, as for a sheet:

1. **Import** – load a STEP file with a tube or a rectangular tube. Check the
   recognised sizes (diameter/width, wall, length, end angles, holes) and save.
2. **Shapes** – enter a tube or rectangular tube by its dimensions, without
   STEP: sizes, wall, length, the angles of both ends (0° = square cut), holes
   (diameter, position from the start, direction). For a rectangular tube choose
   which side the slanted cut runs across. Wrong values are explained and
   nothing is saved. The same record as after a STEP import is saved.
3. **Parts** – the saved profiles: count (− and + buttons, or a number),
   **Open** (edit), **Remove**, the check box = part of the plan. Totals of
   pieces, metres and approximate kilograms are below.
4. **Layout** – pieces on bars, see section 3.
5. **Torch / nozzle** – cutting parameters by material and wall (current, feed,
   pierce delay, height, kerf). The sample values are **made up** – change them
   for your source. Below you see which row applies to which profile.
6. **Export / Cut** – NC code is **not generated** for profiles yet, the
   buttons are blocked and the page says why. The simulation is here (section 4).
7. **Price** – price per metre or kilogram, cuts (straight and slanted),
   handling. One offer can have sheets and profiles. Rates are visible only to a
   user with the right.
8. **Remnants** – the stock of bar remnants by profile, material, length and
   place.

## 3. Layout on bars (3D)
* Every bar (6 m by default) is drawn whole, always fitted to the screen width,
  with the **real parts** (holes, slanted ends); every part has its number and
  length. The **remainder** and the **chuck** (the last 150 mm) are visible. The
  cross size of the bar is enlarged for readability – this is written under the
  picture, lengths are to scale.
* **Tap a part** to open its detail: rotate by dragging a finger (mouse), zoom
  with two fingers (wheel). **Whole bar** shows the whole bar, **Piece** goes
  back to the part.
* **Moving:** grab a part (or a pair) and drop it on another place of the same
  bar or on another bar of the same profile and material (also on the zone "New
  bar"). Cuts, remainder, stages and price are computed again **at once**. Without
  dragging use the buttons **Move left/right** and the choice **To bar**.
* **Pair / single pieces:** slanted pieces lie in pairs (A and B) with one shared
  slanted cut. "Move a pair together" keeps them together. "Move single pieces"
  splits a pair – the program then shows **how many mm more bar is consumed**.
* If a part **does not fit** on the bar, the move is refused with the reason
  (how much is needed and how much is free) and nothing changes.
* **Sort automatically** returns the automatic order, **Undo** undoes the last
  step. The manual order is **saved** and never changes by itself.
* Below the picture are the table of all cuts and the PDF of the cutting plan.

## 4. Operation: the table and the simulation
In Operation in Profile mode you see the **whole table** with the bar, the torch
and the chuck (the table size comes from the machine configuration). The bar
lies along X on the table, its free end under the torch, the rest sticks out
beyond the table. **One bigger picture** and the **Whole bar / Torch** button
switch the view (Whole bar: the table, the whole 6 m bar, the chuck and the
torch, nothing clipped; Torch: the detail to scale). The text about the stage
and the cut is on the picture itself and above it, so you see it without
scrolling. There is **one** short notice on top (SIMULATION, nothing is sent,
START and NC code of profiles are blocked). Labels do not overlap.

* **Play / Pause / From the start**, speed 1×, 5×, 20×, 100×, the **time
  slider**, **Jump to a cut**. You see the torch, its path, the bar turning,
  the burned cuts and the dropped parts. On a rectangular tube the torch rises
  at the corners.
* **Stages:** the part over the table within the burn window (2 500 mm from the
  free end by default) is burned, the bar is pushed inward by the burned length
  and the work goes on. The table shows the number of stages and the push
  positions (for a 6 m bar and a 2 500 mm window it can be three).
* **Scene set-up:** axis height above the table (150 mm), position of the bar
  across the table, the side it sticks out, the window length. The program
  **warns** if the bar would touch the table when turning, leave the table, the
  window is longer than the torch reaches, or a part cannot be reached.
* The picture is always marked **SIMULATION**. Nothing is sent to the machine,
  START for profiles is blocked also on the server.
* **E-STOP, STOP, START and PAUSE** stay in the same place, the 3D never covers
  them.

## 4a. Axis A and auxiliary axes (from 0.7.2)
A machine without these axes behaves exactly as before. Axis A and auxiliary
axes are created by giving a motor output a job in the **wizard (Board step →
Motor outputs)**. The number of outputs comes from the chosen board (M8P: M1 to
M8).

* **Jobs of the outputs:** unused, X, X2 (second gantry motor), Y, Y2, Z, Z2,
  rotary axis A, auxiliary linear axis (mm), auxiliary rotary axis (°). You
  name an auxiliary axis yourself (e.g. Bar feed, Table). One output drives one
  motor and X, Y, Z or A has one job each: a taken output or role is greyed
  out and says why. A pin typed twice is refused. The drawn board shows what
  each output does.
* **Axis set-up:** a rotary axis has **steps per degree** and a field for the
  **gear**, not steps per mm; driver, microstepping, direction, speed,
  acceleration, backlash, range (linear) and homing (none / min / max end
  switch). Axis A has no end switches. X + X2 have two end switches to square
  the gantry.
* **Operation:** only the axes that are set up are shown: position, **Zero**
  and manual moves. Axis A: turns of 0.1° / 1° / 10° / 90°, **Turn to**
  0 / 90 / 180 / 270° and **Levelling the joker by touch** (Touch 1, Touch 2,
  Compute the tilt, Level: the tilt is computed from two touches of the top
  wall and axis A is corrected by it). Auxiliary axes move **by hand only** in
  this version, no program drives them.
* **Torch guard:** axis A turns only when the torch is above the highest point
  of the profile while it turns plus a reserve. Otherwise the core **refuses
  the turn and explains why** (also for the API and the console, not only for
  Studio).
* **Settings → Axes:** the geometry of axis A (Y position, height above the
  table, reserve, largest radius, non-cuttable length and largest diameter of
  the chuck), **Measure the axis by touch** and **Calibrating the gearbox**
  (turn by an angle, enter what really happened, you get the corrected value
  and write it to the config after a backup).
* **E-STOP, STOP and limits:** E-STOP and STOP work without a login and stop
  these axes too; moving them needs a login; limits and the torch guard apply
  to all.
* **Simulation on the VM:** set axis A and the auxiliary axes in the wizard with
  **Use in the simulation** (on a simulated machine the wizard **never** writes
  the config of a real board). The command `SIM_PROFILE Y= Z= TILT= [WIDTH=]
  [AXIS=a] [OFF=1]` creates a virtual tilted top wall of a profile for the
  touch; the probe has to be verified first (Probing → Verify the input, in the
  simulation with `SIM_INPUT`).
* **START and NC code of profiles** stay blocked until 0.8.0.

## 4b. Machine dimensions, A2, surface speed (from 0.7.3)
* **The machine dimensions** come from the core (`[cnc_axis a]` in the
  config): the work area (zero = its corner), the height and position of the
  bar axis, the front chuck (bore, where the rollers begin, radius of the
  turning parts). On the VM the simulation takes them from
  `scripts/sim-profile-machine.sh` (dimensions of the 3D model of the
  machine). Everything can be changed in Operation and in Settings → Axes; a
  value you change stays, the others follow the machine. Do not use them on a
  real machine before they are measured.
* **A2:** the second motor of axis A (the rear chuck). In the wizard an output
  can be given the role "A2"; both motors get their steps at the same moment
  and one stop, E-STOP or a fault stops both.
* **Collision with the front chuck:** the core does not let the gantry go
  beyond by height (the carriage from 308 mm reaches 125 mm, the beam from 370 mm 230 mm; chuck rollers from X 2650 up to 308 mm, higher parts from X 2701 up to 345 mm; 25 mm gap), with these assumptions X 2500, for
  every client. The limit is red in 3D.
* **Surface speed:** the simulation computes how fast axes A/A2, Y and Z must
  go at the wanted cutting speed (with the 1605 Z screw). The real speed is
  shown while burning; below 50 % a warning appears. The axis limits
  (Operation → Axis limits) are assumptions so far.
* **Joker** ("By the walls" is the default): "Smooth" (A turns round the corners, Y and Z go on a circle about
  the centre of the corner) or "By the walls" (the bar stands, a wall is
  burned corners included, the torch goes out and up, A turns by 90 deg and
  it pierces again).
* **Slanted cut (Prepare → Cutting plan):** the choice "Piece A / B fits
  without overhang" moves the cut by `wall * tan(a) * cos(azimuth)`; the
  lengths 500 / 460 change and the original ones are in brackets.
* **Supports and pause:** supports (X:width) are drawn in the simulation and
  the torch does not cut through them; "Pause before separating a piece"
  inserts a pause with the torch off. THC is off for profiles. Details and the
  table: `docs/design/vedenie-horaka-rychlosti.md`.

## 4d. Axes in Operation (from 0.7.5)
* **Position:** under X, Y, Z all the extra axes (A, auxiliary) are shown the
  same way: name, value in mm or °, **Zero**. "position unknown" after start
  and "+ A2" (the second motor of axis A) are only small marks by the name.
* **Manual move:** choose the axis and the step (0.1 / 1 / 10, plus 90° for a
  rotary axis) and press **−** or **+**. For axis A one row holds **Turn to
  0 / 90 / 180 / 270°**. **Levelling the chuck jaw by touch** is only in
  Profile mode. In Sheet mode the extra axes are folded under "Extra axes".
* **Names with accents** ("Posuv tyče", "Stôl") are allowed; in the config
  file the section has an ASCII name and the displayed name is the `label` line.
* **START in Profile mode** stays blocked: "Axis A is set up, it only turns by
  hand for now. Automatic burning of profiles comes in version 0.8.0." When
  axis A is not set up the message is "Set up the rotary axis first" with a
  button to Settings → Axes.

## 4e. Burning profiles (from 0.8.0)
Burning profiles runs **in the simulation on the VM**; on a real machine it is
blocked until the administrator allows it explicitly (below).

* **The panel "Burning the profile"** is in Operation, Profile mode. At the
  top: where the machine is (simulation / real machine and what is allowed),
  **checks before START** (material, X Y Z homed, zero of axis A, bar height by
  touch, for a joker the levelling by touch at two places, collisions and
  ranges). What is missing is listed; the buttons stay locked meanwhile.
* **Dry run** (torch off) is offered first for a new program. The server
  blocks the torch output for it (no M3/M4/M5 allowed in the program).
* **START stage N** sends the program of the stage to the machine and starts it.
  The pierce cycle and Arc OK work as for a sheet. The bar turns between cuts
  only with the torch up. **PAUSE, STOP, E-STOP** and a lost arc stop axis A
  (A2) too and switch the torch off.
* **Stages:** the burning window is at most 2,500 mm from the free end by
  default. After the window is burned the torch goes off and up. Studio says
  **how many mm to push the bar by hand** and waits for "Pushed, continue".
  Then **Touch** finds the new end of the bar and the height; for a joker it
  also levels the bar by touching at two places; after the check ("Checked,
  continue") the next stage starts.
* **Interrupted?** "Continue from the start of the cut" burns the interrupted
  cut again from its beginning.
* **Order and shape of the cuts:** first the holes of a piece, then the
  separation. Tube: square cut (axis A turns once round + 3 mm overlap),
  slanted cut (any direction of the lean), holes (also "through both walls":
  first the walls that face the torch, then the bar turns by 180 deg and the
  other walls are burned). Joker (also with holes in the flat walls and a
  slanted cut in any direction): **By the walls** by default (the
  wall is burned including the corners, the torch goes off and up, the bar
  turns by 90 deg), optionally **Smooth** (the bar turns in the corner while
  the torch follows the arc). X, Y, Z and A move at once at the speed on the
  surface; every axis has its own limits (axes settings).
* **Live display:** torch position, axis A, stage and time left; the work log
  and the price record the pieces really burned.
* **Real machine – two separate permissions of the administrator** (Settings →
  Access, off by default): **Allow dry run of profiles** and **Allow burning of
  profiles**. Without them the server does not start a profile program. How the
  simulation is told from a real machine: see `docs/design/palenie-profilov.md`.
* **Axis A test on the table** (Settings → Axes, axis A): turns only A (and
  A2), slowly, by the chosen angle (±10 / ±45 / ±90 deg), without moving X, Y,
  Z and without homing them. If Z is not homed the torch height is not
  checked: test without a bar or with the torch taken off.

### Fixes and additions in 0.8.1
* **Machine coordinates.** A profile program runs in machine coordinates
  (independent of G54-G59); heights are computed from the axis of A (axis
  height above the table + bar radius + cutting height). Before START Studio
  checks the program against the axis ranges of the machine.
* **Safe heights from the top of the bar.** The torch never descends fast
  below the top of the bar plus a reserve; the pierce in path mode starts
  above the bar (no plate touch cycle) and after M5 the torch lifts to a safe
  height measured from the bar, not from the grate. Turning A by hand during a
  program stays forbidden; only the running program turns the path mode on.
* **The height of the bar is measured by a touch.** The check "Bar height
  measured by touch" is met only after a successful touch (`CNC_AXIS_TOUCH
  MODE=axis`); a new bar, a push of the bar, a re-home or a geometry change
  clears it. The bar radius is set from the profile automatically. The
  **Measure height by touch** button does the whole measurement (in the
  simulation it creates a virtual bar and verifies the probe input itself).
  A joker is turned to A = 0 (nearest full turn) first.
* **After STOP, an error or a cancel** the path mode of A is always switched
  off (also after a program error) and A can be turned by hand; HOLD keeps the
  path mode and the program goes on from where it stopped. In the Profile mode
  the Resume button works after HOLD.
* **Cancel** no longer reports "Unknown command: CANCEL_PRINT" (PAUSE, RESUME
  and CANCEL_PRINT are always known to the core).
* **Stages:** after the measurement between two stages Studio goes on with the
  next stage (it no longer returns to stage 1).
* **New in 0.8.1:** holes in the flat walls of a joker, a slanted cut in every
  orientation, holes through both walls (see chapter 4e above).
* **Still unfinished:** START on a real machine stays blocked; the end-of-bar
  touch, the timing of holes in the simulation and the hole positions of a
  flipped piece are verified only on the machine.

## 4f. Operation in Profile mode, simplified (from 0.8.2)
Operation in Profile mode looks and works like Operation for a sheet.

* **Centre: the 3D view only** (as big as for a sheet). It shows the table, the
  bar, the chuck and a bright torch at the real position of the machine, live
  during a jog, a dry run and burning; the bar turns with axis A. Finished cuts
  are green, the current one orange, the remaining ones blue. Buttons in the
  corner of the view: **Whole table**, **Follow torch** (switched on when a
  program starts; the torch never leaves the frame or hides behind the bar) and
  **Labels** (labels in the scene, off by default).
* **Left:** axis position, Zero, Home. **Right:** jog, correction, plasma; Bar
  feed and Table only if they are set up in the machine.
* **Narrow line at the bottom:** part name, material and wall, stage 1/2, cut
  2/5, time and progress. Before the start only the first condition that is not
  met, with the button that solves it ("Measure the bar height", "Set zero of
  A", "Open the torch table"...), or "Ready". Tap the line to open all the
  conditions. Between the stages it gives the exact push of the bar and the
  confirm button. An interrupted cut offers "Continue from the start of the
  cut" by itself.
* **Big buttons below:** Dry run, START, PAUSE, STOP (one START only). All the
  safety checks stay. Everything fits without scrolling at 1280x1024 and on an
  iPad in landscape.
* **Simulation playback** (slider, speeds), the table of stages, the choice of
  a cut and the scene settings are in **Prepare -> Export / Burn**.

### Material is required (0.8.2)
* A STEP import has a **required material** (chosen from the materials of the
  Torch / nozzle table); the part is not saved without it. An old part without
  a material is asked for it when opened; it is never filled in silently (the
  "Choose material" button in the line opens it).
* "The torch table has no row" names the part, the material and the wall and
  has a button that opens the table. The values of the table (current, feed,
  pierce, height, kerf) are used in the burning program; after a change the
  check and the program are rebuilt at once and an old dry run is not valid.
* The top bar in Profile mode shows the material and the wall of the profile.

## 4c. List of axes and the preset "My machine" (from 0.7.4)
Add axes in the **list of axes** without going back to the Board step: in the
wizard it is step 8 "Axes and motor outputs", and the same list opens from
**Settings → Axes → "Axes and outputs: + Add axis"** without walking through
the wizard.

* The **counter** at the top shows the used outputs of the board, e.g. "6 of
  8". The number comes from the chosen board (M8P: M1 to M8) and all of them
  can be used.
* **+ Add axis:** choose the role (X, X2, Y, Y2, Z, Z2, A, A2, auxiliary
  linear or rotary axis) and the output; an auxiliary axis gets a name. A role
  that exists already, or a second motor without its main axis, is greyed
  with the reason. An output cannot be chosen twice.
* **Axis card:** the output (changing it moves the motor to another free
  output), the direction (Normal / Inverted), **Edit** and **Remove**. The
  main axes X, Y, Z cannot be removed (the machine needs them), only moved.
  Removing A removes A2 too.
* **Parallel motors** (X2, Y2, Z2, A2) take over the settings of the main axis
  (step, current, driver, gearing); only their output and direction are their
  own.
* **Use in the simulation** (in the list or in the summary) writes the axes
  into the simulated machine; after the core restarts they show in Operation
  (A, A2 and the auxiliary axes) and survive a restart. X2, Y2, Z2 are motors
  of the axes X, Y, Z.
* **Preset "My machine":** one button gives X, X2, Y, Z, A, A2 on M1–M6, steps
  and gearing from the 3D model (X 16.977 / Y 48 / Z 320 st/mm, A 26.667
  st/deg at 6:1), motors 2.0 A, dimensions X −42…2542, Y −10…1260, Z 294.
  Everything can be changed. The dimensions are for the simulation: measure
  the real machine first.
* The axis A screen: "Workpiece diameter" is there with an explanation (it
  gives the safe torch height while A turns). The wizard behaves the same on
  an iPad in landscape, in portrait and at 1280 × 1024: a long form scrolls,
  nothing is cut off.
* **Collision with the front chuck:** the clearance in X (`keepout_gap`) and
  the vertical clearance (`keepout_zgap`, 5 mm by default) are separate
  numbers.

## 5. 3D or 2D
The drawing is computed **on the device where Studio is open**, offline and with
no foreign library. A weak device (a Raspberry with a touch screen) uses a
simple 2D view. The choice is in **Settings → General → View of profiles**
(Auto / Always 3D / Always 2D).

## 6. Version numbering
A test version on the VM is `vX.Y.Z-rc`; the Raspberry gets the same code as the
stable `X.Y.Z` only after approval. 0.8.0 = fully prepared profile cutting,
0.9.0 = control of the sliding table, 1.0.0 = final.

## 7. Version 0.8.3: machine, import, shapes, nozzles, plate position
* **Settings -> Machine** (since 0.8.5 it only reads `machine.cfg`): every value of the machine with its section and key, and the GLB model (uploaded and simplified; nodes are assigned to the axes, known names `os_X`, `os_Y`, `os_Z`, `os_A` automatically). The dimensions of the machine live **only in `machine.cfg`** (sections `[table]`, `[plate_stop N]`, `[chuck]`), see `docs/guide-machine-cfg.md`. Export / import of a profile and the button "Apply to the core" are gone.
* **The type of the task** is chosen only in the **Shapes** card (Sheet / Profile); the program remembers it. Prepare cards: Import, Shapes, Layout, Torch / nozzle, Export / Burn, Price, Remnants.
* **Import:** several DXF and STEP files at once; a list under the button with a preview, type (sheet / tube / joker), size, material (required), count, Include, Open, Remove. A bent sheet is refused with an explanation.
* **Profile shapes:** each end separately: straight, slanted (angle + turn) or **saddle on a tube** (the other tube's diameter, angle, 0 deg = T). A picture, the depth of the saddle and the gap at the wall are shown. Holes: circle / square / rectangle. A live 3D preview with dimensions. Impossible shapes are refused with a reason.
* **Torch / nozzle:** choose **What is mounted**; add, copy and edit assemblies. The program says "Set 45 A on the source" (it does not set the current). Without a row for the material and thickness START is blocked and a button opens the table. Sample values are confirmed with a button.
* **The plate in the machine** (Layout): the plate lies in the corner of the stops; drag it, turn it, enter the exact position. The torch must stay at least 20 mm from the stops. Off the stops the corner and turn must be found before cutting (three points). The plate is shown in the machine view (Layout and Operation). The program touches the plate at points inside it (away from the cuts, edges and stops); if the plate is not where it should be, the core stops the motion and says so. While a bar is in the chuck the plate must be off the table, and the other way round.
