// Unimo Studio: main screen logic
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { Api, needsLogin } from './api.js';
import * as settings from './settings.js';
import { splitLines } from './console-input.js';
import { t, applyTo, loc } from './i18n.js';
import { parse, lineAt, segAt, setTiming, segDone } from './gcode.js';
import { machineParams, toolParams, timeLeft } from './job-time.js';
import { atPierce, isEstop, phaseKey, plainReason, standsStill }
  from './torch-state.js';
import { Preview } from './preview.js';
import { Files } from './files.js';
import { Probe } from './probe.js';
import { Store } from './store.js';
import { Access } from './access.js';
import { Materials } from './materials.js';
import { Prepare } from './prepare.js';
import { History } from './history.js';
import { isEdgeStartProgram } from './speed-test.js';
import { icon, fillIcons } from './icons.js';
import { Updates } from './updates.js';
import { ConfigEditor } from './config.js';
import { SheetMap } from './sheetmap.js';
import { PrinterPanel } from './printer.js';
import { MillPanel } from './mill.js';
import { PowerMenu } from './power.js';
import { ResumePanel, programName } from './resume.js';
import { SetupWizard } from './setup.js';
import { Boot } from './boot.js';
import { bindEstop, StopDialog } from './stop.js';
import { StartCheck } from './start-check.js';
import { initKiosk } from './kiosk.js';
import { Help } from './help.js';
import { OfferStore } from './offer-store.js';
import { OfferEditor } from './offer-editor.js';
import { CompanyForm } from './offer-company.js';
import { MachineAssets } from './machine-view.js';
import { MachineForm } from './machine-ui.js';
import { DEFAULT_VIEW } from './machine-profile.js';
import { WorkMode } from './work-mode.js';
import { ProfileView } from './profile-view.js';
import { BurnPanel } from './profile-burn-ui.js';
import { ProfileRun } from './profile-run.js';
import { ProfileLive } from './profile-live.js';
import { AxesUi } from './axes-ui.js';

const AXES = ['X', 'Y', 'Z'];
const KEEPALIVE_MS = 100;
const JOG_F = 1200;
const JOG_F_FAST = 4000;
const MM_PER_IN = 25.4;
const $ = (id) => document.getElementById(id);

const api = new Api();
const preview = new Preview(document.getElementById('pv-canvas'));
const ok = () => ready();
let files = null;
let probe = null;
let materials = null;
let prepare = null;
let workMode = null;
let profileView = null;
let workLog = null;
let updates = null;
let cfgEditor = null;
let axesUi = null;
let wizard = null;
let plasmaMarkup = '';
let sheetMap = null;
let printer = null;
let mill = null;
let power = null;
let resume = null;
let resumeStart = null;
let offers = null;
let offerEditor = null;
let companyForm = null;
let machineForm = null;
const store = new Store(api);
const machineAssets = new MachineAssets(store, api);
// the turn of the machine view that the user saved (or the default of the
// machine profile)
const savedMachineView = () => {
  const v = String(settings.get('mview') || '').split(',').map(Number);
  if (v.length === 2 && v.every(Number.isFinite)) {
    return { yaw: v[0], pitch: v[1] };
  }
  return machineAssets.saved() ? DEFAULT_VIEW : null;
};
initKiosk();       // kiosk: no pointer until a real mouse moves
const access = new Access(store, api);
api.token = () => access.token();
const ui = {
  tab: 'run', jogStep: 1, jogFast: false, jogTimer: null,
  setSection: 'general', kp: null, branding: {}, lastJobState: '',
  idleTimer: null, file: '', prog: null, progFile: null,
};

// ------------------------------------------------------------ helpers
function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;',
    '>': '&gt;', '"': '&quot;' }[c]));
}

function toUnits(mm) {
  return settings.get('units') === 'in' ? mm / MM_PER_IN : mm;
}

function fmtLen(mm) {
  if (mm === undefined || mm === null || isNaN(mm)) return '–';
  const inch = settings.get('units') === 'in';
  return toUnits(mm).toFixed(inch ? 4 : 3);
}

function fmtTime(s) {
  if (!isFinite(s) || s < 0) return '–';
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + sec;
}

function setHtml(el, html) {
  if (el.dataset.html === html) return false;
  el.innerHTML = html;
  el.dataset.html = html;
  return true;
}

// The type reported by the core wins; while the core is not running
// (no board yet) the type remembered from the setup wizard is used
function machineType() {
  return (api.status.machine || {}).type
    || store.get('machine_type', '') || wizardMachine() || 'printer';
}

// Machine type chosen in an unfinished setup wizard
function wizardMachine() {
  try {
    const p = store.get('setup_progress_v2', null);
    const o = typeof p === 'string' ? JSON.parse(p) : p;
    return o && ['printer', 'mill', 'plasma', 'laser', 'arm']
      .includes(o.machine) && o.step >= 3 ? o.machine : '';
  } catch (e) { return ''; }
}

// Remember the type the core reports (guarded: one write per change)
function rememberMachineType() {
  const ty = (api.status.machine || {}).type;
  if (ty && ty !== store.get('machine_type', '')
      && ty !== rememberMachineType.sent) {
    rememberMachineType.sent = ty;
    store.set('machine_type', ty).catch(() => {});
  }
}

// Backend of the machine: the Unimo core, or a FluidNC board through
// the bridge (link/fluidnc), which lists what it cannot do
function fluidnc() {
  // Before the board answers (unplugged, wrong address) the bridge still
  // identifies itself: Settings -> Machine keeps the setup wizard
  return (api.status.machine || {}).backend === 'fluidnc'
    || (api.info || {}).app === 'Unimo FluidNC bridge';
}

function feature(name) {
  const f = (api.status.machine || {}).features;
  return !f || f[name] !== false;
}

// Features that depend on the backend (Settings / Machine)
const FEATURE_ROWS = [
  ['ft_motion', null], ['ft_probe', 'probe'],
  ['ft_program', null], ['ft_check', 'program_check'],
  ['ft_torch', null], ['ft_arc_ok', 'arc_ok'], ['ft_thc', 'thc'],
  ['ft_sheet_map', 'sheet_map'], ['ft_profile_split', 'profile_split'],
  ['ft_materials', 'materials_apply'], ['ft_tools', 'tool_table'],
  ['ft_config', null]];

function ready() {
  return api.connected && (api.status.webhooks || {}).state === 'ready';
}

// STOP of a program: holds the machine, then asks
const stopDialog = new StopDialog(api, { esc, cnc: () => isCnc(),
  plasma: () => machineType() === 'plasma', send: (s) => send(s),
  mayAct: () => access.mayAct(), askLogin: () => loginOnly(),
  goOn: () => goOn() });

// Material and simulated sheet before a start or a resume
const startCheck = new StartCheck({ api, esc, type: () => machineType(),
  len: (mm) => (settings.get('units') === 'in'
    ? Number(toUnits(mm).toFixed(3)) + ' in' : Number(mm.toFixed(2)) + ' mm'),
  speed: (v) => Math.round(toUnits(v))
    + (settings.get('units') === 'in' ? ' in/min' : ' mm/min'),
  materials: () => materials.list().map((m) => m.name).filter(Boolean),
  applyMaterial: (name) => useMaterial(name), toast: (x) => showError(x),
  // the assembly mounted on the torch must have values for the plate job
  nozzleProblem: () => (prepare && !workMode.isProfile()
    ? prepare.nz.problem(prepare.torchJobs()) : ''),
  plateProblem: () => (prepare && !workMode.isProfile() && prepare.parts.length
    ? prepare.pl.problem() : ''),
  openPlate: () => { showTab('prepare'); prepare.go('nest'); },
  openNozzle: () => { showTab('prepare'); prepare.go('torch'); } });

// Sets a material and waits until the core reports it
async function useMaterial(name) {
  if (!await materials.applyByName(name)) return false;
  const want = name.replace(/"/g, "'").slice(0, 64);
  for (let i = 0; i < 20; i += 1) {
    if ((api.status[api.toolName()] || {}).material === want) return true;
    await new Promise((ok) => { setTimeout(ok, 100); });
  }
  return false;
}

// Resume of the held program
async function goOn() {
  if (!await startCheck.resume()) return;
  stopDialog.close();
  send(isCnc() ? 'CNC_RESUME' : 'RESUME');
}

function send(script) {
  return api.gcode(script).catch(() => {});
}

function beep(freq) {
  if (!settings.get('sound')) return;
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch (e) { /* no audio */ }
}

// ------------------------------------------------------------ confirm dialog
function confirmBox(text) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'modal-back';
    box.innerHTML = '<div class="modal" role="dialog" aria-modal="true">'
      + '<p></p><div class="row"><button class="grow" data-a="0">'
      + esc(t('cancel')) + '</button><button class="grow b-accent" '
      + 'data-a="1">' + esc(t('confirm')) + '</button></div></div>';
    box.querySelector('p').textContent = text;
    box.addEventListener('click', (ev) => {
      const a = ev.target.dataset.a;
      if (a === undefined && ev.target !== box) return;
      box.remove();
      resolve(a === '1');
    });
    document.body.appendChild(box);
    box.querySelector('[data-a="1"]').focus();
  });
}

// Name of the main config file the core loads (machine.cfg; an install
// from before v0.3.0 may still run printer.cfg until it is migrated)
function mainConfig() {
  const f = String((api.info || {}).config_file || '').split('/').pop();
  return f || 'machine.cfg';
}

// ------------------------------------------------------------ homing
// A machine without fitted limit switches cannot home: instead of the raw
// firmware error the user gets the reason and the offer to declare the
// current position (SET_KINEMATIC_POSITION) with a warning.
const HOME_FAIL = /no trigger on|still triggered|endstop|homing failed/i;

function modalHtml(inner) {
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'modal-back';
    box.innerHTML = '<div class="modal" role="dialog" aria-modal="true">'
      + inner + '</div>';
    box.addEventListener('click', (ev) => {
      const a = ev.target.dataset && ev.target.dataset.a;
      if (a === undefined && ev.target !== box) return;
      const vals = {};
      box.querySelectorAll('input').forEach((i) => { vals[i.name] = i.value; });
      box.remove();
      resolve(a === '1' ? vals : null);
    });
    document.body.appendChild(box);
    const b = box.querySelector('[data-a="1"]');
    if (b) b.focus();
  });
}

async function noEndstopsDialog(why, detail) {
  const th = api.status.toolhead || {};
  const lo = th.axis_minimum || [0, 0, 0];
  const hi = th.axis_maximum || [0, 0, 0];
  const cur = (th.position || [0, 0, 0]);
  const inp = (n, v) => '<label>' + n + '<input name="' + n.toLowerCase()
    + '" inputmode="decimal" value="' + esc(String(Math.round(v * 1000)
      / 1000)) + '"></label>';
  const vals = await modalHtml('<h3>' + esc(t('home_none_h')) + '</h3><p>'
    + esc(t(why === 'config' ? 'home_none_cfg' : 'home_none_fail')) + '</p>'
    + (detail ? '<details><summary>' + esc(t('details')) + '</summary><pre'
      + ' class="mono">' + esc(detail) + '</pre></details>' : '')
    + '<p><b>' + esc(t('home_none_set')) + '</b></p><div class="row">'
    + inp('X', cur[0]) + inp('Y', cur[1]) + inp('Z', cur[2]) + '</div>'
    + '<p class="warn-box">' + esc(t('home_none_warn')) + '</p>'
    + '<div class="row"><button class="grow" data-a="0">' + esc(t('cancel'))
    + '</button><button class="grow b-accent" data-a="1">'
    + esc(t('home_none_btn')) + '</button></div>');
  if (!vals) return;
  const n = (k, d) => { const v = Number(String(vals[k]).replace(',', '.'));
    return isFinite(v) ? v : d; };
  const pos = [n('x', cur[0]), n('y', cur[1]), n('z', cur[2])];
  const clamp = (v, i) => Math.min(hi[i] > lo[i] ? hi[i] : v,
    Math.max(lo[i] < hi[i] ? lo[i] : v, v));
  const c = pos.map(clamp);
  await api.gcode('SET_KINEMATIC_POSITION X=' + c[0] + ' Y=' + c[1]
    + ' Z=' + c[2]).catch((e) => showToast(e.message));
}

async function homeAll() {
  const m = api.status.machine || {};
  if (m.endstops === false) { await noEndstopsDialog('config'); return; }
  try {
    await api.gcode('G28', true);
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (HOME_FAIL.test(msg)) await noEndstopsDialog('failed', msg);
    else showToast(msg);
  }
}

// ------------------------------------------------------------ motor test
// A short move of one axis there and back, for the first test of a motor
// and its driver. Works without homing: the axis position is declared
// first (SET_KINEMATIC_POSITION) and the user confirms a warning. It runs
// only on the press of the confirm button, never by itself.
const MT_MAX_MM = 50;
async function motorTest() {
  if (!ready()) { showToast(t('mt_not_ready')); return; }
  if (jobRunning()) { showToast(t('busy_job')); return; }
  const th = api.status.toolhead || {};
  const homed = String(th.homed_axes || '');
  const vals = await modalHtml('<h3>' + esc(t('mt_h')) + '</h3><p>'
    + esc(t('mt_p')) + '</p><div class="row"><label>' + esc(t('mt_axis'))
    + '<input name="axis" value="X" maxlength="1" inputmode="text"></label>'
    + '<label>' + esc(t('mt_dist')) + '<input name="dist" value="10" '
    + 'inputmode="decimal"></label><label>' + esc(t('mt_speed'))
    + '<input name="speed" value="5" inputmode="decimal"></label></div>'
    + '<p class="warn-box">' + esc(t('mt_warn')) + '</p>'
    + (homed.length >= 3 ? '' : '<p class="warn-box">' + esc(t('mt_unhomed'))
      + '</p>')
    + '<div class="row"><button class="grow" data-a="0">' + esc(t('cancel'))
    + '</button><button class="grow b-accent" data-a="1">'
    + esc(t('mt_go')) + '</button></div>');
  if (!vals) return;
  const axis = String(vals.axis || '').trim().toUpperCase();
  const num = (v) => Number(String(v).replace(',', '.'));
  const dist = Math.min(MT_MAX_MM, Math.abs(num(vals.dist)));
  const speed = Math.min(20, Math.abs(num(vals.speed)));
  if (!['X', 'Y', 'Z'].includes(axis) || !(dist > 0) || !(speed > 0)) {
    showToast(t('mt_bad')); return;
  }
  const i = 'XYZ'.indexOf(axis);
  const lo = (th.axis_minimum || [])[i];
  const hi = (th.axis_maximum || [])[i];
  let cur = (th.position || [0, 0, 0])[i] || 0;
  if (!homed.toLowerCase().includes(axis.toLowerCase())) {
    // declare the axis position: far enough from the limit for the move
    if (isFinite(hi)) cur = Math.min(cur, hi - dist);
    if (isFinite(lo)) cur = Math.max(cur, lo);
    try {
      await api.gcode('SET_KINEMATIC_POSITION ' + axis + '=' + cur);
    } catch (e) { showToast(e.message); return; }
  } else if (isFinite(hi) && cur + dist > hi) {
    showToast(t('mt_limit')); return;
  }
  const f = Math.round(speed * 60);
  try {
    await api.gcode('SAVE_GCODE_STATE NAME=studio_mtest\nG91\nG1 ' + axis
      + dist + ' F' + f + '\nM400\nG1 ' + axis + (-dist) + ' F' + f
      + '\nM400\nRESTORE_GCODE_STATE NAME=studio_mtest', true);
    showToast(t('mt_done'));
  } catch (e) { showToast(e.message); }
}

// ------------------------------------------------------------ state
function machineState() {
  const st = api.status;
  const wh = st.webhooks || {};
  const cs = st.cnc_safety || {};
  const cm = st.cnc_motion || {};
  if (!api.connected) return 'offline';
  if (wh.state === 'shutdown' || wh.state === 'error') {
    return cs.state === 'estop' || isEstop(wh.state_message)
      ? 'estop' : 'alarm';
  }
  if (wh.state !== 'ready') return 'startup';
  if (cs.state === 'needs_homing') return 'needs_homing';
  if (cm.state && cm.state !== 'idle') return cm.state;
  const ps = (st.print_stats || {}).state;
  if (ps === 'printing') return 'run';
  if (ps === 'paused') return 'held';
  return 'ready';
}

const PILL_CLASS = { ready: 'p-ok', idle: 'p-ok', run: 'p-run',
  jog: 'p-run', hold: 'p-warn', held: 'p-warn', stopping: 'p-warn',
  needs_homing: 'p-warn', startup: 'p-warn', estop: 'p-bad', alarm: 'p-bad',
  offline: 'p-bad' };

// ------------------------------------------------------------ render
function render() {
  const st = api.status;
  const state = machineState();
  const ok = ready();
  const pill = $('state-pill');
  pill.className = 'state-pill ' + (PILL_CLASS[state] || '');
  pill.querySelector('span').textContent = t('st_' + state);
  const hi = homingInfo();
  if (state === 'ready' && hi && !hi.homed) {
    pill.className = 'state-pill p-warn';
    pill.querySelector('span').textContent = t('st_unhomed');
  }
  const cc = st.cnc_coords || {};
  // Work coordinates and material are CNC (plasma) concepts
  $('hdr-wcs').parentElement.hidden = !isCnc();
  $('hdr-material').parentElement.hidden = machineType() !== 'plasma';
  $('pv-follow').textContent = t(machineType() === 'plasma' ? 'follow_tool'
                                 : 'follow_tool_gen');
  $('hdr-wcs').textContent = cc.active || 'G54';
  $('dro-wcs').textContent = cc.active || 'G54';
  const toolSt = api.toolName() ? (st[api.toolName()] || {}) : {};
  $('hdr-material').textContent = toolSt.material || t('material_none');
  // Profile mode: the material and the wall of the profile, not the sheet
  if (workMode.isProfile()) {
    const pr = prepare.step.active();
    $('hdr-material').textContent = pr ? (pr.material || t('material_none'))
      + (pr.profile && pr.profile.wall ? ' ' + pr.profile.wall + ' mm' : '')
      : t('material_none');
  }
  // Sheet map compensation is on: visible in the header, click = off
  $('hdr-map').hidden = !(st.cnc_sheet_map || {}).active;
  const fn = (st.machine || {}).fluidnc;
  $('hdr-conn').textContent = !api.connected ? t('disconnected')
    : fn ? 'FluidNC ' + (fn.version || '') + (fn.connected ? ''
      : ' · ' + t('disconnected')) : t('connected');
  renderAlarm(state);
  renderDro(ok);
  renderJob(state);
  renderOverrides();
  renderTool(ok);
  renderExtraAxes();
  for (const id of ['btn-home', 'btn-zero-all', 'btn-goto-zero',
                    'btn-touch', 'btn-start', 'btn-pause', 'btn-stop',
                    'btn-dry', 'feed-down', 'feed-up']) {
    $(id).disabled = !ok;
  }
  document.querySelectorAll('[data-jog], [data-rapid]').forEach((b) => {
    b.disabled = !ok;
  });
  if (hi && hi.block) {
    $('btn-home').disabled = true;
    $('btn-home').title = homeBlockedText(hi.block);
  } else {
    $('btn-home').title = '';
  }
  stopDialog.update();
  renderWorkMode(ok);
  if (machineType() === 'arm') $('btn-touch').disabled = true;
  renderLock(ok);
  if (ui.tab === 'settings' && ui.setSection === 'plasma') renderSettings();
  if (ui.tab === 'probe') { probe.render(); sheetMap.render(); }
  if (ui.tab === 'materials') materials.render();
  if (ui.tab === 'files') files.renderDetail();
  if (ui.tab === 'print') printer.render();
  if (ui.tab === 'tools') mill.render();
  mill.renderBanner();
  rememberMachineType();
  renderTabs();
  drawPreview();
}

function lockedCutting() {
  return jobRunning() && access.lockWhileCutting();
}

// Lock while cutting and role of this panel
// Only the axes that are set up (rotary A, auxiliary axes) are shown
function renderExtraAxes() {
  const box = $('extra-axes');
  const has = !!axesUi && axesUi.has();
  box.hidden = !has;
  if (!has) { setHtml($('dro-xa'), ''); return; }
  // Profile mode: the controls of the axes are in the Manual move panel;
  // sheets: the same, folded away (the sheets do not use the extra axes)
  const prof = workMode.isProfile();
  const open = box.querySelector('details') ? box.querySelector('details').open
    : false;
  setHtml(box, (prof ? '' : '<details class="xa-fold"' + (open ? ' open' : '')
    + '><summary>' + esc(t('xa_more')) + '</summary>') + axesUi.jogHtml(prof)
    + (prof ? '' : '</details>'));
  const dro = $('dro-xa');
  setHtml(dro, axesUi.droHtml());
}

function renderLock(ok) {
  const locked = lockedCutting();
  if (locked && ui.tab !== 'run') showTabForced('run');
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    b.disabled = locked && b.dataset.tab !== 'run';
  });
  if (locked) {
    for (const id of ['btn-home', 'btn-zero-all', 'btn-goto-zero',
                      'btn-touch']) {
      $(id).disabled = true;
    }
    document.querySelectorAll('[data-jog], [data-axis], [data-zero], '
      + '[data-xa]').forEach((b) => { b.disabled = true; });
  }
  const chip = $('hdr-role');
  setHtml(chip, locked ? esc(t('locked_cutting')) : roleChipHtml());
  chip.title = locked ? '' : roleChipText();
  $('hdr-power').disabled = locked;
  chip.disabled = locked || !access.installed;
  chip.classList.toggle('b-orange', locked);
  // Not logged in: a prominent button instead of a quiet label
  const loginBtn = !locked && access.installed && !access.setupMode()
    && !access.loggedIn();
  chip.classList.toggle('b-accent', loginBtn);
  chip.classList.toggle('b-dim', !loginBtn);
  chip.classList.toggle('role-login', loginBtn);
  if (resume) resume.update();
  if (!ok) return;
}

function showTabForced(tab) {
  ui.tab = tab;
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    b.classList.toggle('sel', b.dataset.tab === tab);
  });
  document.querySelectorAll('#views > .view').forEach((v) => {
    v.hidden = v.id !== VIEWS[tab];
  });
  closeKeypad();
}

function askPin(anchor, title, then, extra) {
  openKeypad({ label: 'PIN', title, anchor, mask: true, raw: true,
               start: '', onOk: then, extra });
}

// PIN dialog with the "stay logged in on this device" choice; resolves
// true after a successful login, false when cancelled or wrong
function askLogin(anchor, title) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    // After the click that asked for it has finished bubbling (a click
    // outside the keypad closes it)
    setTimeout(() => openKeypad({
      label: 'PIN', title: title || t('pin_enter'), anchor, mask: true,
      raw: true, start: '', oncancel: () => finish(false),
      onOk: (pin) => {
        // A login stays until the user logs out (also after a reload or
        // a restart of the system), for an operator and an admin alike
        access.login(pin, true).then((r) => {
          showToast(t('logged_in') + ': ' + r.user);
          finish(true);
        }).catch((e) => {
          showToast(loc(e.message) || t('pin_wrong'));
          finish(false);
        });
      } }), 0);
  });
}

// An action that needs a role the panel does not have: say so, ask for
// the PIN at once and carry on with the action after the login
async function need(action, anchor) {
  if (access.can(action)) return true;
  if (!api.connected || !access.installed) return false;
  showToast(t(access.loggedIn() ? 'no_right' : 'login_to_edit'));
  const ok = await askLogin(anchor || $('hdr-role'), t('pin_enter'));
  return ok && access.can(action);
}

// An action for any logged in user (operator or admin): the server
// refuses it without a login, so ask for the PIN first
async function needLogin(anchor) {
  if (access.mayAct()) return true;
  if (!api.connected) return false;
  showToast(t('login_first'));
  return await askLogin(anchor || $('hdr-role'), t('pin_enter'))
    && access.loggedIn();
}

// Everything that moves the machine or fires the torch needs a login. The
// tap that asked for it is over after the PIN: nothing starts by itself,
// the user taps again. (The server refuses it as well; E-STOP, STOP and
// Pause are not here and work always.)
const GUARDED = '#btn-start, #btn-dry, #btn-home, #btn-alarm-home, #btn-alarm-setpos,'
  + ' #btn-zero-all, #btn-goto-zero, #btn-touch, #feed-down, #feed-up,'
  + ' #resume-open, #hdr-map, [data-jog], [data-zero], [data-axis],'
  + ' [data-xa]:not([data-xa=sel]):not([data-xa=step]),'
  + ' [data-rapid], [data-heat], [data-heat-off], [data-extrude],'
  + ' #probe-cycles [data-cycle]:not([data-cycle=map]),'
  + ' #sm-actions button, #file-check-btn, #console-form button';
let lastTap = 0;

async function loginOnly(anchor) {
  if (ui.kp || !api.connected) return;
  if (await needLogin(anchor)) showToast(t('login_tap_again'));
}

function guardTaps() {
  for (const n of ['pointerdown', 'click', 'keydown']) {
    document.addEventListener(n, (ev) => {
      lastTap = Date.now();
      const el = n !== 'keydown' && !access.mayAct() && ev.target.closest
        && ev.target.closest(GUARDED);
      if (!el) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (n === 'click') loginOnly();
    }, true);
  }
  // A control that is not in the list: the server refused it
  api.addEventListener('login-needed', () => {
    if (!access.mayAct() && Date.now() - lastTap < 3000) loginOnly();
  });
}

// Narrow window: only the icon, the text is the tooltip
function roleChipHtml() {
  if (access.installed && !access.setupMode()) {
    const long = (s) => '<span class="rc-long"> ' + esc(s) + '</span>';
    if (!access.loggedIn()) return icon('lock') + long(t('login'));
    return icon('user') + long((access.user() ? access.user() + ' · ' : '')
      + t('role_' + access.role()) + ' · ' + t('logout'));
  }
  return esc(roleChipText());
}

function roleChipText() {
  if (!access.installed) return t('role_admin') + ' · ' + t('acc_open');
  if (access.setupMode()) return t('role_admin') + ' · ' + t('acc_setup');
  if (!access.loggedIn()) return t('login');
  const who = access.user() ? access.user() + ' · ' : '';
  return who + t('role_' + access.role()) + ' · ' + t('logout');
}

function accessChanged() {
  if (wizard && !wizard.el.hidden && !access.can('settings')) wizard.close();
  render();
  if (ui.tab === 'settings') renderSettings();
  // rates and price offers are the admin's: forget them on logout
  if (offers && !access.can('settings')) {
    offers.clear();
    companyForm.clear();
    offerEditor.suspend();
  } else if (offers) offerEditor.resume();
  if (prepare) prepare.cost.accessChanged();
  if (workLog) workLog.accessChanged();
}

// Only the icon is visible in a narrow window: say what the tap does
async function logoutChip() {
  const long = $('hdr-role').querySelector('.rc-long');
  if (long && !long.offsetWidth
      && !await confirmBox(roleChipText() + '?')) return;
  await access.logout();
  showToast(t('logged_out'));
}

function roleChipClick() {
  if (!api.connected) {
    showToast(t('conn_server_short'));
    return;
  }
  if (access.installed === null) {
    showToast(t('acc_loading'));
    return;
  }
  if (!access.installed) return;
  if (access.loggedIn()) {
    logoutChip();
    return;
  }
  askLogin($('hdr-role'), t('pin_enter'));
}

// The connection is gone because the user restarts, switches off or
// updates the system: no warning, only what happens
function expectedOffline() {
  if (api.connected) return '';
  return (power && power.offlineText())
    || (updates && updates.updating() ? t('upd_banner') : '');
}

// Why the machine cannot be operated right now, in plain words: the
// server of this panel, the core / bridge behind it, or the board
function linkProblem() {
  if (!api.connected) {
    const known = expectedOffline();
    if (known) return known;
    const ago = api.offlineSince ? Math.round((Date.now()
      - api.offlineSince) / 1000) : 0;
    return t('conn_server_down').replace('{host}', location.host)
      .replace('{s}', ago);
  }
  const wh = api.status.webhooks || {};
  if (wh.state === 'disconnected') return t('conn_core_down');
  const fn = (api.status.machine || {}).fluidnc;
  if ((fn && fn.connected === false) || (fluidnc() && /FluidNC not reach|lost/
    .test(wh.state_message || ''))) {
    return t('conn_board_down').replace('{host}', (fn && fn.host)
      || (fn && fn.link) || '?');
  }
  return '';
}

// Homing on a FluidNC board: done or not, and why it cannot run (limit
// switches not wired, homing cycles off). null with other backends
function homingInfo() {
  const fn = (api.status.machine || {}).fluidnc;
  if (!fn || fn.homed === undefined) return null;
  return { homed: !!fn.homed, block: fn.homing_block || '' };
}

function homeBlockedText(block) {
  const m = /axis ([A-Z, ]+) has no limit/.exec(block);
  if (m) return t('home_blocked_sw').replace('{axes}', m[1]);
  if (/no axis has a homing cycle/.test(block)) {
    return t('home_blocked_cycle');
  }
  return block;
}

function renderAlarm(state) {
  const cs = api.status.cnc_safety || {};
  const wh = api.status.webhooks || {};
  const alarm = $('alarm');
  const link = linkProblem();
  const known = expectedOffline();
  $('btn-alarm-retry').hidden = !!api.connected || !!known;
  const hi = homingInfo();
  const why = hi && hi.block ? homeBlockedText(hi.block) : '';
  $('btn-alarm-home').disabled = !!why;
  $('btn-alarm-home').title = why;
  $('btn-alarm-setpos').hidden = true;
  const steps = $('alarm-steps');
  steps.hidden = true;
  if (link) {
    alarm.hidden = false;
    alarm.className = known ? 'alarm offline expected' : 'alarm offline';
    $('alarm-text').textContent = link;
    $('btn-alarm-restart').hidden = true;
    $('btn-alarm-home').hidden = true;
  } else if (state === 'estop') {
    alarm.hidden = false;
    alarm.className = 'alarm estop-on';
    $('alarm-text').textContent = t(machineType() === 'plasma'
      ? 'estop_text' : 'estop_text_any');
    steps.hidden = false;
    $('btn-alarm-restart').hidden = false;
    $('btn-alarm-home').hidden = true;
  } else if (state === 'alarm') {
    alarm.hidden = false;
    alarm.className = 'alarm';
    $('alarm-text').textContent = t('st_alarm') + ': ' + plainReason(cs.reason
      || (wh.state_message || '').split('\n')[0], t);
    $('btn-alarm-restart').hidden = false;
    $('btn-alarm-home').hidden = true;
  } else if (state === 'needs_homing') {
    alarm.hidden = false;
    alarm.className = 'alarm needs';
    $('alarm-text').textContent = t('alarm_not_homed')
      + (why ? ' ' + why : '');
    $('btn-alarm-restart').hidden = true;
    $('btn-alarm-home').hidden = false;
  } else if (hi && !hi.homed) {
    // Homing not required (no switches yet): the position was set by
    // hand, said loudly instead of blocking
    alarm.hidden = false;
    alarm.className = 'alarm needs unhomed';
    $('alarm-text').textContent = t('unhomed_manual') + (why ? ' ' + why
      : '');
    $('btn-alarm-restart').hidden = true;
    $('btn-alarm-home').hidden = false;
    $('btn-alarm-setpos').hidden = false;
    $('btn-alarm-setpos').disabled = !ready() || !isCnc();
  } else {
    alarm.hidden = true;
  }
}

function positions() {
  const st = api.status;
  const mr = st.motion_report || {};
  const th = st.toolhead || {};
  const gm = st.gcode_move || {};
  const live = mr.live_position || th.position || [0, 0, 0, 0];
  const pos = gm.position || [0, 0, 0, 0];
  const gpos = gm.gcode_position || [0, 0, 0, 0];
  return AXES.map((a, i) => ({ axis: a, mach: live[i],
                               work: live[i] - (pos[i] - gpos[i]) }));
}

function renderDro(ok) {
  const html = AXES.map((a) => '<div class="axis"><span class="k">' + a
    + '</span><button class="val" data-axis="' + a + '" aria-label="'
    + esc(t('set_axis')) + ' ' + a + '"><b data-w="' + a + '"></b>'
    + '<span data-m="' + a + '"></span></button><button class="zero" '
    + 'data-zero="' + a + '">' + esc(t('zero')) + '</button></div>')
    .join('');
  setHtml($('dro-axes'), html);
  for (const p of positions()) {
    document.querySelector('[data-w="' + p.axis + '"]').textContent =
      ok ? fmtLen(p.work) : '–';
    document.querySelector('[data-m="' + p.axis + '"]').textContent =
      ok ? fmtLen(p.mach) : '–';
  }
  // Work offsets (G10 L20) exist in CNC mode only
  const cnc = isCnc();
  document.querySelectorAll('[data-axis], [data-zero]').forEach((b) => {
    b.disabled = !ok || !cnc;
    if (b.dataset.zero) b.hidden = !cnc;
  });
  $('btn-zero-all').hidden = !cnc;
}

function jobActive() {
  const ps = api.status.print_stats || {};
  return (ps.state === 'printing' || ps.state === 'paused')
    && !!ui.prog && ps.filename === ui.progFile;
}

async function fetchProgram(file) {
  const r = await fetch('/server/files/gcodes/'
    + file.split('/').map(encodeURIComponent).join('/'));
  if (!r.ok) throw new Error(r.status);
  return r.text();
}

// What the time of a program depends on: the machine and the torch with
// the applied material (one estimate everywhere, see job-time.js)
function timing() {
  const name = api.toolName();
  return { machine: machineParams(api.status, api.settings),
    tool: name ? toolParams(api.status[name],
      (api.settings || {})[name.toLowerCase()]) : null,
    printer: machineType() === 'printer' };
}

// Seconds of a file for the check in Files, null when it cannot be read
async function programTime(file) {
  try {
    if (ui.prog && ui.progFile === file) return ui.prog.totalTime;
    return parse(await fetchProgram(file), timing()).totalTime;
  } catch (e) { return null; }
}

async function loadProgram(file) {
  ui.progFile = file;
  ui.prog = null;
  preview.setProgram(null);
  if (!file) return;
  try {
    const text = await fetchProgram(file);
    if (ui.progFile !== file) return;
    ui.prog = parse(text, timing());
    ui.progKey = JSON.stringify(timing());
    preview.setProgram(ui.prog);
    render();
  } catch (e) {
    log('!! ' + file + ': ' + e.message);
  }
}

// The running job's file, else the one picked in Files, else the last job
function shownFile() {
  const ps = api.status.print_stats || {};
  if (ps.state === 'printing' || ps.state === 'paused') return ps.filename;
  return ui.file || ps.filename || '';
}

function jobRunning() {
  const ps = (api.status.print_stats || {}).state;
  return ps === 'printing' || ps === 'paused';
}

function selectFile(path) {
  if (jobRunning()) { showToast(t('busy_job')); return; }
  ui.file = path;
  showTab('run');
  render();
}

// Advice for an error text of the core
function hintFor(msg) {
  const m = String(msg || '');
  if (/Arc OK|arc/i.test(m)) {
    return t('hint_arc') + (api.status.sim_io ? t('hint_arc_sim') : '');
  }
  if (/out of range|outside machine limits|limit/i.test(m)) {
    return t('hint_limits');
  }
  if (/Home all axes|not homed|Must home/i.test(m)) return t('hint_home');
  return t('hint_check');
}

function showJobMsg(cls, title, text, hint) {
  const box = $('pv-msg');
  $('pv-msgs').classList.toggle('float', cls !== 'bad');
  ui.msgKey = title + '|' + (text || '');
  if (cls === 'bad' && ui.closedMsg === ui.msgKey) {
    box.hidden = true;
    return;
  }
  ui.closedMsg = null;
  box.hidden = false;
  if (ui.msgOpen !== ui.msgKey) ui.msgOpen = null;
  box.className = 'pv-msg ' + cls + (ui.msgOpen ? ' open' : '');
  $('pv-msg-more').setAttribute('aria-expanded', String(!!ui.msgOpen));
  $('pv-msg-title').textContent = title;
  $('pv-msg-text').textContent = text || '';
  $('pv-msg-hint').textContent = hint || '';
  $('pv-msg-close').hidden = cls !== 'bad';
}

function hideJobMsg() {
  $('pv-msg').hidden = true;
  $('pv-msgs').classList.remove('float');
}

// Removes the note with the text of a message that is shown elsewhere
function dropNote(message) {
  const text = loc(message).trim();
  if (!text) return;
  document.querySelectorAll('.toast-err').forEach((x) => {
    if (x.firstChild.textContent.endsWith(text)) x.remove();
  });
}

// Never a silent stop: what the machine is waiting for, or why it stopped
function renderJobMsg(state) {
  const st = api.status;
  const ps = st.print_stats || {};
  const name = api.toolName();
  const tl = name ? (st[name] || {}) : {};
  const err = ui.jobError;
  if (err) {
    showJobMsg('bad', err.title, err.text, hintFor(err.text));
  } else if (ps.state === 'error' && ps.filename === ui.dismissedErr) {
    hideJobMsg();
  } else if (ps.state === 'error') {
    // the same text is not shown a second time
    dropNote(ps.message);
    showJobMsg('bad', t('msg_job_err'), loc(ps.message || tl.last_error),
               hintFor(ps.message || tl.last_error));
  } else if (ok() && tl.pause_reason === 'no_arc') {
    showJobMsg('bad', t('msg_noarc'), t('msg_noarc_t'), '');
  } else if (ok() && tl.pause_reason === 'arc_lost') {
    showJobMsg('bad', t('msg_arclost'), t('msg_arclost_t'), '');
  } else if (ok() && tl.phase === 'igniting') {
    const to = tl.arc_ok_timeout
      || ((api.settings || {})[name] || {}).arc_ok_timeout || 3;
    const n = tl.ignite_attempts || 1;
    showJobMsg('warn', n > 1 ? t('msg_ign_try').replace('{n}',
      tl.ignite_attempt || 1).replace('{m}', n) : t('msg_igniting'),
    t('msg_igniting_t').replace('{s}', to), '');
  } else if (ok() && tl.cycle === 'touch') {
    showJobMsg('warn', t('msg_touch'), t('msg_touch_t'), '');
  } else if (ok() && tl.phase === 'piercing') {
    showJobMsg('warn', t('msg_piercing'), t('msg_piercing_t'), '');
  } else if (state === 'held' || state === 'hold') {
    showJobMsg('warn', t('msg_held'), t('msg_held_t'), '');
  } else {
    hideJobMsg();
    ui.closedMsg = null;             // over: the next one shows again
  }
}

// A new start or a resume, from this panel or elsewhere: the errors of the
// last run stay in the history only
function clearOldErrors() {
  ui.jobError = null;
  ui.dismissedErr = null;
  document.querySelectorAll('.toast-err').forEach((x) => x.remove());
}

function renderJob(state) {
  const js = (api.status.print_stats || {}).state;
  if (js === 'printing' && ui.jobWas !== undefined && ui.jobWas !== js) {
    clearOldErrors();
  }
  if (js) ui.jobWas = js;
  renderJobMsg(state);
  const st = api.status;
  const ps = st.print_stats || {};
  const sd = st.virtual_sdcard || {};
  const file = shownFile();
  if (file !== ui.progFile && api.connected) loadProgram(file);
  const prog = ui.prog;
  if (prog) {
    // another material or torch setting: the same program takes longer
    const tm = timing();
    const key = JSON.stringify(tm);
    if (key !== ui.progKey) {
      ui.progKey = key;
      setTiming(prog, tm.machine, tm.tool);
    }
  }
  $('pv-file').textContent = programName(file) || t('no_file');
  const info = [];
  if (prog) {
    info.push(prog.parts.length + ' ' + t('parts_count'));
    info.push(t('cut_len') + ' ' + (toUnits(prog.cutLen) / 1000)
      .toFixed(2) + (settings.get('units') === 'in' ? ' kin' : ' m'));
    info.push('~' + fmtTime(prog.totalTime));
  }
  $('pv-info').textContent = info.length ? '· ' + info.join(' · ') : '';
  // Where are we in the program
  const p = positions();
  const active = jobActive();
  preview.setState(ok() ? { x: p[0].work, y: p[1].work, z: p[2].work }
    : null,
                   sd.file_position || 0, active,
                   ps.state === 'complete' && ps.filename === ui.progFile);
  const cur = active ? preview.cur : -1;
  let prog01 = sd.progress || 0;
  let remaining = NaN;
  // print_duration only starts with the first extrusion (3D printing)
  const el = (machineType() === 'printer' ? ps.print_duration
              : ps.total_duration) || 0;
  const feed = ((st.cnc_motion || {}).feed_override || 100) / 100;
  if (prog && cur >= 0 && prog.totalTime > 0) {
    // the pierce cycle runs before the next cut: count its time down
    const cy = (st[api.toolName()] || {}).cycle;
    if (!atPierce({ cycle: cy })) ui.cycleAt = null;
    else if (!ui.cycleAt) ui.cycleAt = Date.now();
    const wait = ui.cycleAt ? (Date.now() - ui.cycleAt) / 1000 : null;
    // (the program waits at its M3, so the next segment is known exactly;
    // by the position a closed contour would match with its end too)
    const at = wait === null ? cur : segAt(prog, sd.file_position || 0);
    const done = wait === null && cur < prog.n
      ? segDone(prog, cur, p[0].work, p[1].work) : 0;
    prog01 = 1 - timeLeft(prog.time, at, done, wait, 1) / prog.totalTime;
    remaining = timeLeft(prog.time, at, done, wait, feed);
  } else if (prog01 > 0.01) {
    remaining = el / prog01 - el;
  }
  if (ps.state === 'complete') { prog01 = 1; remaining = 0; }
  const pct = Math.round(prog01 * 100);
  const part = active ? preview.currentPart() : -1;
  $('pg-label').textContent = prog && prog.parts.length
    ? t('part') + ' ' + (part >= 0 ? part + 1 : 0) + ' / '
      + prog.parts.length : t('progress');
  $('pg-pct').textContent = pct + ' %';
  $('pg-bar').style.width = pct + '%';
  $('pg-elapsed').textContent = fmtTime(el) + ' ' + t('elapsed');
  $('pg-remaining').textContent = fmtTime(remaining) + ' ' + t('remaining');
  // Current G-code line (of the segment being executed)
  let lines = ['', '', ''];
  if (prog && active) {
    // while the torch ignites and pierces the program stands at its M3
    const tool = st[api.toolName()] || {};
    const off = cur >= 0 && !atPierce(tool) ? prog.segOff[cur] - 1
      : (sd.file_position || 0);
    const li = lineAt(prog, off);
    const L = (i) => (i >= 0 && i < prog.lines.length
      ? (i + 1) + '  ' + prog.lines[i].trim() : '');
    lines = [L(li - 1), L(li), L(li + 1)];
  }
  $('gl-prev').textContent = lines[0];
  $('gl-cur').textContent = lines[1];
  $('gl-next').textContent = lines[2];
  // Arc ring: arc voltage when the machine reports it, else job progress
  const tl = api.toolName() ? (st[api.toolName()] || {}) : {};
  $('ring').style.setProperty('--ring', pct + '%');
  if (machineType() === 'plasma' && typeof tl.arc_voltage === 'number'
      && ok()) {
    $('ring-val').textContent = Math.round(tl.arc_voltage) + ' V';
    $('ring-sub').textContent = t('ring_arc') + ' · ' + pct + ' %';
  } else {
    $('ring-val').textContent = pct + ' %';
    $('ring-sub').textContent = t('ring_job');
  }
  const held = state === 'held' || state === 'hold';
  $('btn-start-text').textContent = held ? t('resume') : t('start');
  // Sounds on job end
  if (ps.state !== ui.lastJobState) {
    if (ps.state === 'complete') beep(880);
    if (ps.state === 'error') beep(220);
    ui.lastJobState = ps.state;
  }
}

// ---- work mode: the switch, the Profile panel of Operation ---------------
function profileShown() {
  return !$('view-run').hidden || ui.tab === 'run';
}

// a sheet is shown in the machine view when the user has set up the machine
function plateLiveOn() {
  return !workMode.isProfile() && machineAssets.saved();
}

function renderWorkMode(ok) {
  const prof = workMode.isProfile();
  $('view-run').classList.toggle('profile-mode', prof);
  $('view-run').classList.toggle('plate-live', plateLiveOn());
  // no switch: the type of the task decides (Prepare, Shapes)
  $('mode-run').hidden = true;
  renderProfileRun();
}

function renderProfileRun() {
  const box = $('profile-run');
  const prof = workMode.isProfile();
  box.hidden = !prof;
  if (!prof) return;
  const rec = prepare.step.active();
  let h = '';
  const why = workMode.startProblem();
  if (!rec) {
    // no profile chosen: one line with the way to Prepare
    h = '<div class="pstrip"><span class="ps-msg">' + esc(t(
      'prof_none_active')) + '</span><button class="b-accent ps-go" '
      + 'data-cam="prof-prepare">' + esc(t('prof_open_prepare'))
      + '</button>' + (why ? workMode.setupButton(esc) : '') + '</div>';
  } else h = prepare.profile.sim.burn.html();
  setHtml(box, h);
  renderProfileCycle();
  if (prepare.profile.live) prepare.profile.live.draw();
}

// The four big buttons of Profile mode: Dry run and START are enabled when
// the machine is ready and all the conditions are met (nothing else is
// changed: the server still decides what may start)
function renderProfileCycle() {
  const prof = workMode.isProfile();
  const dry = $('btn-dry');
  dry.hidden = !prof;
  $('view-run').classList.toggle('profile-mode', prof);
  if (!prof) return;
  const hs = machineState();
  const held = hs === 'held' || hs === 'hold';
  const burn = prepare.profile.sim.burn;
  const b = burn && burn.burn;
  const canGo = !!b && ['idle', 'ready'].includes(b.phase) && !!burn.ready()
    && !workMode.startProblem() && ok() && !jobRunning();
  dry.disabled = !canGo;
  if (!held) {
    $('btn-start').disabled = !canGo;
    $('btn-start').title = canGo ? '' : (burn && burn.why()) || '';
  }
}

function renderOverrides() {
  const cm = api.status.cnc_motion || {};
  const gm = api.status.gcode_move || {};
  const feed = cm.feed_override !== undefined ? cm.feed_override
    : Math.round((gm.speed_factor || 1) * 100);
  $('feed-val').textContent = Math.round(feed) + ' %';
  const tl = api.status[api.toolName()] || {};
  // (the speed is reported a moment late; the core ignites at standstill)
  const v = standsStill(tl) ? 0
    : (api.status.motion_report || {}).live_velocity || 0;
  $('feed-sub').textContent = Math.round(toUnits(v * 60))
    + (settings.get('units') === 'in' ? ' in/min' : ' mm/min')
    // the pierce cycle moves the head only up and down
    + (atPierce(tl) && v > 0 ? ' (Z)' : '');
  const rapid = cm.rapid_override !== undefined ? cm.rapid_override : 100;
  document.querySelectorAll('[data-rapid]').forEach((b) => {
    b.classList.toggle('sel', Number(b.dataset.rapid) === Math.round(rapid));
  });
}

function tile(key, value, cls) {
  return '<div class="tile"><div class="k">' + esc(t(key)) + '</div>'
    + '<div class="v ' + (cls || '') + '">' + esc(value) + '</div></div>';
}

function temp(obj) {
  if (!obj || obj.temperature === undefined) return '–';
  return obj.temperature.toFixed(0) + ' / ' + (obj.target || 0).toFixed(0)
    + ' °C';
}

function isCnc() {
  return api.objects.includes('cnc_motion');
}

function heaterTile(key, heater, obj, ok) {
  return '<button class="tile tile-btn" data-heat="' + heater + '"'
    + (ok && obj ? '' : ' disabled') + '><div class="k">' + esc(t(key))
    + '</div><div class="v">' + esc(temp(obj)) + '</div></button>';
}

function renderTool(ok) {
  const type = machineType();
  const st = api.status;
  let title, html;
  if (type === 'printer') {
    title = t('tool_printer');
    const ex = st.extruder;
    const cold = !ex || !ok || ex.temperature < ((api.settings.extruder
      || {}).min_extrude_temp || 170);
    const two = api.objects.includes('extruder1');
    html = heaterTile(two ? 'nozzle_t0' : 'nozzle', 'extruder', ex, ok)
      + (two ? heaterTile('nozzle_t1', 'extruder1', st.extruder1, ok) : '')
      + heaterTile('bed', 'heater_bed', st.heater_bed, ok)
      + tile('fan', st.fan ? Math.round((st.fan.speed || 0) * 100) + ' %'
                           : '–')
      + tile('filament', ex && ex.can_extrude !== undefined
        ? t(ex.can_extrude ? 'fil_ready' : 'fil_cold') : '–',
             ex && ex.can_extrude ? 'ok' : '')
      + '<button class="b-dim" data-extrude="-10"' + (cold ? ' disabled'
        : '') + '>' + esc(t('fil_retract')) + '</button>'
      + '<button class="b-dim" data-extrude="10"' + (cold ? ' disabled'
        : '') + '>' + esc(t('fil_extrude')) + '</button>'
      + '<button class="b-dim tile-wide" data-heat-off="1"'
      + (ok ? '' : ' disabled') + '>' + esc(t('heat_off')) + '</button>';
  } else if (type === 'mill') {
    title = mill.title();
    html = mill.tiles(ok);
  } else if (type === 'arm') {
    title = t('tool_arm');
    const arm = st.arm || {};
    const j = arm.joints || [];
    html = [0, 1, 2, 3, 4, 5].map((i) => '<div class="tile"><div class="k">'
      + 'J' + (i + 1) + '</div><div class="v">' + (ok && j[i] !== undefined
        ? Number(j[i]).toFixed(2) + '°' : '–') + '</div></div>').join('')
      + '<button class="b-dim" disabled>' + esc(t('arm_points'))
      + '</button><button class="b-dim" disabled>' + esc(t('arm_programs'))
      + '</button><p class="muted tile-wide">' + esc(t('arm_later'))
      + '</p>';
  } else {
    const name = api.toolName();
    const tl = name ? (st[name] || {}) : {};
    title = t('tool_plasma');
    const live = (v, f) => (ok ? f(v) : ['–', '']);
    const [out, outc] = live(tl.output, (v) => v
      ? [t('torch_on'), 'on'] : [t('torch_off'), '']);
    const [arc, arcc] = live(tl.arc_ok, (v) => v
      ? [t('yes'), 'ok'] : [t('no'), '']);
    const held = ['held', 'hold'].includes(machineState())
      && !!tl.program_on;
    const phase = ok && tl.phase ? t(phaseKey(tl, held)) : '–';
    const failed = ok && !!tl.last_error && tl.phase === 'off'
      && !atPierce(tl);
    if (!feature('arc_ok')) {
      // FluidNC: the torch is only switched, no Arc OK / THC / phases
      html = tile('torch', out, outc)
        + tile('pierces', String(tl.pierce_count || 0))
        + '<div class="tile tile-wide core-only"><div class="k">'
        + esc(t('arc_ok') + ' · ' + t('thc') + ' · ' + t('phase'))
        + '</div><div class="v">' + esc(t('core_only')) + '</div></div>';
    } else {
      html = tile('torch', out, outc) + tile('arc_ok', arc, arcc)
        + tile('arc_voltage', typeof tl.arc_voltage === 'number' && ok
          ? Math.round(tl.arc_voltage) + ' V' : '–')
        + tile('thc', t('thc_none'))
        // (the text of the error is in the message over the preview)
        + tile('phase', failed ? t('ph_error') : phase + (tl.phase === 'igniting'
          && tl.ignite_attempts > 1 ? ' ' + tl.ignite_attempt + '/'
          + tl.ignite_attempts : ''), failed ? 'bad' : '')
        + tile('pierces', String(tl.pierce_count || 0));
    }
  }
  $('tool-title').textContent = title;
  setHtml($('tool-tiles'), html);
  $('btn-touch').textContent = t(type === 'printer' ? 'touch_printer'
    : type === 'mill' ? 'touch_mill' : type === 'arm' ? 'touch_arm'
    : 'touch_plasma');
  // Controls that only exist in CNC mode
  const cnc = isCnc();
  document.querySelector('[data-step="0"]').hidden = !cnc;
  $('rapid-steps').parentElement.hidden = !cnc;
  if (!cnc && ui.jogStep === 0) ui.jogStep = 1;
}

function heatKeypad(heater, anchor) {
  const obj = api.status[heater] || {};
  openKeypad({ label: t(heater === 'heater_bed' ? 'bed'
    : heater === 'extruder1' ? 'nozzle_t1' : 'nozzle'),
    title: t('heat_target'), hint: '°C', anchor, units: false,
    start: String(Math.round(obj.target || 0)),
    onOk: (v) => {
      const max = (api.settings[heater] || {}).max_temp || 300;
      if (v < 0 || v > max) { showToast(t('heat_range') + ' ' + max
                                        + ' °C'); return; }
      send('SET_HEATER_TEMPERATURE HEATER=' + heater + ' TARGET='
           + Math.round(v));
    } });
}

// ------------------------------------------------------------ preview
function drawPreview() {
  const cfg = api.settings || {};
  const p = positions();
  preview.setArea((cfg.stepper_x || {}).position_max || 300,
                  (cfg.stepper_y || {}).position_max || 300,
                  ok() ? p[0].mach - p[0].work : 0,
                  ok() ? p[1].mach - p[1].work : 0);
  preview.request();
}

// ------------------------------------------------------------ keypad
function keypadKeys() {
  const kbd = settings.get('kbd');
  if (kbd === 'always') return true;
  if (kbd === 'never') return false;
  return settings.get('size') === 'touch'
    || matchMedia('(pointer: coarse)').matches;
}

// opts: label, start (text), title, hint, anchor, onOk(value in mm)
function openKeypad(opts) {
  ui.kp = Object.assign({ text: '' }, opts);
  const kp = $('keypad');
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', ','];
  setHtml($('kp-keys'), keys.map((k) => '<button data-key="' + k + '">'
    + k + '</button>').join(''));
  $('kp-keys').hidden = !keypadKeys();
  $('kp-title').textContent = opts.title || t('set_value');
  $('kp-hint').textContent = opts.hint || '';
  $('kp-extra').hidden = !opts.extra;
  if (opts.extra) {
    $('kp-extra-lbl').textContent = opts.extra.label;
    $('kp-extra-cb').checked = !!opts.extra.checked;
  }
  $('kp-modes').hidden = !opts.mode;
  $('kp-mode-help').hidden = !opts.mode;
  if (opts.mode) setKeypadMode(opts.mode);
  kp.hidden = false;
  updateKeypad();
  // Place next to the field, inside the window
  const r = opts.anchor.getBoundingClientRect();
  const w = kp.offsetWidth;
  const h = kp.offsetHeight;
  let left = r.right + 12;
  if (left + w > innerWidth - 8) left = Math.max(8, r.left - w - 12);
  const top = Math.min(Math.max(8, r.top - 20), innerHeight - h - 8);
  kp.style.left = left + 'px';
  kp.style.top = top + 'px';
}

function openAxisKeypad(axis, anchor, mode) {
  const p = positions().find((q) => q.axis === axis);
  openKeypad({ label: axis, start: p ? fmtLen(p.work) : '0', anchor,
               title: t('keypad_title'), axis, mode: mode || 'move',
               onOk: (v, mode) => axisKeypadOk(axis, v, mode) });
}

async function axisKeypadOk(axis, v, mode) {
  if (mode === 'set') {
    send('G10 L20 P0 ' + axis + Number(v.toFixed(4)));
    return;
  }
  // Move to a work coordinate, inside the travel of the axis
  const i = AXES.indexOf(axis);
  const p = positions()[i];
  const off = p.mach - p.work;
  const sc = (api.settings || {})['stepper_' + axis.toLowerCase()] || {};
  const lo = (sc.position_min || 0) - off;
  const hi = (sc.position_max === undefined ? Infinity : sc.position_max)
    - off;
  const u = settings.get('units') === 'in' ? 'in' : 'mm';
  if (v < lo - 1e-6 || v > hi + 1e-6) {
    showToast(t('move_limits').replace('{a}', axis).replace('{min}',
      fmtLen(lo)).replace('{max}', fmtLen(hi)).replace('{u}', u));
    return;
  }
  if (!await confirmBox(t('confirm_move').replace('{a}', axis)
      .replace('{v}', fmtLen(v)).replace('{u}', u))) return;
  send('SAVE_GCODE_STATE NAME=studio_move\nG90\nG0 ' + axis
       + Number(v.toFixed(4)) + '\nRESTORE_GCODE_STATE NAME=studio_move');
}

function setKeypadMode(mode) {
  if (!ui.kp) return;
  ui.kp.mode = mode;
  document.querySelectorAll('[data-kpmode]').forEach((b) => {
    b.classList.toggle('sel', b.dataset.kpmode === mode);
  });
  $('kp-mode-help').textContent = t(mode === 'move' ? 'kp_move_h'
                                    : 'kp_set_h');
  $('kp-hint').textContent = mode === 'move' ? 'G0' : 'G10 L20';
}

function updateKeypad() {
  const k = ui.kp;
  const v = k.mask ? '•'.repeat(k.text.length) : k.ip ? (k.text || k.start)
    : (k.text || k.start).replace('.', ',');
  $('kp-display').textContent = k.label + (k.mask ? ': ' : ' = ') + v;
}

function keypadInput(key) {
  const k = ui.kp;
  if (!k) return;
  if (key === 'ok') return keypadOk();
  if (key === 'cancel' || key === 'Escape') return closeKeypad();
  if (key === 'back' || key === 'Backspace') {
    k.text = k.text.slice(0, -1);
  } else if (key === '±' || key === '-') {
    k.text = k.text.startsWith('-') ? k.text.slice(1) : '-' + k.text;
  } else if (k.ip && /^[0-9.,]$/.test(key)) {
    // IPv4 address: digits and dots
    const c = key === ',' ? '.' : key;
    if (k.text.length < 15 && !(c === '.' && (!k.text
      || k.text.endsWith('.')))) k.text += c;
  } else if (key === ',' || key === '.') {
    if (!k.text.includes('.')) k.text = (k.text.replace('-', '') ? k.text
      : k.text + '0') + '.';
  } else if (/^[0-9]$/.test(key) && k.text.replace(/[-.]/g, '').length
             < (k.raw ? 12 : 9)) {
    k.text += key;
  }
  updateKeypad();
}

function keypadOk() {
  const k = ui.kp;
  const extra = $('kp-extra-cb').checked;
  k.accepted = true;
  closeKeypad();
  if (k.raw) { k.onOk(k.text, extra); return; }
  let v = parseFloat(k.text);
  if (isNaN(v)) return;
  if (k.units !== false && settings.get('units') === 'in') v *= MM_PER_IN;
  k.onOk(v, k.mode);
}

function closeKeypad() {
  const k = ui.kp;
  ui.kp = null;
  if (k && k.oncancel && !k.accepted) k.oncancel();
  $('keypad').hidden = true;
}

// ------------------------------------------------------------ jog
function jogF() {
  return ui.jogFast ? JOG_F_FAST : JOG_F;
}

function startJog(axis, dir) {
  if (!ready()) return;
  if (ui.jogStep > 0) {
    let step = ui.jogStep;
    if (settings.get('units') === 'in') step *= MM_PER_IN;
    if (!isCnc()) {
      // Printer mode: relative move, modal state restored
      send('SAVE_GCODE_STATE NAME=studio_jog\nG91\nG1 ' + axis
           + (dir * step) + ' F' + jogF() + '\nRESTORE_GCODE_STATE '
           + 'NAME=studio_jog');
      return;
    }
    send('CNC_JOG ' + axis + '=' + (dir * step) + ' F=' + jogF());
    return;
  }
  stopJog();
  send('CNC_JOG_START AXIS=' + axis + ' DIR=' + dir + ' F=' + jogF());
  // Keep-alive: the jog stops by itself when these stop arriving
  ui.jogTimer = setInterval(() => {
    api.gcode('CNC_JOG_KEEPALIVE', true).catch(() => stopJog());
  }, KEEPALIVE_MS);
}

function stopJog() {
  if (ui.jogTimer === null) return;
  clearInterval(ui.jogTimer);
  ui.jogTimer = null;
  api.gcode('CNC_JOG_STOP', true).catch(() => {});
}

// ------------------------------------------------------------ tabs
const VIEWS = { run: 'view-run', console: 'view-console',
                settings: 'view-settings', files: 'view-files',
                probe: 'view-probe', materials: 'view-materials',
                print: 'view-print', tools: 'view-tools',
                prepare: 'view-prepare', history: 'view-history' };

// Tabs that only make sense for some machine types
function tabAllowed(tab) {
  const type = machineType();
  if (tab === 'print') return type === 'printer';
  if (tab === 'tools') return type === 'mill';
  if (tab === 'materials') return type === 'plasma';
  if (tab === 'prepare') return type === 'plasma';
  if (tab === 'probe') return type !== 'printer';
  return true;
}

function renderTabs() {
  // Machine type unknown yet (connecting): keep the tabs as they are
  if (!api.status.machine && !store.get('machine_type', '')
      && !wizardMachine()) return;
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    b.hidden = !tabAllowed(b.dataset.tab);
  });
  if (!tabAllowed(ui.tab)) showTab('run');
}

function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('btn-menu').setAttribute('aria-expanded', open ? 'true' : 'false');
}

function showTab(tab) {
  setMenu(false);
  if (tab !== 'run' && lockedCutting()) return;
  if (offerEditor && offerEditor.isOpen()) offerEditor.close();
  ui.tab = tab;
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    b.classList.toggle('sel', b.dataset.tab === tab);
  });
  const view = VIEWS[tab] || 'view-coming';
  document.querySelectorAll('#views > .view').forEach((v) => {
    v.hidden = v.id !== view;
  });
  $('views').scrollTop = 0;
  if (tab === 'settings') renderSettings();
  if (tab === 'run' && prepare && workMode && workMode.isProfile()) {
    renderProfileRun();
    if (prepare.profile.sim) prepare.profile.sim.draw();
  }
  if (tab === 'files') files.load();
  if (tab === 'probe') { probe.render(); sheetMap.render(); }
  if (tab === 'materials') { materials.render(); store.load(); }
  if (tab === 'tools') mill.render();
  if (tab === 'prepare') { prepare.open(); store.load(); }
  if (tab === 'history') workLog.open();
  if (tab === 'settings') store.load();
  if (tab === 'print') {
    printer.render();
    if (!printer.tlChecked) printer.loadTimelapse();
  }
  if (tab === 'run') drawPreview();
}

// ------------------------------------------------------------ console
function log(text, cls) {
  const el = $('console');
  const line = document.createElement('div');
  // An error keeps its original text here: "!! translated" + original
  const msg = loc(text);
  const orig = String(text).split(' || ')[1];
  line.textContent = msg + (orig && msg.startsWith('!!') && orig !== msg
    ? '\n   ' + orig.trim() : '');
  if (cls) line.className = cls;
  else if (String(text).startsWith('!!')) line.className = 'err';
  el.appendChild(line);
  while (el.childNodes.length > 500) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

// ------------------------------------------------------------ settings
const SECTIONS = ['general', 'machine', 'axes', 'config', 'plasma', 'materials', 'offers',
                  'network', 'updates', 'backups', 'access', 'about'];

function seg(name, options) {
  const cur = String(settings.get(name));
  return '<div class="seg">' + options.map(([v, label]) => '<button '
    + 'data-set="' + name + '" data-v="' + v + '" class="'
    + (cur === v ? 'sel' : '') + '">' + esc(label) + '</button>')
    .join('') + '</div>';
}

// Row with texts <prefix><key> and <prefix><key>_h
function setRow(key, control, prefix) {
  const k = (prefix || 'set_') + key;
  return '<div class="set-row"><div class="lbl"><b>' + esc(t(k))
    + '</b><span>' + esc(t(k + '_h')) + '</span></div>'
    + control + '</div>';
}

function visibleSections() {
  return SECTIONS.filter((x) => (access.can('settings')
    || ['general', 'access', 'about'].includes(x))
    && (x !== 'axes' || (axesUi && (axesUi.has() || access.can('settings')))));
}

function infoRow(label, value) {
  return '<div class="set-row"><div class="lbl"><b>' + esc(label)
    + '</b></div><span class="set-val mono">' + esc(value) + '</span></div>';
}

function toggleBtn(attr, name, on, label) {
  return '<button class="toggle' + (on ? ' on' : '') + '" ' + attr + '="'
    + name + '" role="switch" aria-checked="' + on + '" aria-label="'
    + esc(label) + '"><i></i></button>';
}

function storeSeg(name, options, cur) {
  return '<div class="seg">' + options.map(([v, label]) => '<button '
    + 'data-store="' + name + '" data-v="' + v + '" class="'
    + (cur === v ? 'sel' : '') + '"' + (access.can('settings') ? ''
      : ' disabled') + '>' + esc(label) + '</button>').join('') + '</div>';
}

function renderSettings() {
  const secs = visibleSections();
  if (!secs.includes(ui.setSection)) ui.setSection = 'general';
  setHtml($('settings-menu'), secs.map((x) => '<button data-sec="' + x
    + '" class="' + (x === ui.setSection ? 'sel' : '') + '">'
    + esc(t('set_' + x)) + '</button>').join(''));
  $('settings-title').textContent = t('set_' + ui.setSection);
  const cfg = api.settings || {};
  const st = api.status;
  const mm = (v) => (v === undefined || v === null ? '–' : fmtLen(v) + ' '
    + (settings.get('units') === 'in' ? 'in' : 'mm'));
  let html;
  switch (ui.setSection) {
  case 'general':
    html = setRow('lang', seg('lang', [['sk', 'Slovenčina'],
                                       ['en', 'English']]))
      + setRow('theme', seg('theme', [['dark', t('theme_dark')],
                                      ['light', t('theme_light')]]))
      + setRow('size', seg('size', [['touch', t('size_touch')],
                                    ['compact', t('size_compact')]]))
      + setRow('kbd', seg('kbd', [['auto', t('kbd_auto')],
                                  ['always', t('kbd_always')],
                                  ['never', t('kbd_never')]]))
      + setRow('units', seg('units', [['mm', 'mm'], ['in', 'inch']]))
      + setRow('view3d', seg('view3d', [['auto', t('kbd_auto')],
                                        ['on', t('v3_on')],
                                        ['off', t('v3_off')]]))
      + setRow('sleep', seg('sleep', [['5', '5 min'], ['10', '10 min'],
                                      ['0', t('never')]]))
      + setRow('sound', toggleBtn('data-toggle', 'sound',
                                  !!settings.get('sound'), t('set_sound')))
      + setRow('testing', toggleBtn('data-toggle', 'testing',
                                    !!settings.get('testing'),
                                    t('set_testing')))
      + '<div class="set-row"><div class="lbl"><b>' + esc(t('set_reload'))
      + '</b><span>' + esc(t('set_reload_h')) + '</span></div>'
      + '<button data-act="reload-screen">' + esc(t('set_reload_btn'))
      + '</button></div>'
      + '<div class="set-row"><div class="lbl"><b>' + esc(t('su_app_h'))
      + '</b><span>' + esc(t('su_app_note')) + '</span></div><div class="row">'
      + '<button data-act="ill-pick">' + esc(t('su_app_pick')) + '</button>'
      + (store.get('illustration', '') ? '<button data-act="ill-reset">'
        + esc(t('su_app_reset')) + '</button>' : '') + '</div></div>'
      + '<div class="set-row"><div class="illu-prev">' + illustration()
      + '</div></div>';
    break;
  case 'machine': {
    const type = machineType();
    if (fluidnc()) {
      html = renderFluidncMachine() + '<div id="set-machine-profile"></div>';
      break;
    }
    const pr = cfg.printer || {};
    const ax = ['x', 'y', 'z'].map((a) => (cfg['stepper_' + a] || {})
      .position_max);
    html = '<p class="muted">' + esc(t('set_machine_note')) + '</p>'
      + setupRow()
      + '<div class="row"><button class="b-accent" data-act="cfg-goto">'
      + esc(t('cfg_open_main')) + '</button></div>'
      + infoRow(t('sm_type'), t('type_' + type))
      + infoRow(t('sm_kin'), pr.kinematics || '–')
      + infoRow(t('sm_travel'), ax.map((v) => fmtLen(v || 0)).join(' × ')
        + (settings.get('units') === 'in' ? ' in' : ' mm'))
      + infoRow(t('sm_vel'), pr.max_velocity ? Math.round(toUnits(
        pr.max_velocity)) + (settings.get('units') === 'in' ? ' in/s'
        : ' mm/s') : '–')
      + infoRow(t('sm_accel'), pr.max_accel ? Math.round(toUnits(
        pr.max_accel)) + (settings.get('units') === 'in' ? ' in/s²'
        : ' mm/s²') : '–')
      + infoRow(t('sm_axes'), ((st.toolhead || {}).homed_axes || '–')
        .toUpperCase())
      + infoRow(t('sm_state'), (st.webhooks || {}).state || '–')
      + '<div class="set-row"><div class="lbl"><b>' + esc(t('mt_h'))
      + '</b><span>' + esc(t('mt_row')) + '</span></div>'
      + '<button data-act="motor-test">' + esc(t('mtest_open')) + '</button>'
      + '</div><div id="set-machine-profile"></div>';
    break;
  }
  case 'offers':
    html = '<div id="set-company"></div>';
    break;
  case 'plasma': {
    const name = api.toolName();
    const tl = name ? (st[name] || {}) : {};
    const tc = name ? (cfg[name] || {}) : {};
    html = '<p class="muted">' + esc(t(fluidnc() ? 'set_plasma_fnc'
      : 'set_plasma_note')) + '</p>'
      + infoRow(t('material'), tl.material || t('material_none'))
      + infoRow(t('mf_pierce_height'), mm(tl.pierce_height))
      + infoRow(t('mf_pierce_delay'), tl.pierce_delay !== undefined
        ? tl.pierce_delay.toFixed(2) + ' s' : '–')
      + infoRow(t('mf_cut_height'), mm(tl.cut_height))
      + infoRow(t('sp_cut_feed'), tl.cut_height_feed !== undefined
        ? Math.round(toUnits(tl.cut_height_feed)) + (settings.get('units')
          === 'in' ? ' in/min' : ' mm/min') : '–')
      + infoRow(t('sp_cycle'), t(tl.touch ? 'sp_cycle_touch'
        : 'sp_cycle_simple'))
      + (tl.touch ? infoRow(t('sp_safe'), mm((tl.touch_defaults
          || {}).safe_height))
        + infoRow(t('sp_touch_speed'), (tl.touch_defaults
          || {}).touch_speed !== undefined
          ? Math.round(toUnits(tl.touch_defaults.touch_speed))
          + (settings.get('units') === 'in' ? ' in/min' : ' mm/min') : '–')
        + infoRow(t('sp_switch'), mm((tl.touch_defaults || {}).switch_travel))
        + infoRow(t('sp_skip'), tl.touch_skip_distance ? mm(
          tl.touch_skip_distance) : t('sm_inactive'))
        + infoRow(t('sp_touches'), (tl.touch_count || 0) + ' / '
          + (tl.touch_skipped || 0)) : '')
      + infoRow(t('sp_arc_timeout'), tl.arc_ok_timeout !== undefined
        ? tl.arc_ok_timeout + ' s' : (tc.arc_ok_timeout !== undefined
          ? tc.arc_ok_timeout + ' s' : '–'))
      + infoRow(t('sp_arc_retries'), tl.ignite_attempts !== undefined
        ? String(tl.ignite_attempts) : '–')
      + infoRow(t('sp_arc_filter'), tl.arc_lost_filter !== undefined
        ? Math.round(tl.arc_lost_filter * 1000) + ' ms' : '–')
      + infoRow(t('sp_arc_lift'), mm(tl.arc_lost_lift))
      + infoRow(t('sp_ign_fails'), String(tl.ignite_fail_count || 0))
      + infoRow(t('thc'), t('sp_thc_later'))
      + infoRow(t('pierces'), String(tl.pierce_count || 0))
      + infoRow(t('sp_lost'), String(tl.arc_lost_count || 0));
    if (st.sim_io) {
      // Simulated plasma source: Arc OK comes by itself after ignition
      html += '<h3 class="sim-title">' + esc(t('sim')) + '</h3>'
        + '<p class="muted">' + esc(t('sim_arc_h')) + '</p>'
        + setRow('arc_fail', toggleBtn('data-act', 'sim-arc-fail',
          !!st.sim_io.arc_fail, t('sim_arc_fail')), 'sim_')
        + '<div class="row"><button data-act="sim-arc-loss"'
        + (st.sim_io.arc_on ? '' : ' disabled') + '>'
        + esc(t('sim_arc_loss')) + '</button></div>';
    }
    break;
  }
  case 'materials':
    html = '<p class="muted">' + esc(t('set_materials_h')) + '</p>'
      + '<button class="b-accent" data-act="open-materials">'
      + esc(t('open_materials')) + '</button>';
    break;
  case 'network': {
    const si = ui.sysinfo || {};
    const net = si.network || {};
    const ips = [];
    for (const [iface, v] of Object.entries(net)) {
      for (const a of v.ip_addresses || []) {
        if (a.family === 'ipv4' && !a.is_link_local) {
          ips.push(iface + ': ' + a.address);
        }
      }
    }
    html = '<p class="muted">' + esc(t('sn_note')) + '</p>'
      + infoRow(t('sn_host'), (si.hostname) || '–')
      + infoRow(t('sn_ip'), ips.join(', ') || '–')
      + infoRow(t('sn_api'), location.host)
      + infoRow(t('connected'), api.connected ? t('yes') : t('no'));
    if (!ui.sysinfoAsked) {
      ui.sysinfoAsked = true;
      api.call('machine.system_info').then((r) => {
        const i = r.system_info || {};
        ui.sysinfo = { network: i.network,
                       hostname: (i.cpu_info || {}).hostname
                         || (i.distribution || {}).name };
        api.call('server.info').catch(() => {});
        renderSettings();
      }).catch(() => {});
    }
    break;
  }
  case 'access':
    html = renderAccess();
    break;
  case 'config':
    html = cfgEditor.renderSection();
    break;
  case 'updates':
    html = updates.renderUpdates();
    break;
  case 'backups':
    html = updates.renderBackups();
    break;
  case 'about':
    html = renderAbout();
    break;
  case 'axes':
    html = axesUi.setHtml();
    break;
  default:
    html = '<p class="muted">' + esc(t('coming')) + '</p>';
  }
  setHtml($('settings-rows'), html);
  if (ui.setSection === 'offers') companyForm.mount($('set-company'));
  if (ui.setSection === 'machine' && $('set-machine-profile')) {
    machineForm.mount($('set-machine-profile'));
  }
}

async function settingsAction(act, el) {
  if (act === 'sim-arc-fail') {
    send('SIM_ARC FAIL=' + ((api.status.sim_io || {}).arc_fail ? 0 : 1));
    return;
  }
  if (act === 'sim-arc-loss') { send('SIM_ARC LOSS=1'); return; }
  if (act.startsWith('upd-') || act.startsWith('bak-')) {
    if (!access.can('settings')) { showToast(t('no_right')); return; }
    updates.action(act, el);
    return;
  }
  if (act === 'cfg-open') { cfgEditor.open(el.dataset.path); return; }
  if (act === 'cfg-reload') { cfgEditor.refresh(); cfgEditor.error = ''; renderSettings(); return; }
  if (act === 'cfg-goto') {
    ui.setSection = 'config';
    cfgEditor.refresh();
    renderSettings();
    return;
  }
  if (act === 'cfg-open-fluidnc') { cfgEditor.openFluidnc(); return; }
  if (act === 'reload-screen') { reloadScreen(); return; }
  if (act === 'motor-test') { motorTest(); return; }
  if (act === 'ill-pick') { pickIllustration(); return; }
  if (act === 'ill-reset') {
    store.set('illustration', '').then(() => renderSettings());
    return;
  }
  if (act === 'wizard-open') { wizard.open({ fresh: false }); return; }
  if (act === 'axes-add') { wizard.open({ fresh: false, axes: true }); return; }
  if (act === 'open-materials') { showTab('materials'); return; }
  if (act === 'login' || act === 'logout') { roleChipClick(); return; }
  if (act.startsWith('acc-')) { accessAction(act, el); return; }
}

// Settings / Machine with the FluidNC backend: board, link and the
// table of what works with FluidNC and what only with the Unimo core
function setupRow() {
  return access.can('settings') ? '<div class="set-row"><div class="lbl"><b>'
    + esc(t('su_open')) + '</b><span>' + esc(t('su_open_h'))
    + '</span></div><button class="b-accent" data-act="wizard-open" '
    + 'id="btn-wizard">' + esc(t('su_open_btn')) + '</button></div>' : '';
}

function renderFluidncMachine() {
  const st = api.status;
  const m = st.machine || {};
  const fn = m.fluidnc || {};
  const th = st.toolhead || {};
  const unit = settings.get('units') === 'in' ? ' in' : ' mm';
  const travel = [0, 1, 2].map((i) => {
    const a = (th.axis_minimum || [])[i];
    const b = (th.axis_maximum || [])[i];
    return a === undefined || Math.abs(a) > 1e5 ? '–' : fmtLen(b - a);
  }).join(' × ') + unit;
  return '<p class="muted">' + esc(t('fnc_note')) + '</p>'
    + setupRow()
    + infoRow(t('sm_type'), t('type_' + machineType()))
    + infoRow(t('fnc_backend'), 'FluidNC ' + (fn.version || '?'))
    + infoRow(t('fnc_link'), (fn.link || '–') + ' · '
      + t(fn.connected ? 'connected' : 'disconnected'))
    + infoRow(t('fnc_state'), fn.state || '–')
    + infoRow(t('sm_travel'), travel)
    + infoRow(t('sm_axes'), (th.homed_axes || '–').toUpperCase())
    + infoRow(t('fnc_config'), fn.config_file || '–')
    + '<h3 class="acc-h">' + esc(t('fnc_features')) + '</h3>'
    + '<div class="ft-table">' + FEATURE_ROWS.map(([key, f]) => {
      const on = f === null || feature(f);
      return '<div class="ft-row"><span>' + esc(t(key)) + '</span><b class="'
        + (on ? 'ok' : 'off') + '">' + esc(on ? t('ft_yes')
          : t('core_only')) + '</b></div>';
    }).join('') + '</div>';
}

// Settings / Access: role of this panel, users and the change log.
// Everything here is checked again by the API server (studio_access).
function renderAccess() {
  const inp = $('acc-name');
  if (inp) ui.accName = inp.value;
  const admin = access.can('settings');
  const inst = access.installed;
  let warn = '';
  if (!inst) warn = t('acc_not_installed');
  else if (access.setupMode()) warn = t('acc_setup_h');
  const rem = access.remaining();
  let html = '<p class="muted">' + esc(t('acc_note')) + '</p>'
    + (warn ? '<p class="acc-warn">' + esc(warn) + '</p>' : '')
    + '<div class="set-row"><div class="lbl"><b>' + esc(t('sa_current'))
    + '</b><span>' + esc((access.user() ? access.user() + ' · ' : '')
      + t('role_' + access.role())
      + (rem !== null && rem !== undefined
        ? ' · ' + t('acc_remaining') + ' ' + fmtTime(rem) : ''))
    + '</span></div>'
    + (inst && !access.setupMode() ? '<button class="b-accent" data-act="'
      + (access.loggedIn() ? 'logout' : 'login') + '">'
      + esc(t(access.loggedIn() ? 'logout' : 'login')) + '</button>' : '')
    + '</div>'
    + (access.loggedIn() ? '<p class="muted">' + esc(t('acc_stay_note'))
      + '</p>' : '')
    + setRow('lock', admin ? toggleBtn('data-store-toggle',
      'lock_cutting', access.lockWhileCutting(), t('sa_lock'))
      : '<span class="set-val">' + esc(access.lockWhileCutting()
        ? t('yes') : t('no')) + '</span>', 'sa_');
  // profiles: two permissions of the administrator for a real machine
  const pf = access.profileFlags();
  html += '<h3 class="acc-h">' + esc(t('sa_prof_h')) + '</h3>'
    + '<p class="muted">' + esc(t(pf.simulated ? 'sa_prof_sim'
      : 'sa_prof_real')) + '</p>'
    + ['dry', 'burn'].map((k) => setRow('prof_' + k, admin
      ? toggleBtn('data-act', 'acc-prof-' + k, pf['allow_' + k],
        t('sa_prof_' + k))
      : '<span class="set-val">' + esc(pf['allow_' + k] ? t('yes')
        : t('no')) + '</span>', 'sa_')).join('');
  if (!inst || !admin) return html;
  const users = ui.accUsers || [];
  html += '<h3 class="acc-h">' + esc(t('acc_users')) + '</h3>'
    + '<div id="acc-users">' + users.map((u) => '<div class="set-row">'
      + '<div class="lbl"><b>' + esc(u.name) + '</b><span>'
      + esc(t('role_' + u.role)) + '</span></div><div class="seg">'
      + '<button data-act="acc-pin" data-name="' + esc(u.name) + '" data-role="'
      + u.role + '">' + esc(t('acc_pin_change')) + '</button>'
      + '<button data-act="acc-del" data-name="' + esc(u.name) + '">'
      + esc(t('acc_delete')) + '</button></div></div>').join('')
    + '</div>'
    + '<div class="set-row acc-new"><input id="acc-name" maxlength="32" '
    + 'autocomplete="off" value="' + esc(ui.accName || '') + '" '
    + 'placeholder="' + esc(t('acc_name')) + '">'
    + '<div class="seg">' + ['operator', 'admin'].map((r) => '<button '
      + 'data-act="acc-role" data-role="' + r + '" class="'
      + ((ui.accRole || 'operator') === r ? 'sel' : '') + '">'
      + esc(t('role_' + r)) + '</button>').join('') + '</div>'
    + '<button class="b-accent" data-act="acc-add">' + esc(t('acc_add'))
    + '</button></div>'
    + '<h3 class="acc-h">' + esc(t('acc_audit')) + '</h3>'
    + '<div id="acc-audit" class="acc-audit">'
    + (ui.accAudit || []).map((e) => '<div class="acc-ev acc-'
      + esc(e.kind) + '"><span class="mono">'
      + esc(new Date(e.time * 1000).toLocaleString()) + '</span><b>'
      + esc(e.user || '–') + '</b><span>' + esc(t('acc_k_' + e.kind))
      + '</span><span class="mono">' + esc(e.what) + '</span></div>')
      .join('') + '</div>';
  if (!ui.accLoading) loadAccessLists();
  return html;
}

// Users and change log come from the server; render again when they do
async function loadAccessLists() {
  ui.accLoading = true;
  try {
    const [users, audit] = await Promise.all([access.users(),
                                              access.audit(40)]);
    const key = JSON.stringify([users, audit]);
    ui.accUsers = users;
    ui.accAudit = audit.slice().reverse();
    if (key !== ui.accKey && ui.tab === 'settings'
        && ui.setSection === 'access') {
      ui.accKey = key;
      renderSettings();
    }
  } catch (e) {
    showToast(t('acc_err') + ': ' + e.message);
  } finally {
    setTimeout(() => { ui.accLoading = false; }, 2000);
  }
}

function accessAction(act, el) {
  const fail = (e) => showToast(t('acc_err') + ': ' + e.message);
  const done = () => {
    ui.accKey = '';
    ui.accLoading = false;
    access.refresh();
  };
  if (act === 'acc-role') {
    ui.accRole = el.dataset.role;
    renderSettings();
  } else if (act === 'acc-prof-dry' || act === 'acc-prof-burn') {
    const key = act === 'acc-prof-dry' ? 'allow_dry' : 'allow_burn';
    const on = !access.profileFlags()[key];
    const go = () => access.setProfileFlag(key, on).then(() => {
      workMode.load();
      renderSettings();
    }).catch(fail);
    if (on && key === 'allow_burn') {
      confirmBox(t('sa_prof_burn_q')).then((ok) => { if (ok) go(); });
    } else go();
  } else if (act === 'acc-add') {
    const name = ($('acc-name').value || '').trim();
    if (!name) { showToast(t('acc_name_need')); return; }
    askPin(el, t('pin_new'), (pin) => {
      if (!/^\d{4,8}$/.test(pin)) { showToast(t('pin_short')); return; }
      access.saveUser(name, ui.accRole || 'operator', pin).then(() => {
        ui.accName = '';
        $('acc-name').value = '';
        showToast(t('saved'));
        done();
      }).catch(fail);
    });
  } else if (act === 'acc-pin') {
    askPin(el, t('pin_new'), (pin) => {
      if (!/^\d{4,8}$/.test(pin)) { showToast(t('pin_short')); return; }
      access.saveUser(el.dataset.name, el.dataset.role, pin).then(() => {
        showToast(t('saved'));
        done();
      }).catch(fail);
    });
  } else if (act === 'acc-del') {
    confirmBox(t('acc_del_q') + ' ' + el.dataset.name + '?').then((ok) => {
      if (ok) access.deleteUser(el.dataset.name).then(done).catch(fail);
    });
  }
}

function renderAbout() {
  const b = ui.branding;
  const name = b.studio_name || 'Unimo';
  const src = b.source_url || '';
  const core = (api.info || {}).software_version || '';
  const link = (u) => '<a href="' + u + '" target="_blank" rel="noopener">'
    + u.replace('https://', '') + '</a>';
  return '<div class="about">'
    + '<p class="about-sign"><b>' + esc(name) + ' – ' + esc(t('about_created'))
    + ' Lukáš Koprivňák © 2026</b></p>'
    + '<p class="about-based muted">' + esc(t('about_based_line')) + '</p>'
    + '<p>' + esc(t('about_text')) + '</p>'
    + '<p id="about-version"><b>' + esc(t('about_version')) + ':</b> Studio '
    + esc(ui.release || '–') + (core ? ' · Core ' + esc(core) : '')
    + (updates.parts().Link ? ' · Link ' + esc((updates.unimo || {}).loaded
      || t('ver_old')) : '') + '</p>'
    + '<p><b>' + esc(t('about_license')) + ':</b> GNU General Public '
    + 'License v3 (' + link('https://www.gnu.org/licenses/gpl-3.0.html')
    + ')</p>'
    + (src ? '<p><b>' + esc(t('about_source')) + ':</b> '
      + '<a href="' + esc(src) + '" target="_blank" rel="noopener">'
      + esc(src) + '</a></p>' : '')
    + '<details class="about-credits"><summary>' + esc(t('about_based'))
    + '</summary><ul>'
    + '<li>Klipper – ' + esc(t('about_authors_k')) + ', GPL v3 – '
    + link('https://github.com/Klipper3d/klipper') + '</li>'
    + '<li>Moonraker – ' + esc(t('about_authors_m')) + ', GPL v3 – '
    + link('https://github.com/Arksine/moonraker') + '</li>'
    + '<li>Mainsail – ' + esc(t('about_authors_ms')) + ', GPL v3 – '
    + link('https://github.com/mainsail-crew/mainsail') + '</li>'
    + '<li>occt-import-js 0.0.23 – Viktor Kovács, LGPL 2.1 – '
    + link('https://github.com/kovacsv/occt-import-js') + '</li>'
    + '<li>Open CASCADE Technology – Open Cascade SAS, LGPL 2.1 – '
    + link('https://github.com/Open-Cascade-SAS/OCCT') + '</li></ul>'
    + '<p class="muted"><b>' + esc(t('about_occt')) + ':</b> '
    + esc(t('about_occt_text')) + ' <a href="vendor/occt-import-js/'
    + 'license.occt-import-js.txt" target="_blank" rel="noopener">LGPL 2.1'
    + '</a></p>'
    + '</details>'
    + '<p>' + esc(t('about_fonts')) + '</p>'
    + '<p class="muted">' + esc(t('about_warranty')) + '</p></div>';
}

// ------------------------------------------------------------ screen sleep
function wake() {
  const ov = document.querySelector('.sleep');
  if (ov) ov.remove();
  document.body.classList.remove('asleep');
  clearTimeout(ui.idleTimer);
  const min = Number(settings.get('sleep'));
  if (min > 0) ui.idleTimer = setTimeout(trySleep, min * 60000);
}

function trySleep() {
  const s = machineState();
  if (s === 'run' || s === 'hold' || s === 'held' || s === 'jog') {
    wake();
    return;
  }
  const ov = document.createElement('div');
  ov.className = 'sleep';
  document.body.appendChild(ov);
  document.body.classList.add('asleep');     // only E-STOP stays visible
}

// ------------------------------------------------------------ binding
function bind() {
  bindEstop(api, showError);         // first, nothing may come before it
  guardTaps();
  $('btn-alarm-restart').onclick = async () => {
    if (!await confirmBox(t('confirm_restart'))) return;
    api.call('printer.firmware_restart').catch((e) =>
      showToast(t('alarm_restart') + ': ' + e.message));
  };
  $('btn-alarm-retry').onclick = () => api.reconnectNow();
  $('btn-alarm-home').onclick = () => homeAll();
  $('btn-home').onclick = () => homeAll();
  $('btn-alarm-setpos').onclick = (ev) => {
    ev.stopPropagation();
    openAxisKeypad('X', ev.currentTarget, 'set');
  };
  $('btn-zero-all').onclick = () => send('G10 L20 P0 X0 Y0 Z0');
  $('btn-goto-zero').onclick = async () => {
    if (await confirmBox(t('confirm_goto'))) send('G90\nG0 X0 Y0');
  };
  $('btn-touch').onclick = () => {
    const type = machineType();
    if (type === 'printer') {
      send(api.objects.includes('bed_mesh') ? 'BED_MESH_CALIBRATE' : 'G28');
    } else if ((api.settings || {})['gcode_macro touch_off']) {
      if (!probe.allowed()) { showTab('probe'); return; }
      send('TOUCH_OFF');
    } else {
      showTab('probe');
    }
  };
  // the switch Sheet | Profile and the Profile panel of Operation
  $('view-run').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cam]');
    if (!b) return;
    const a = b.dataset.cam;
    if (a === 'mode') {
      const why = await workMode.set(b.dataset.mode);
      if (why) showToast(t('mode_switch_err').replace('{err}', why));
    } else if (a === 'prof-prepare') showTab('prepare');
    else if (a === 'goto-axes') { ui.setSection = 'axes'; showTab('settings'); }
    else if (a.startsWith('sim-')) prepare.profile.sim.click(a, b.dataset);
    else profileView.click(a);
  });
  $('view-run').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-burn-act]');
    if (b) prepare.profile.sim.burn.click(b.dataset.burnAct);
  });
  $('view-run').addEventListener('change', (ev) => {
    const el = ev.target;
    const k = el.dataset && el.dataset.k;
    if (k === 'prof-active') {
      prepare.step.setActive(el.value).then(() => renderProfileRun());
    } else if (k && k.startsWith('sim:')) {
      prepare.profile.sim.change(k, el.value);
    } else if (k) profileView.change(k, el.value);
  });
  // the time slider follows the finger while it moves
  $('view-run').addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.classList && el.classList.contains('sim-slider')) {
      const sim = prepare.profile.sim;
      sim.pause();
      sim.T = Number(el.value) / 10;
      sim.draw();
    }
  });
  workMode.addEventListener('change', () => {
    render();
    if (ui.tab === 'prepare') prepare.render();
  });
  $('btn-dry').onclick = () => prepare.profile.sim.burn.click('dry');
  $('btn-start').onclick = async () => {
    const s = machineState();
    if (s === 'held' || s === 'hold') {
      goOn();
      return;
    }
    if (workMode.isProfile()) {
      // Profile mode: the one START starts the next stage of the bar
      prepare.profile.sim.burn.click('start');
      return;
    }
    const mp = workMode.startProblem();
    if (mp) { showError(mp); return; }
    const file = shownFile();
    if (!file) { log(t('pick_file'), 'err'); showToast(t('pick_file'));
                 return; }
    startFile(file);
  };
  async function startFile(file) {
    const prog = ui.progFile === file ? ui.prog : null;
    const why = updates.startProblem();
    if (why) { showError(why); return; }
    if (!await startCheck.start(prog ? prog.time.pierces : null)) return;
    if (!await edgeStartOk(file)) return;
    // work log: optional job number (cancel = do not start)
    if (!await workLog.askStart()) return;
    clearOldErrors();
    ui.starting = true;
    setTimeout(() => { ui.starting = false; }, 8000);
    api.call('printer.print.start', { filename: file })
      .catch(async (e) => {
        ui.starting = false;
        let text = e.message;
        // A failed program check: show its first errors, not the summary
        try {
          const r = await api.call('printer.objects.query',
                                   { objects: { cnc_program: null } });
          const lc = r.status.cnc_program.last_check || {};
          const lf = String(lc.filename || '').replace(/^"|"$/g, '');
          if (lf === file && (lc.errors || []).length) {
            const more = lc.errors.length - 1;
            text = lc.errors[0] + (more > 0 ? '\n(+' + more + ')' : '');
          }
        } catch (_) { /* keep the plain message */ }
        ui.jobError = { title: t('msg_start_err'), text };
        render();
      });
  }
  resumeStart = startFile;
  $('btn-pause').onclick = () => send(isCnc() ? 'CNC_HOLD' : 'PAUSE');
  $('btn-stop').onclick = () => {
    // a program: hold at once, then ask. Anything else just stops
    if (jobRunning()) stopDialog.open();
    else send(isCnc() ? 'CNC_STOP' : 'CANCEL_PRINT');
  };
  $('feed-down').onclick = () => feedStep(-10);
  $('feed-up').onclick = () => feedStep(10);
  $('jog-fast').onclick = () => {
    ui.jogFast = !ui.jogFast;
    $('jog-fast').setAttribute('aria-pressed', String(ui.jogFast));
  };
  document.querySelectorAll('[data-step]').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('[data-step]').forEach((x) =>
        x.classList.toggle('sel', x === b));
      ui.jogStep = Number(b.dataset.step);
    };
  });
  document.querySelectorAll('[data-rapid]').forEach((b) => {
    b.onclick = () => send('CNC_RAPID_OVERRIDE S=' + b.dataset.rapid);
  });
  document.querySelectorAll('[data-jog]').forEach((b) => {
    b.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      b.setPointerCapture(ev.pointerId);
      startJog(b.dataset.jog, Number(b.dataset.dir));
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      b.addEventListener(n, stopJog);
    }
  });
  window.addEventListener('blur', stopJog);
  document.addEventListener('visibilitychange', stopJog);
  const help = new Help({ $, t, lang: () => settings.get('lang'),
    studio: () => ui.branding.studio_name || 'Studio',
    where: () => ({ tab: ui.tab, sec: ui.setSection,
      offer: offerEditor.isOpen(),
      sub: ui.tab === 'prepare' ? prepare.sub : workLog.sub }) });
  for (const id of ['hdr-help', 'menu-help']) {
    $(id).onclick = () => {
      setMenu(false);
      if (help.isOpen()) help.close(); else help.open();
    };
  }
  // Phone: the tab bar becomes a menu behind the header button
  $('btn-menu').onclick = () =>
    setMenu(!document.body.classList.contains('menu-open'));
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    b.onclick = () => showTab(b.dataset.tab);
  });
  // The keypad that was open before this click: only that one is closed by
  // a click elsewhere, never the one a handler has just opened with the
  // same click (it bubbles up to the body afterwards)
  let kpBefore = null;
  document.addEventListener('click', () => { kpBefore = ui.kp; }, true);
  const clickedAway = (el) => ui.kp && ui.kp === kpBefore
    && !el.closest('#keypad');
  // Delegated clicks for generated controls
  document.body.addEventListener('click', (ev) => {
    const el = ev.target.closest('button');
    if (!el) {
      if (clickedAway(ev.target)) closeKeypad();
      return;
    }
    const d = el.dataset;
    if (d.zero) send('G10 L20 P0 ' + d.zero + '0');
    else if (d.axis) { ev.stopPropagation(); openAxisKeypad(d.axis, el); }
    else if (d.key) keypadInput(d.key);
    else if (d.kpmode) setKeypadMode(d.kpmode);
    else if (d.kp) keypadInput(d.kp);
    else if (d.sec) {
      ui.setSection = d.sec;
      if (d.sec === 'config') cfgEditor.refresh();
      renderSettings();
      // Phone: the section opens below the menu, bring it into view
      if (matchMedia('(max-width: 700px)').matches) {
        document.querySelector('.settings-body').scrollIntoView();
      }
    }
    else if (d.act) { ev.stopPropagation(); settingsAction(d.act, el); }
    else if (d.heat) { ev.stopPropagation(); heatKeypad(d.heat, el); }
    else if (d.heatOff) {
      send('TURN_OFF_HEATERS');
    } else if (d.extrude) {
      send('SAVE_GCODE_STATE NAME=studio_ext\nM83\nG1 E' + d.extrude
           + ' F300\nRESTORE_GCODE_STATE NAME=studio_ext');
    }
    else if (d.store) {
      store.set(d.store, d.v).catch(() => {});
    } else if (d.storeToggle) {
      store.set(d.storeToggle, !store.get(d.storeToggle, true))
        .catch(() => {});
    }
    else if (d.set) settings.set(d.set, d.v);
    else if (d.toggle) settings.set(d.toggle, !settings.get(d.toggle));
    else if (clickedAway(el)) closeKeypad();
  });
  document.addEventListener('keydown', (ev) => {
    if (!ui.kp) return;
    const k = ev.key === 'Enter' ? 'ok' : ev.key;
    if (/^[0-9.,-]$/.test(k) || ['ok', 'Escape', 'Backspace'].includes(k)) {
      ev.preventDefault();
      keypadInput(k);
    }
  });
  $('console-input').addEventListener('paste', async (ev) => {
    const text = (ev.clipboardData || window.clipboardData).getData('text');
    const lines = splitLines(text);
    if (!/[\r\n]/.test(text.trim()) || lines.length < 2) return;
    ev.preventDefault();
    if (!access.mayAct()) { loginOnly(); return; }
    // Several lines: each one is a separate command, in order; the first
    // failure stops the rest
    for (const line of lines) {
      try { await api.gcode(line); } catch (e) { break; }
    }
  });
  $('console-form').onsubmit = (ev) => {
    ev.preventDefault();
    const v = $('console-input').value.trim();
    if (!v) return;
    if (!access.mayAct()) { loginOnly(); return; }   // the text stays
    $('console-input').value = '';
    send(v);
  };
  for (const n of ['pointerdown', 'keydown']) {
    document.addEventListener(n, wake, true);
  }
  window.addEventListener('resize', drawPreview);
  // (a message above the preview changes its size too)
  new ResizeObserver(drawPreview).observe($('preview'));
  $('pv-top').onclick = () => setPreviewView('top');
  $('pv-3d').onclick = () => setPreviewView('3d');
  $('pv-follow').onclick = () => {
    preview.setFollow(!preview.follow);
    $('pv-follow').classList.toggle('sel', preview.follow);
  };
  $('pv-zin').onclick = () => preview.zoomBy(1.4);
  $('pv-zout').onclick = () => preview.zoomBy(1 / 1.4);
  $('pv-fit').onclick = () => preview.resetView();
  $('pv-full').onclick = () => {
    $('view-run').classList.toggle('full');
    $('pv-full').classList.toggle('sel');
    requestAnimationFrame(drawPreview);
  };
  api.addEventListener('files', (ev) => {
    // Reload the shown program when it was replaced on disk
    const item = (ev.detail || {}).item || {};
    if (item.path && item.path === ui.progFile) loadProgram(item.path);
  });
  settings.onChange((name) => {
    settings.apply();
    applyTo(document);
    if (name === 'sleep') wake();
    render();
    if (ui.tab === 'settings') renderSettings();
    requestAnimationFrame(drawPreview);
  });
  api.addEventListener('status', render);
  // The first-run wizard must not wait for the core: without a board
  // the core never gets ready
  api.addEventListener('wsid', () => maybeFirstRun());
  api.addEventListener('ready', () => {
    store.load();
    printer.tlChecked = false;
    if (machineType() === 'printer') {
      printer.loadHistory();
      if (ui.tab === 'print') printer.loadTimelapse();
    }
  });
  store.addEventListener('change', () => {
    render();
    if (ui.tab === 'settings') renderSettings();
    if (ui.tab === 'materials') materials.render();
  });
  $('hdr-role').onclick = (ev) => { ev.stopPropagation(); roleChipClick(); };
  $('hdr-power').onclick = (ev) => { ev.stopPropagation(); power.open(); };
  $('resume-open').onclick = () => resume.open();
  $('hdr-map').onclick = async () => {
    if (await confirmBox(t('sm_off_q'))) send('SHEET_MAP_OFF');
  };
  api.addEventListener('connection', (ev) => {
    if (!ev.detail) stopJog();
    else {
      access.connected();
      updates.connected();
      workMode.load();
    }
    render();
    if (ui.tab === 'settings') renderSettings();
  });
  // While offline: the banner counts the seconds since the drop
  setInterval(() => {
    if (!api.connected) renderAlarm('offline');
    updateNote();
  }, 1000);
  // The server ended this panel's session (inactivity, user changed)
  api.addEventListener('access', (ev) => {
    const why = (ev.detail || {}).reason;
    access.setToken('');
    access.refresh();
    if (why === 'timeout') showToast(t('acc_timeout'));
    else if (why === 'user_changed') showToast(t('acc_user_changed'));
  });
  access.addEventListener('change', accessChanged);
  for (const ev of ['pointerdown', 'keydown']) {
    document.addEventListener(ev, () => access.activity(), true);
  }
  api.addEventListener('gcode', (ev) => {
    log(ev.detail);
    // Errors reported by the core while a job runs or starts
    const line = String(ev.detail);
    // A refused start is reported by the start request itself
    if (line.startsWith('!! ') && ui.starting && !jobRunning()) return;
    if (line.startsWith('!! ') && (jobRunning() || ui.starting)) {
      ui.jobError = { title: t('msg_job_err'), text: loc(line.slice(3)) };
      render();
    } else if (line.startsWith('!! ') && !needsLogin(line)) {
      // (a program that failed shows it over the preview)
      const pm = loc((api.status.print_stats || {}).message).trim();
      if ((api.status.print_stats || {}).state === 'error' && pm
          && loc(line.slice(3)).trim() === pm) return;
      showError(t('msg_cmd_err') + ': ' + loc(line.slice(3)));
    }
  });
  $('pv-msg-more').onclick = () => {
    ui.msgOpen = ui.msgOpen ? null : ui.msgKey;
    render();
  };
  $('pv-msg-close').onclick = () => {
    ui.jobError = null;
    ui.closedMsg = ui.msgKey;
    ui.dismissedErr = (api.status.print_stats || {}).filename;
    render();
  };
  api.addEventListener('sent', (ev) => log('> ' + ev.detail, 'cmd'));
}

function setPreviewView(view) {
  preview.setView(view);
  $('pv-top').classList.toggle('sel', view === 'top');
  $('pv-3d').classList.toggle('sel', view === '3d');
}

function feedStep(delta) {
  const cur = (api.status.cnc_motion || {}).feed_override || 100;
  const v = Math.min(200, Math.max(10, Math.round(cur / 10) * 10 + delta));
  send('M220 S' + v);
}

// An error of a command stays until it is closed (a toast of 3 s is easy
// to miss while looking at the machine)
const NOTE_MS = 4000;
const NOTE_AGAIN_MS = 2000;      // the same error twice (event and answer)
let closedNote = { text: '', at: 0 };

// Error: stays until it is closed, the same text only once
function showError(message) {
  const text = loc(message).trim();
  const same = [...document.querySelectorAll('.toast-err')]
    .some((x) => x.firstChild.textContent === text);
  if (same || (closedNote.text === text
               && Date.now() - closedNote.at < NOTE_AGAIN_MS)) return;
  const el = document.createElement('div');
  el.className = 'toast toast-err';
  el.setAttribute('role', 'alert');
  const span = document.createElement('span');
  span.textContent = text;
  const b = document.createElement('button');
  b.innerHTML = icon('close');
  b.setAttribute('aria-label', t('close'));
  b.onclick = (ev) => {
    ev.stopPropagation();
    closedNote = { text, at: Date.now() };
    el.remove();
  };
  el.append(span, b);
  $('notes').appendChild(el);
}

// An update runs: said on every page, a tap opens Updates. Parts of
// different versions: a warning, when it is not just the moment of the
// restart
let diffSince = 0;
let diffShown = '';
function updateNote() {
  if (!updates) return;
  const there = ui.tab === 'settings' && ui.setSection === 'updates';
  const text = there ? '' : updates.progress();
  let el = $('upd-note');
  if (!text) { if (el) el.remove(); } else {
    if (!el) {
      el = document.createElement('button');
      el.id = 'upd-note';
      el.className = 'toast toast-upd';
      el.onclick = () => { ui.setSection = 'updates'; showTab('settings'); };
      $('notes').appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
  }
  const diff = api.connected && !updates.updating() ? updates.mismatch() : '';
  if (!diff) { diffSince = 0; return; }
  diffSince = diffSince || Date.now();
  if (Date.now() - diffSince > 15000 && diffShown !== diff) {
    diffShown = diff;
    showError(updates.startProblem());
  }
}

// Plain message: the newest one, goes away by itself; errors stay
function showToast(message) {
  const text = loc(message);
  if ([...document.querySelectorAll('.toast-err')].some((x) =>
    x.firstChild.textContent.endsWith(text))) return;   // already an error
  document.querySelectorAll('.toast:not(.toast-err)')
    .forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('notes').appendChild(el);
  setTimeout(() => el.remove(), NOTE_MS);
}

// Machine illustration: the user's own image (Settings -> Appearance,
// kept in the machine database) or the drawing in branding/plasma.svg
function illustration() {
  const own = store.get('illustration', '');
  if (own) return '<img src="' + esc(own) + '" alt="" class="illu">';
  // default: the render of the machine (branding/machine.jpg)
  return '<img src="branding/machine.jpg" alt="" class="illu">';
}

async function loadIllustration() {
  try {
    const r = await fetch('branding/plasma.svg');
    plasmaMarkup = (await r.text()).replace(/<!--[\s\S]*?-->/, '');
  } catch (e) { /* none */ }
}

// Own machine illustration: stored as a data URL in the machine database
function pickIllustration() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/jpeg,image/png,image/webp,image/svg+xml';
  inp.onchange = () => {
    const f = inp.files[0];
    if (!f) return;
    if (!/^image\/(jpeg|png|webp|svg\+xml)$/.test(f.type)) {
      showToast(t('su_app_bad')); return;
    }
    if (f.size > 2 * 1024 * 1024) { showToast(t('su_app_big')); return; }
    const rd = new FileReader();
    rd.onload = () => store.set('illustration', String(rd.result))
      .then(() => renderSettings()).catch((e) => showToast(e.message));
    rd.readAsDataURL(f);
  };
  inp.click();
}

// First start: no administrator and no finished wizard -> wizard
async function maybeFirstRun() {
  if (ui.firstRunChecked) return;
  await store.load();
  await access.refresh();
  ui.firstRunChecked = true;
  if (wizard.needed() && access.state && access.state.setup_mode) {
    boot.dismiss();
    wizard.open({ fresh: false });
  }
}

async function loadBranding() {
  try {
    const r = await fetch('branding/branding.json');
    ui.branding = await r.json();
    $('brand-name').textContent = (ui.branding.name || '').toUpperCase();
    document.title = ui.branding.studio_name || document.title;
  } catch (e) { /* keep defaults */ }
  // Release of this Studio (release_info.json of the release zip)
  try {
    const r = await fetch('release_info.json');
    if (r.ok) ui.release = (await r.json()).version || '';
  } catch (e) { /* not an installed release */ }
  watchVersion();
}

// Reload the screen (the kiosk keeps one page open for days): fetch the
// start files again so no old copy is used
async function reloadScreen() {
  try { await fetch('release_info.json', { cache: 'reload' }); } catch (e) { /* offline */ }
  location.reload();
}

// After an update (also a manual one) the page loaded at the start is old:
// when release_info.json shows another version, reload as soon as no
// program runs and the machine does not move
let versionTimer = 0;
let versionNoted = false;
function watchVersion() {
  if (versionTimer || !ui.release) return;
  versionTimer = setInterval(async () => {
    try {
      const r = await fetch('release_info.json', { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()).version || '';
      if (!v || v === ui.release) return;
      const moving = ((api.status.motion_report || {}).live_velocity || 0) > 0;
      if (jobRunning() || moving) {
        if (!versionNoted) { versionNoted = true; showToast(t('new_version_wait')); }
        return;
      }
      reloadScreen();
    } catch (e) { /* server restarting: try again */ }
  }, 30000);
}

settings.apply();
applyTo(document);
fillIcons(document);
const ctx = { api, esc, setHtml, fmtTime, toUnits, fmtLen, positions, ready,
  jobRunning, selectFile, confirmBox, openKeypad, log, need,
  needLogin, error: (m) => showError(m),
  probeAllowed: () => probe.allowed(),
  toast: (m) => showToast(m), unitName: () => settings.get('units') };
machineForm = new MachineForm({ can: (a) => access.can(a),
  gcode: (g) => api.gcode(g, true), toast: ctx.toast,
  call: (m, p) => api.call(m, p),
  // the new machine.cfg is read at the start of the core (the caller has
  // checked that no job runs: the server refuses to write during a job)
  restart: () => api.call('printer.firmware_restart') }, machineAssets,
store);
power = new PowerMenu(ctx);
api.addEventListener('power', (ev) => power.going(ev.detail));
resume = new ResumePanel(Object.assign({}, ctx, {
  preview: { setMarks: (m) => preview.setMarks(m) },
  showFile: (rel) => { if (ui.file !== rel) selectFile(rel); },
  startFile: (f) => resumeStart(f),
  homed: () => /x/i.test(String((api.status.toolhead || {}).homed_axes
                                 || '')) && /y/i.test(String((
    api.status.toolhead || {}).homed_axes || '')),
  toolMaterial: () => (api.status[api.toolName()] || {}).material || '',
  applyMaterial: (name) => materials.applyByName(name) }));
files = new Files(Object.assign({}, ctx, { can: (a) => access.can(a),
  programTime, timingKey: () => JSON.stringify(timing()) }));
probe = new Probe(Object.assign({}, ctx, { can: (a) => access.can(a) }));
updates = new Updates(Object.assign({}, ctx, {
  can: (a) => access.can(a),
  // board firmware: the step of the wizard that writes it (asks first)
  openFlash: () => wizard.open({ fresh: false, step: 12,
                                 standalone: true }),
  release: () => ui.release || '', note: updateNote,
  rerender: () => { if (ui.tab === 'settings') renderSettings(); } }));
sheetMap = new SheetMap(Object.assign({}, ctx, {
  can: (a) => access.can(a), program: () => ui.prog }));
cfgEditor = new ConfigEditor(Object.assign({}, ctx, {
  can: (a) => access.can(a), mainConfig,
  rerender: () => { if (ui.tab === 'settings') renderSettings(); } }));
// Edge start (no piercing): warn before the start when the program asks
// for it (marker in its first 4 KB) or the active material needs it
async function edgeStartOk(file) {
  const tool = api.toolName();
  const active = tool ? (api.status[tool] || {}).material : '';
  if (active && materials.list().some((m) => m.name === active
                                      && m.edge_start)) {
    return confirmBox(t('edge_warn_mat'));
  }
  let head = '';
  try {
    const r = await fetch('/server/files/gcodes/'
      + file.split('/').map(encodeURIComponent).join('/'),
    { headers: { Range: 'bytes=0-4095' }, cache: 'no-store' });
    if (r.ok && r.body) {
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      while (head.length < 4096) {
        const { done, value } = await reader.read();
        if (done) break;
        head += dec.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
    }
  } catch (e) { /* no warning without the file */ }
  if (isEdgeStartProgram(head.slice(0, 4096))) {
    return confirmBox(t('edge_warn'));
  }
  return true;
}

materials = new Materials(Object.assign({}, ctx, { store,
  can: (a) => access.can(a),
  toolDefaults: () => (api.status[api.toolName()] || {}).touch_defaults
    || {} }));
offers = new OfferStore({ api, can: (a) => access.can(a),
  user: () => access.user() });
offerEditor = new OfferEditor(ctx, $('offer'), offers);
offerEditor.openCompany = () => {
  ui.setSection = 'offers';
  showTab('settings');
};
offerEditor.onSaved = () => {
  if (ui.tab === 'history') workLog.loadOffers();
  if (ui.tab === 'prepare') prepare.render();
};
companyForm = new CompanyForm(Object.assign({}, ctx, {
  users: () => access.users(),
  saved: () => prepare.cost.companyChanged() }), offers);
workMode = new WorkMode(api);
// The type of the task decides the mode; the program remembers it (also
// after a restart of the core, which starts in Sheet)
workMode.onSet = (m) => { store.set('task_type', m).catch(() => {}); };
let taskRestored = false;
function restoreTask() {
  if (taskRestored || !workMode.known || !store.loaded || !api.objects
      || !api.status || !api.status.toolhead) {
    return;
  }
  taskRestored = true;
  // without [chuck] in machine.cfg nothing about profiles is shown: the
  // task is a sheet
  const m = machineAssets.hasChuck() ? store.get('task_type', '') : 'sheet';
  if (m && m !== workMode.mode && !jobRunning()) {
    workMode.set(m).then(() => {});
  }
}
workMode.addEventListener('change', restoreTask);
store.addEventListener('change', restoreTask);
api.addEventListener('ready', restoreTask);
api.addEventListener('status', restoreTask);
profileView = new ProfileView(Object.assign({}, ctx, { store }), () => {
  renderProfileRun();
  if (ui.tab === 'prepare') prepare.render();
});
prepare = new Prepare(Object.assign({}, ctx, { store, offers, workMode,
  profileView, machineProfile: () => machineAssets.profile(),
  assets: machineAssets, savedView: savedMachineView,
  machineSaved: () => machineAssets.saved(),
  hasChuck: () => machineAssets.hasChuck(),
  editor: offerEditor, openCompany: () => offerEditor.openCompany(),
  goRun: () => showTab('run'), can: (a) => access.can(a),
  user: () => access.user() }));
ctx.profileItems = (rates) => prepare.step.plan.offerItems(rates);
// the geometry of the rotary axis of a bar (kept by the core), or null
function rotaryGeometry() {
  for (const k of Object.keys(api.status)) {
    if (/^cnc_axis /.test(k) && api.status[k].role === 'rotary_a'
        && api.status[k].geometry) {
      return Object.assign({}, api.status[k].geometry,
        { keepout_xmax: api.status[k].keepout_xmax });
    }
  }
  return null;
}
workMode.hasRotary = () => Object.keys(api.status).some((k) =>
  /^cnc_axis /.test(k) && api.status[k].role === 'rotary_a');
const machineInfo = () => ({ profile: machineAssets.profile(),
  saved: machineAssets.saved() });
prepare.profile.sim = new ProfileRun({ esc, store, machine: machineInfo,
  blocked: () => workMode.blockedText(),
  blockedBtn: () => workMode.setupButton(esc), table: () => {
  // the work area of machine.cfg ([table]), else the travel of the axes
  const cfg = api.settings || {};
  const ax = (k) => {
    const c = cfg[k] || {};
    return c.position_max === undefined ? 0
      : c.position_max - (c.position_min || 0);
  };
  const lay = machineAssets.layout();
  return { x: lay ? lay.table.x : ax('stepper_x'),
    y: lay ? lay.table.y : ax('stepper_y'), z: ax('stepper_z') };
}, geo: () => rotaryGeometry() }, prepare);
prepare.profile.sim.host = () => {
  renderProfileRun();
  if (ui.tab === 'prepare') prepare.render();
};
prepare.profile.sim.burn = new BurnPanel({ esc, api, workMode,
  sim: prepare.profile.sim, needLogin: () => needLogin(),
  // the material of the profile (chosen when it is imported), not of the
  // sheet tool
  material: () => (prepare.step.active() || {}).material || '',
  history: async () => {
    if (!await workLog.askStart()) throw new Error(t('cancel'));
  },
  home: () => homeAll(),
  // an old part without a material: Prepare asks for it (nothing is filled
  // in silently)
  chooseMaterial: async () => {
    const rec = prepare.step.active();
    if (rec) prepare.step.open(rec.id);
    showTab('prepare');
  },
  // the row of the torch table that is missing: Prepare -> Torch / nozzle
  openTorch: () => {
    prepare.step.close();
    showTab('prepare');
    prepare.go('torch');
  },
  host: () => { renderProfileRun(); } });
// the live 3D view of Operation in Profile mode: the state of the machine
prepare.profile.live = new ProfileLive({ api, sim: prepare.profile.sim,
  burn: () => prepare.profile.sim.burn, assets: machineAssets,
  machine: () => machineInfo(),
  savedView: savedMachineView,
  // a plate in the machine view (Operation of a sheet with a machine
  // profile): what the plate job is
  plateMode: () => plateLiveOn(),
  plate: () => prepare.plateLive(),
  saveView: (v) => settings.set('mview', v.yaw.toFixed(1) + ','
    + v.pitch.toFixed(1)) });
machineAssets.addEventListener('change', () => liveDraw());
prepare.profile.live.bind();
let liveQueued = false;
let liveLast = 0;
// the live view is drawn at most about 8 times a second: on a small host
// (the simulation on a VM) the drawing must not take the time of the core
function liveDraw() {
  if (liveQueued || !(workMode.isProfile() || plateLiveOn())
    || $('view-run').hidden) return;
  liveQueued = true;
  const wait = Math.max(0, 125 - (performance.now() - liveLast));
  setTimeout(() => requestAnimationFrame(() => {
    liveQueued = false;
    liveLast = performance.now();
    prepare.profile.live.draw();
  }), wait);
}
api.addEventListener('status', liveDraw);
window.addEventListener('resize', liveDraw);
// the state of a burning bar: the screen follows it (not more than once a
// second while it burns)
let burnDrawn = 0;
api.addEventListener('status', () => {
  const bp = prepare.profile.sim.burn;
  if (!bp || !workMode.isProfile() || !bp.burn) return;
  const now = Date.now();
  if (bp.onStatus() && (bp.burn.phase !== 'burning' || now - burnDrawn
      > 1000)) {
    burnDrawn = now;
    renderProfileRun();
    prepare.profile.sim.draw();
  }
});
workLog = new History(Object.assign({}, ctx, { offers, editor: offerEditor,
  can: (a) => access.can(a), user: () => access.user(),
  material: () => ({ name: (api.status[api.toolName()] || {}).material
    || '' }) }));
workLog.onStatus = (st) => {
  const b = document.querySelector('#tabs [data-tab="history"]');
  if (b) b.classList.toggle('warn', !!(st && st.warn));
};
// the warning of a consumable over its limit shows on the tab even when
// the tab is not open
setInterval(() => { if (api.connected) workLog.refreshStatus(); }, 60000);
printer = new PrinterPanel(Object.assign({}, ctx, { send,
  can: (a) => access.can(a) }));
mill = new MillPanel(Object.assign({}, ctx, { send,
  can: (a) => access.can(a) }));
wizard = new SetupWizard(Object.assign({}, ctx, {
  store, access, cfg: () => cfgEditor, mainConfig,
  // the simulated machine (virtual pins): the wizard must not replace it
  isSim: () => !!api.status.sim_io,
  coreService: () => ((ui.branding || {}).name || 'unimo').toLowerCase()
    + '-core',
  setLang: (l) => {
    settings.set('lang', l); applyTo(document); render();
    if (!wizard.el.hidden) wizard.render();
  },
  lang: () => settings.get('lang'),
  plasmaSvg: () => illustration(),
  onDone: () => { render(); } }));
axesUi = new AxesUi(Object.assign({}, ctx, {
  can: (a) => access.can(a), cfg: () => cfgEditor, mainConfig,
  coreService: () => ((ui.branding || {}).name || 'unimo').toLowerCase()
    + '-core' }));
axesUi.after = () => {
  renderExtraAxes();
  if (ui.tab === 'settings' && ui.setSection === 'axes') renderSettings();
};
$('dro-xa').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-xa]');
  if (b && !b.disabled) axesUi.opClick(b);
});
$('extra-axes').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-xa]');
  if (b && !b.disabled) axesUi.opClick(b);
});
$('settings-rows').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-xa]');
  if (b && !b.disabled && ui.setSection === 'axes') axesUi.setClick(b);
});
bind();
render();
wake();
loadBranding();
loadIllustration();
// Start screen until the core is ready and the board is connected
const boot = new Boot({ api, esc, name: () => (ui.branding || {}).name
  || 'Unimo', illustration: () => illustration() });
loadIllustration().then(() => boot.update());
api.connect();
// Expose for tests and debugging in the browser console
window.studio = { api, sleep: trySleep, ui, settings, preview, files, probe, materials,
  store, access, updates, cfgEditor, sheetMap, printer, mill, wizard,
  prepare, workLog, toast: showToast };
