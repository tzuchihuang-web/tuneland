// Tuneland app: screens, stations, ride and sharing.
import { World, PATH_Z } from './world.js';
import { engine } from './audio.js';
import { renderGrid, beatLabel, lengthWords } from './grid.js';
import { AVATAR_OPTIONS } from './avatar.js';
import { ENVIRONMENTS, TEMPO, LENGTHS, noteName, pitchStyle, BEATS_PER_BAR } from './config.js';
import * as S from './song.js';
import * as store from './store.js';

const $ = id => document.getElementById(id);
const world = new World($('world'));
let P = store.load();
let screen = "start", station = null, undoStack = [], future = [], entrySnapshot = null;
let rideCtx = null, pendingRemix = null, focusKey = null, selectedNote = null, scrubbing = false;
let triedTempos = new Set();

const STATIONS = [
  { id: 'pitch', num: 1, name: 'High & Low', short: 'High & Low', x: 6, color: '#E4505D', ach: 'station-pitch' },
  { id: 'length', num: 2, name: 'Long & Short', short: 'Long & Short', x: 22, color: '#F08A2C', ach: 'station-length' },
  { id: 'tempo', num: 3, name: 'Fast & Slow', short: 'Fast & Slow', x: 38, color: '#4B78DB', ach: 'station-tempo' },
  { id: 'platform', num: 4, name: 'Platform', short: 'Platform', x: 56, color: '#2FA37A' },
];
const isDone = id => !!P.stations[id]?.done;
const isOpen = st => st.num === 1 || isDone(STATIONS[st.num - 2].id);

// ---------- helpers ----------
function show(name, modeClass = name) {
  screen = name;
  for (const s of ['start', 'setup', 'hub', 'station', 'ride']) $('screen-' + s).hidden = s !== name;
  document.body.className = 'mode-' + modeClass + (P.settings.reducedMotion ? ' reduced-motion' : '');
  $('hud').hidden = !['hub', 'station'].includes(name);
  world.resize();
}
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200); }
function announce(msg) { const a = $('announce'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 30); }
function award(id) { const a = store.unlock(P, id); if (a) toast(`Achievement: ${a.name}${a.reward !== 'Badge' ? ' · Unlocked ' + a.reward : ''}`); }
function save() { store.save(P); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function describeSong(song) {
  if (!song.melody.length) return 'Your coaster is a flat track with no notes yet.';
  const hi = Math.max(...song.melody.map(n => n.midi)), lo = Math.min(...song.melody.map(n => n.midi));
  const longs = song.melody.filter(n => n.dur >= 2).length;
  return `Your coaster has ${song.melody.length} notes. It climbs as high as ${noteName(hi)} and dips to ${noteName(lo)}, with ${longs} long flat stretches. At ${song.bpm} beats per minute the ride lasts ${Math.round(S.durationSeconds(song))} seconds.`;
}
function refreshWorldSong(song = P.song) { world.setSong(song); $('scene-desc').textContent = describeSong(song); }

function dialog(title, html, actions) {
  const d = $('dlg'); $('dlg-title').textContent = title; $('dlg-body').innerHTML = html;
  const box = $('dlg-actions'); box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button'); b.className = 'btn ' + (a.primary ? 'primary' : 'ghost'); b.textContent = a.label;
    b.addEventListener('click', () => { if (a.keepOpen !== true) d.close(); a.run && a.run(); }); box.append(b);
  }
  if (!d.open) d.showModal();
  $('dlg-title').focus();
  return d;
}

// ---------- start ----------
async function enter(muted) {
  P.settings.muted = muted; save(); engine.setMuted(muted); syncSoundBtn();
  try { await engine.unlock(); await engine.loadInstrument('piano'); } catch (e) { toast('Sound could not load. You can still play muted.'); }
  route();
}
$('btn-enter').addEventListener('click', () => enter(false));
$('btn-enter-muted').addEventListener('click', () => enter(true));

function route() {
  const h = location.hash;
  if (h.startsWith('#/ride?c=')) {
    try { const { song, author } = S.decodeSong(h.slice(9)); return startRide(song, { share: true, author }); }
    catch { toast('That share link looks broken.'); window.history.replaceState(null, "", "#/"); }
  }
  if (!P.created) return startSetup();
  goHub();
}

// ---------- setup ----------
let setupStep = 1;
function startSetup() { setupStep = 1; world.setLook(P.look); world.mode = 'portrait'; refreshWorldSong(); show('setup', 'station'); renderSetup(); }
function radios(name, legend, list, current, fmtLabel) {
  return `<fieldset><legend>${legend}</legend><div class="choices">${list.map(o => {
    const locked = o.unlock && !P.achievements.includes(o.unlock);
    return `<label class="choice"><input type="radio" name="${name}" value="${o.id}" ${o.id === current ? 'checked' : ''} ${locked ? 'disabled' : ''}><span>${fmtLabel ? fmtLabel(o) : esc(o.label)}${locked ? ' (locked)' : ''}</span></label>`;
  }).join('')}</div></fieldset>`;
}
const sw = o => `<span class="swatch" style="background:${o.color}"></span>${esc(o.label)}`;
function renderSetup() {
  const body = $('setup-body');
  $('setup-step').textContent = `Step ${setupStep} of 3`;
  $('setup-back').hidden = setupStep === 1;
  $('setup-next').textContent = setupStep === 3 ? 'Enter the park' : 'Next';
  if (setupStep === 1) {
    $('setup-title').textContent = 'Make your rider';
    body.innerHTML = `<label class="field" for="nm">Your name (optional)</label>
      <input id="nm" class="text-input" maxlength="24" autocomplete="nickname" value="${esc(P.name)}" aria-describedby="nm-hint">
      <p id="nm-hint" class="small">Shown on coasters you share. Leave it empty to use your rider code, ${esc(P.code)}.</p>
      ${radios('skin', 'Skin', AVATAR_OPTIONS.skin, P.look.skin, sw)}
      ${radios('hair', 'Hair', AVATAR_OPTIONS.hair, P.look.hair)}
      ${radios('hairColor', 'Hair colour', AVATAR_OPTIONS.hairColor, P.look.hairColor, sw)}
      ${radios('shirt', 'Shirt', AVATAR_OPTIONS.shirt, P.look.shirt, sw)}
      ${radios('hat', 'Hat', AVATAR_OPTIONS.hat, P.look.hat)}`;
    body.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', () => { P.look[r.name] = r.value; world.setLook(P.look); save(); }));
    $('nm').addEventListener('input', e => { P.name = store.cleanText(e.target.value, 24); save(); });
  } else if (setupStep === 2) {
    $('setup-title').textContent = 'Choose where your coaster runs';
    body.innerHTML = `<div class="big-choice" role="radiogroup" aria-label="Environment">${Object.entries(ENVIRONMENTS).map(([id, e]) => `
      <label class="choice"><input type="radio" name="env" value="${id}" ${P.env === id ? 'checked' : ''} ${e.available ? '' : 'disabled'}>
      <span>${esc(e.label)}<small>${id === 'meadow' ? 'Lamps and flowers keep the beat. Loud music fills the meadow with trees and animals.' : id === 'water' ? 'Coming in the next update.' : 'Unlock by finishing three coasters (coming soon).'}</small></span></label>`).join('')}</div>`;
  } else {
    $('setup-title').textContent = 'How do you want to start?';
    const remix = pendingRemix ? `<label class="choice"><input type="radio" name="start" value="remix" checked><span>Remix “${esc(pendingRemix.song.title || 'Untitled')}”<small>Start from the coaster you just rode${pendingRemix.author?.n ? ' by ' + esc(pendingRemix.author.n) : ''}.</small></span></label>` : '';
    body.innerHTML = `<div class="big-choice" role="radiogroup" aria-label="Starting point">${remix}
      <label class="choice"><input type="radio" name="start" value="scratch" ${pendingRemix ? '' : 'checked'}><span>Start from scratch<small>An empty, flat track. You place every note.</small></span></label>
      <label class="choice"><input type="radio" name="start" value="demo"><span>Load the demo song “Meadow Steps”<small>A finished 8-bar tune you can change at every station.</small></span></label></div>`;
  }
  $('setup-title').focus();
}
$('setup-back').addEventListener('click', () => { setupStep--; renderSetup(); });
$('setup-next').addEventListener('click', () => {
  if (setupStep < 3) { setupStep++; return renderSetup(); }
  const choice = document.querySelector('input[name=start]:checked')?.value || 'scratch';
  P.song = choice === 'demo' ? S.demoSong() : choice === 'remix' ? S.cloneSong(pendingRemix.song) : S.emptySong();
  if (choice === 'remix') P.song.remixOf = pendingRemix.author?.n || 'a friend';
  pendingRemix = null; P.created = true; P.stations = {}; save();
  award('first-ticket'); goHub();
});

// ---------- hub ----------
function goHub(walkTo = null) {
  engine.stop(); station = null;
  world.setLook(P.look); refreshWorldSong(); world.setBooths(STATIONS.map(st => ({ ...st, open: isOpen(st), done: isDone(st.id) })));
  world.mode = 'hub'; show('hub'); renderNav();
  if (walkTo !== null) world.walkTarget = walkTo;
  hubTick(true);
  $('walk-next').focus();
}
function nearestStation() {
  let best = null; for (const st of STATIONS) { const d = Math.abs(world.walkX - st.x); if (d < 3 && (!best || d < best.d)) best = { st, d }; }
  return best?.st || null;
}
let lastNear;
function hubTick(force) {
  const st = nearestStation();
  if (st === lastNear && !force) return; lastNear = st;
  const btn = $('enter-station');
  if (st && isOpen(st)) { btn.disabled = false; btn.textContent = `Enter ${st.name}`; $('hub-guide').textContent = guideHubLine(st); }
  else if (st) { btn.disabled = true; btn.textContent = 'Locked'; $('hub-guide').textContent = `${st.name} opens after you finish station ${st.num - 1}.`; }
  else { btn.disabled = true; btn.textContent = 'Enter station'; const next = STATIONS.find(s => !isDone(s.id)) || STATIONS.at(-1); $('hub-guide').textContent = `Walk to ${next.name}. Your coaster behind the path changes as you build your song.`; }
  if (st) announce(`You are at ${st.name}${isOpen(st) ? '' : ', locked'}.`);
}
function guideHubLine(st) {
  return { pitch: 'High notes lift the track, low notes bring it down. Come place some notes!', length: 'Long notes make long flat rails, short notes make short ones.', tempo: 'Tempo sets how fast the car runs. The track shape never changes here.', platform: 'Name your song, ride it, and share it with friends.' }[st.id];
}
function walkBy(dir) {
  const xs = STATIONS.map(s => s.x), cur = world.walkTarget ?? world.walkX;
  const target = dir > 0 ? xs.find(x => x > cur + 0.5) : [...xs].reverse().find(x => x < cur - 0.5);
  if (target !== undefined) world.walkTarget = target;
}
$('walk-next').addEventListener('click', () => walkBy(1));
$('walk-prev').addEventListener('click', () => walkBy(-1));
$('enter-station').addEventListener('click', () => { const st = nearestStation(); if (st && isOpen(st)) openStation(st.id); });
const held = new Set();
document.addEventListener('keydown', e => {
  if (screen !== 'hub' || $('dlg').open || e.target.matches('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'a', 'd'].includes(k)) { held.add(k); e.preventDefault(); }
  if ((k === 'e' || (k === 'enter' && e.target === document.body))) { const st = nearestStation(); if (st && isOpen(st)) openStation(st.id); }
});
document.addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); if (!held.delete(k) || screen !== 'hub' || held.size) return;
  // Settle at a station when you stop close to one.
  const near = STATIONS.find(st => Math.abs(st.x - world.walkX) < 5);
  if (near) world.walkTarget = near.x;
});

function renderNav() {
  const nav = $('station-nav'); nav.innerHTML = '';
  for (const st of STATIONS) {
    const b = document.createElement('button'); b.className = 'nav-stop'; b.disabled = !isOpen(st);
    b.innerHTML = `<span class="dot" style="background:${st.color}"></span>${st.num}<span class="nav-name">. ${esc(st.short)}</span>${isDone(st.id) ? ' ✓' : ''}`;
    b.setAttribute('aria-label', `Station ${st.num}, ${st.name}${isDone(st.id) ? ', finished' : isOpen(st) ? '' : ', locked'}`);
    if (station === st.id) b.setAttribute('aria-current', 'step');
    b.addEventListener('click', () => { if (screen === 'station') openStation(st.id); else world.walkTarget = st.x; });
    nav.append(b);
  }
}

// ---------- stations ----------
const GUIDE_SVGS = {
  face: (x, y, s = 1) => `<rect x="${x - 8 * s}" y="${y - 4 * s}" width="${4 * s}" height="${6 * s}" fill="#1F2A44"/><rect x="${x + 4 * s}" y="${y - 4 * s}" width="${4 * s}" height="${6 * s}" fill="#1F2A44"/><rect x="${x - 5 * s}" y="${y + 6 * s}" width="${10 * s}" height="${2.5 * s}" fill="#c1585a"/>`,
  cube: (x, y, w, h, c = '#FFC845') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${c}" stroke="#1F2A44" stroke-width="2.5"/>`,
};
function guideSvg(id) {
  const g = GUIDE_SVGS;
  if (id === 'pitch') return g.cube(8, 58, 26, 26, '#F6D880') + g.cube(36, 38, 26, 26, '#F9CF5F') + g.cube(64, 12, 30, 30) + g.face(79, 24, 0.9);
  if (id === 'length') return g.cube(6, 22, 108, 26) + g.face(22, 33, 0.9) + g.cube(6, 58, 30, 26, '#F6D880');
  if (id === 'tempo') return '<path d="M6 30h22M2 44h26M8 58h20" stroke="#1F2A44" stroke-width="3" stroke-linecap="round"/>' + g.cube(36, 18, 52, 52) + g.face(62, 40, 1.2);
  return g.cube(30, 14, 56, 56) + g.face(58, 38, 1.2) + '<rect x="78" y="54" width="34" height="22" rx="3" fill="#fff" stroke="#1F2A44" stroke-width="2.5"/><path d="M84 62h20M84 68h14" stroke="#1F2A44" stroke-width="2"/>';
}

const DEF = {
  pitch: {
    guide: 'Each column is one beat. Pick a row to place a note there. Higher row, higher note, higher track.',
    help: 'Click or press Enter on a square to place a note. Choose the same square again to remove it. Moving across the grid moves forward in time; moving up raises the pitch. Two notes cannot sound in the same column here; notes that sound together are chords, which you will build at a later station.',
    goals: s => [['Place at least 4 notes', s.melody.length >= 4], ['Use at least 3 different notes', new Set(s.melody.map(n => n.midi)).size >= 3], ['Bonus: use all five of C, D, E, G and A', usesAllFive(s)]],
  },
  length: {
    guide: 'Select a note, then make it longer or shorter. The car always moves at the same speed here, so only the length of each rail changes.',
    help: 'Click a note to select it. Use the length buttons, or press 1 to 4. Click an empty square to the right of the selected note, in the same row, to stretch it to there. Click an empty square elsewhere to add a short note. Remove a note to leave a rest: the track stays level and turns pale while it is silent.',
    goals: s => [['Make a short note (half a beat)', s.melody.some(n => n.dur <= 0.5)], ['Make a long note (two beats or more)', s.melody.some(n => n.dur >= 2)], ['Leave a rest (a moment of silence)', hasRest(s)]],
  },
  tempo: {
    guide: 'Tempo is how fast the beats go by. Watch the car: the track keeps exactly the same shape, only the speed changes.',
    help: 'Drag the slider or use the arrow keys to change the tempo, measured in beats per minute. You can also tap the Tap button in time with your own beat. Trees sway once per beat, so they speed up too.',
    goals: () => [['Try a slow tempo (80 or below)', [...triedTempos].some(t => t <= 80)], ['Try a fast tempo (130 or above)', [...triedTempos].some(t => t >= 130)]],
  },
  platform: {
    guide: 'Your coaster is ready to board. Give your song a name, take a ride, then share it.',
    help: 'Riding plays your whole song from the start. The share link holds your entire song, so friends can ride it without an account. The link also shows your name or rider code.',
    goals: s => [['Name your song (optional)', !!s.title], ['Ride your coaster', !!P.stations.platform?.rode], ['Make a share link', P.achievements.includes('first-share')]],
  },
};
const usesAllFive = s => [0, 2, 4, 7, 9].every(pc => s.melody.some(n => n.midi % 12 === pc));
function hasRest(s) { if (!s.melody.length) return false; let t = 0; for (const n of s.melody) { if (n.start > t) return true; t = n.start + n.dur; } return t < S.totalBeats(s); }

function openStation(id) {
  station = id; selectedNote = null; focusKey = null; undoStack = []; future = []; entrySnapshot = S.cloneSong(P.song);
  if (id === 'tempo') triedTempos = new Set([P.song.bpm]);
  const st = STATIONS.find(s => s.id === id), def = DEF[id];
  show('station'); renderNav();
  $('station-num').textContent = `Station ${st.num}`;
  $('station-title').textContent = st.name;
  $('station-guide').textContent = def.guide;
  $('station-helptext').textContent = def.help; $('station-helptext').hidden = true; $('station-help').setAttribute('aria-expanded', 'false');
  $('guide-svg').innerHTML = guideSvg(id);
  $('st-finish').textContent = id === 'platform' ? 'Done' : 'Finish station';
  ['st-undo', 'st-redo', 'st-reset'].forEach(b => { $(b).hidden = id === 'platform'; });
  world.mode = P.settings.reducedMotion ? 'side' : (world.stationView || 'side'); syncViewBtn();
  refreshWorldSong(); engine.setSong(P.song); engine.loop = true; engine.onEnd = null;
  engine.play(0);
  renderStation(); $('station-title').focus();
}

function renderStation() {
  const body = $('station-body'), id = station, song = P.song;
  if (id === 'pitch') {
    body.innerHTML = `<div class="toolbar" role="group" aria-label="Song length">
      <span class="small">Song length:</span>
      <button class="btn ghost small-btn" data-bars="8" aria-pressed="${song.bars === 8}">8 bars</button>
      <button class="btn ghost small-btn" data-bars="16" aria-pressed="${song.bars === 16}">16 bars</button>
      <button class="btn ghost small-btn" id="clear-mel">Clear all notes</button></div><div id="grid"></div>`;
    body.querySelectorAll('[data-bars]').forEach(b => b.addEventListener('click', () => change(() => S.setBars(song, +b.dataset.bars), `Song is now ${b.dataset.bars} bars long.`)));
    $('clear-mel').addEventListener('click', () => change(() => { song.melody = []; }, 'All notes cleared. The track is flat.'));
    const g = renderGrid($('grid'), song, { res: 1, colW: 34, focusKey, onCell: ({ midi, beat }) => {
      focusKey = { midi, beat };
      let result;
      change(() => { result = S.setPitchAt(song, beat, midi); }, null);
      if (result !== 'removed') engine.playNote(midi, 0.45);
      announce(result === 'removed' ? `Removed ${noteName(midi)} at ${beatLabel(beat)}.` : `${noteName(midi)} at ${beatLabel(beat)}. The track ${trendWord(song, beat)}.`);
      if (usesAllFive(song)) award('all-five');
    } });
    if (focusKey) g.focusCell(focusKey.midi, focusKey.beat);
  }
  if (id === 'length') {
    const sel = selectedNote;
    body.innerHTML = `<div class="toolbar" role="group" aria-label="Note length">
      <span class="small" id="sel-info">${sel ? `Selected: ${noteName(sel.midi)} at ${beatLabel(sel.start)}, ${lengthWords(sel.dur)}` : 'Select a note to change its length.'}</span></div>
      <div class="toolbar">${LENGTHS.map((l, i) => `<button class="btn ghost small-btn" data-len="${l.beats}" ${sel ? '' : 'disabled'} aria-pressed="${sel ? sel.dur === l.beats : false}" aria-keyshortcuts="${i + 1}">${l.name} · ${l.detail}</button>`).join('')}
      <button class="btn ghost small-btn" id="rm-note" ${sel ? '' : 'disabled'} aria-keyshortcuts="Delete">Remove note (rest)</button></div>
      ${song.melody.length ? '' : '<p class="helptext">There are no notes yet. Click any square to add a short note, or go back to High &amp; Low.</p>'}
      <div id="grid"></div>`;
    body.querySelectorAll('[data-len]').forEach(b => b.addEventListener('click', () => setLen(+b.dataset.len)));
    $('rm-note').addEventListener('click', removeSelected);
    const g = renderGrid($('grid'), song, { res: 0.5, colW: 26, selected: sel, focusKey, onCell: ({ midi, beat }) => {
      focusKey = { midi, beat };
      const hit = S.noteAt(song, beat);
      if (hit && hit.midi === midi) { selectedNote = hit; engine.playNote(hit.midi, hit.dur * 60 / song.bpm); announce(`Selected ${noteName(hit.midi)}, ${lengthWords(hit.dur)}.`); return renderStation(); }
      if (selectedNote && midi === selectedNote.midi && beat >= selectedNote.start + selectedNote.dur && !hit) { return setLen(beat + 0.5 - selectedNote.start); }
      let added;
      change(() => { S.setPitchAt(song, beat, midi, 0.5); added = S.noteStartingAt(song, beat); }, null);
      selectedNote = added; engine.playNote(midi, 0.3); announce(`Added a short ${noteName(midi)} at ${beatLabel(beat)}. It is selected.`); renderStation();
    } });
    if (focusKey) g.focusCell(focusKey.midi, focusKey.beat);
  }
  if (id === 'tempo') {
    body.innerHTML = `<div class="tempo-box">
      <p class="tempo-read" id="tempo-read" aria-hidden="true">${song.bpm} BPM</p>
      <label class="field" for="tempo">Tempo (beats per minute)</label>
      <input id="tempo" type="range" min="${TEMPO.min}" max="${TEMPO.max}" step="1" value="${song.bpm}" aria-valuetext="${song.bpm} beats per minute">
      <div class="scale-labels" aria-hidden="true"><span>Slow ${TEMPO.min}</span><span>Fast ${TEMPO.max}</span></div>
      <div class="toolbar" style="margin-top:10px">
        <button class="btn ghost small-btn" data-bpm="70">Stroll · 70</button>
        <button class="btn ghost small-btn" data-bpm="100">Walk · 100</button>
        <button class="btn ghost small-btn" data-bpm="140">Run · 140</button>
        <button class="btn ghost small-btn" id="tap">Tap the beat</button>
      </div>
      <p id="tempo-info" class="small">${tempoInfo(song)}</p></div>`;
    $('tempo').addEventListener('input', e => setBpm(+e.target.value, false));
    $('tempo').addEventListener('change', e => setBpm(+e.target.value, true));
    body.querySelectorAll('[data-bpm]').forEach(b => b.addEventListener('click', () => setBpm(+b.dataset.bpm, true)));
    let taps = [];
    $('tap').addEventListener('click', () => {
      const now = performance.now(); taps = taps.filter(t => now - t < 3000); taps.push(now);
      if (taps.length >= 3) { const gaps = taps.slice(1).map((t, i) => t - taps[i]); const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length; setBpm(Math.round(60000 / avg), true); }
      else announce(`Keep tapping: ${taps.length} of 3.`);
    });
  }
  if (id === 'platform') {
    body.innerHTML = `<label class="field" for="title">Song name (optional)</label>
      <input id="title" class="text-input" maxlength="30" value="${esc(song.title)}" placeholder="Untitled">
      <p class="small">${song.bars} bars · ${song.melody.length} notes · ${song.bpm} BPM · ride lasts ${Math.round(S.durationSeconds(song))} seconds${song.remixOf ? ` · remix of a coaster by ${esc(song.remixOf)}` : ''}</p>
      <div class="row"><button class="btn primary" id="ride-me">Ride my coaster</button><button class="btn ghost" id="share-me">Get share link</button><button class="btn ghost" id="keep-me">Save to My coasters</button></div>
      <div id="share-box"></div>`;
    $('title').addEventListener('input', e => { song.title = store.cleanText(e.target.value, 30); save(); updateGoals(); });
    $('ride-me').addEventListener('click', () => startRide(P.song, { share: false }));
    $('share-me').addEventListener('click', makeShare);
    $('keep-me').addEventListener('click', keepCoaster);
  }
  updateGoals(); updateUndo();
}
function trendWord(song, beat) {
  const i = song.melody.findIndex(n => n.start === beat); if (i <= 0) return 'starts at this height';
  const a = song.melody[i - 1].midi, b = song.melody[i].midi;
  return b > a ? 'climbs' : b < a ? 'drops' : 'stays level';
}
function tempoInfo(song) { return `At ${song.bpm} BPM each beat lasts ${(60 / song.bpm).toFixed(2)} seconds, and the whole ride lasts ${Math.round(S.durationSeconds(song))} seconds. The track shape is unchanged.`; }
function setBpm(v, commit) {
  v = Math.max(TEMPO.min, Math.min(TEMPO.max, v));
  engine.retime(); P.song.bpm = v; triedTempos.add(v);
  $('tempo').value = v; $('tempo').setAttribute('aria-valuetext', `${v} beats per minute`);
  $('tempo-read').textContent = `${v} BPM`; $('tempo-info').textContent = tempoInfo(P.song);
  if (commit) { save(); announce(`${v} beats per minute. The car ${v >= 120 ? 'races' : v <= 80 ? 'strolls' : 'cruises'} along the same track.`); $('scene-desc').textContent = describeSong(P.song); }
  updateGoals();
}
function setLen(beats) {
  const n = selectedNote; if (!n) return;
  change(() => S.setLength(P.song, n, beats), null);
  engine.playNote(n.midi, n.dur * 60 / P.song.bpm);
  announce(`${noteName(n.midi)} now lasts ${lengthWords(n.dur)}. Its rail is ${n.dur >= 2 ? 'long and flat' : n.dur <= 0.5 ? 'short' : 'medium'}.`);
}
function removeSelected() {
  const n = selectedNote; if (!n) return;
  change(() => S.removeNote(P.song, n), `Removed ${noteName(n.midi)}. That stretch is now a rest: silent, level and pale.`);
  selectedNote = null; renderStation();
}
document.addEventListener('keydown', e => {
  if (screen !== 'station' || station !== 'length' || $('dlg').open || e.target.matches('input, textarea')) return;
  if (['1', '2', '3', '4'].includes(e.key) && selectedNote) { e.preventDefault(); setLen(LENGTHS[+e.key - 1].beats); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNote) { e.preventDefault(); removeSelected(); }
});

function change(fn, msg) {
  undoStack.push(JSON.stringify(P.song.melody.map(n => ({ ...n }))) + '|' + P.song.bars); future = [];
  const selIndex = selectedNote ? P.song.melody.indexOf(selectedNote) : -1;
  fn(); afterChange(msg, selIndex);
}
function afterChange(msg) {
  save(); refreshWorldSong(); engine.setSong(P.song);
  if (selectedNote && !P.song.melody.includes(selectedNote)) selectedNote = null;
  if (msg) announce(msg);
  renderStation();
}
function restore(state) { const [mel, bars] = state.split('|'); P.song.melody = JSON.parse(mel); P.song.bars = +bars; selectedNote = null; }
$('st-undo').addEventListener('click', () => { if (!undoStack.length) return; future.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); restore(undoStack.pop()); afterChange('Undone.'); });
$('st-redo').addEventListener('click', () => { if (!future.length) return; undoStack.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); restore(future.pop()); afterChange('Redone.'); });
$('st-reset').addEventListener('click', () => dialog('Reset this station?', '<p>Your song goes back to how it was when you entered this station.</p>', [
  { label: 'Cancel' },
  { label: 'Reset', primary: true, run: () => { undoStack.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); P.song = S.cloneSong(entrySnapshot); selectedNote = null; engine.retime(); afterChange('Station reset.'); } },
]));
function updateUndo() { $('st-undo').disabled = !undoStack.length; $('st-redo').disabled = !future.length; }
function updateGoals() {
  const list = $('station-goals'); if (!station) return;
  const goals = DEF[station].goals(P.song);
  list.innerHTML = goals.map(([t, ok]) => `<li class="${ok ? 'met' : ''}">${esc(t)}<span class="visually-hidden">${ok ? ', done' : ', not yet'}</span></li>`).join('');
}
$('station-help').addEventListener('click', e => { const h = $('station-helptext'); h.hidden = !h.hidden; e.currentTarget.setAttribute('aria-expanded', String(!h.hidden)); });
$('st-leave').addEventListener('click', () => { const st = STATIONS.find(s => s.id === station); goHub(); world.walkX = st.x; });
$('st-finish').addEventListener('click', () => {
  const st = STATIONS.find(s => s.id === station);
  P.stations[station] = { ...(P.stations[station] || {}), done: true }; save();
  if (st.ach) award(st.ach);
  const next = STATIONS[st.num]; goHub(); world.walkX = st.x;
  if (next) { world.walkTarget = next.x; toast(`${st.name} finished. ${next.name} is open!`); }
});

// coaster preview controls
$('cc-play').addEventListener('click', () => { if (engine.playing) engine.pause(); else engine.play(); syncPlayBtn(); });
const scrub = $('cc-scrub');
scrub.addEventListener('pointerdown', () => { scrubbing = true; });
scrub.addEventListener('pointerup', () => { scrubbing = false; });
scrub.addEventListener('input', () => { engine.seek(+scrub.value); });
$('cc-view').addEventListener('click', () => { world.stationView = world.mode === 'side' ? 'ride' : 'side'; world.mode = world.stationView; syncViewBtn(); });
function syncViewBtn() {
  const b = $('cc-view'); b.textContent = world.mode === 'side' ? 'Ride view' : 'Side view';
  b.setAttribute('aria-label', world.mode === 'side' ? 'Switch to ride view, behind the car' : 'Switch to side view of the whole track');
}
function syncPlayBtn() { $('cc-play').textContent = engine.playing ? 'Pause' : 'Play'; }

// ---------- sharing ----------
function shareUrl() {
  const author = { n: store.displayName(P) };
  return `${location.origin}${location.pathname}#/ride?c=${S.encodeSong(P.song, author)}`;
}
async function makeShare() {
  const url = shareUrl();
  $('share-box').innerHTML = `<label class="field" for="share-url">Share link</label><input id="share-url" class="text-input" readonly value="${esc(url)}"><div class="row"><button class="btn primary" id="copy-share">Copy link</button></div><p class="small">Anyone with this link can ride your coaster. It shows your name or rider code (${esc(store.displayName(P))}).</p>`;
  $('copy-share').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { $('share-url').select(); toast('Press Ctrl+C or Cmd+C to copy.'); }
  });
  $('share-url').focus(); $('share-url').select();
  award('first-share'); updateGoals();
}
function keepCoaster() {
  const copy = S.cloneSong(P.song); copy.saved = new Date().toISOString();
  P.coasters = [copy, ...P.coasters].slice(0, 10); save();
  toast(`Saved “${copy.title || 'Untitled'}” to My coasters (${P.coasters.length} of 10).`);
}

// ---------- ride ----------
function startRide(song, { share, author }) {
  rideCtx = { song, share, author };
  if (share) world.setLook(P.created ? P.look : undefined);
  refreshWorldSong(song); engine.stop(); engine.setSong(song); engine.loop = false; engine.onEnd = endRide;
  world.mode = P.settings.reducedMotion ? 'side' : 'ride';
  show('ride', share ? 'share' : 'ride'); document.body.classList.add('mode-ride');
  $('ride-sign').hidden = !share; $('ride-play').hidden = !share;
  $('ride-title').textContent = song.title || 'Untitled';
  $('ride-by').textContent = share ? `Made by ${author?.n || 'a Tuneland rider'}` : '';
  syncRideView();
  if (share) { $('ride-play').focus(); $('ride-pause').disabled = true; }
  else { $('ride-pause').disabled = false; engine.play(0); $('ride-pause').focus(); }
}
$('ride-play').addEventListener('click', async () => {
  try { await engine.unlock(); } catch { /* muted */ }
  $('ride-play').hidden = true; $('ride-sign').hidden = true; $('ride-pause').disabled = false;
  await engine.play(0); $('ride-pause').focus();
});
$('ride-pause').addEventListener('click', () => { if (engine.playing) engine.pause(); else engine.play(); $('ride-pause').textContent = engine.playing ? 'Pause' : 'Resume'; });
$('ride-restart').addEventListener('click', () => { engine.stop(); engine.play(0); $('ride-pause').textContent = 'Pause'; $('ride-pause').disabled = false; $('ride-play').hidden = true; $('ride-sign').hidden = true; });
$('ride-view').addEventListener('click', () => { world.mode = world.mode === 'ride' ? 'side' : 'ride'; syncRideView(); });
function syncRideView() { $('ride-view').textContent = world.mode === 'ride' ? 'Side view' : 'Ride view'; }
$('ride-exit').addEventListener('click', () => { engine.stop(); if (rideCtx.share) buildYourOwn(); else openStation('platform'); });
function endRide() {
  $('ride-pause').textContent = 'Pause';
  if (rideCtx.share) return buildYourOwn();
  P.stations.platform = { ...(P.stations.platform || {}), rode: true }; save(); award('first-ride');
  dialog('That was your song!', `<p>${esc(describeSong(P.song))}</p>`, [
    { label: 'Ride again', run: () => { engine.play(0); } },
    { label: 'Back to the platform', primary: true, run: () => openStation('platform') },
  ]);
}
function buildYourOwn() {
  const { song, author } = rideCtx;
  dialog('Build your own coaster', `<p>Every hill, flat stretch and flower on that ride came from the music in “${esc(song.title || 'Untitled')}”. In Tuneland you build a song one station at a time, and it becomes your own coaster.</p>`, [
    { label: 'Ride again', run: () => { engine.stop(); engine.play(0); } },
    { label: 'Remix this coaster', run: () => { pendingRemix = { song, author }; leaveShare(); } },
    { label: 'Start my own', primary: true, run: () => { pendingRemix = null; leaveShare(); } },
  ]);
}
function leaveShare() {
  window.history.replaceState(null, '', location.pathname);
  engine.stop();
  if (P.created && pendingRemix) { P.song = S.cloneSong(pendingRemix.song); P.song.remixOf = pendingRemix.author?.n || 'a friend'; P.stations = {}; pendingRemix = null; save(); award('first-ticket'); return goHub(); }
  if (P.created) return goHub();
  startSetup();
}

// ---------- menu ----------
$('btn-menu').addEventListener('click', openMenu);
function openMenu() {
  const ach = store.ACHIEVEMENTS.map(a => `<li class="${P.achievements.includes(a.id) ? 'got' : ''}"><b>${P.achievements.includes(a.id) ? '✓ ' : ''}${esc(a.name)}</b>${esc(a.how)}${a.reward !== 'Badge' ? ` Unlocks: ${esc(a.reward)}.` : ''}</li>`).join('');
  const mine = P.coasters.length ? `<ul class="ach-list">${P.coasters.map((c, i) => `<li><b>${esc(c.title || 'Untitled')}</b>${c.bars} bars · ${c.melody.length} notes · ${c.bpm} BPM <div class="row"><button class="btn ghost small-btn" data-load="${i}">Load</button><button class="btn ghost small-btn" data-del="${i}">Delete</button></div></li>`).join('')}</ul>` : '<p class="small">No saved coasters yet. Use “Save to My coasters” at the Platform.</p>';
  const d = dialog('Menu', `
    <h3>Settings</h3>
    <label class="switch"><input type="checkbox" id="set-rm" ${P.settings.reducedMotion ? 'checked' : ''}> Reduce motion (rides use the side view)</label>
    <label class="switch"><input type="checkbox" id="set-mute" ${P.settings.muted ? 'checked' : ''}> Mute sound</label>
    <h3>Achievements (${P.achievements.length} of ${store.ACHIEVEMENTS.length})</h3><ul class="ach-list">${ach}</ul>
    <h3>My coasters</h3>${mine}
    <h3>Save code</h3><p class="small">Your progress is saved in this browser. Copy this code to keep a backup or move to another device.</p>
    <textarea id="code-out" class="code-box" readonly aria-label="Your save code">${esc(store.saveCode(P))}</textarea>
    <div class="row"><button class="btn ghost small-btn" id="code-copy">Copy save code</button></div>
    <label class="field" for="code-in">Restore from a save code</label><textarea id="code-in" class="code-box"></textarea>
    <div class="row"><button class="btn ghost small-btn" id="code-load">Restore</button><button class="btn ghost small-btn" id="start-over">Start over</button></div>`,
  [{ label: 'Close', primary: true }]);
  $('set-rm').addEventListener('change', e => { P.settings.reducedMotion = e.target.checked; world.reducedMotion = e.target.checked; document.body.classList.toggle('reduced-motion', e.target.checked); if (e.target.checked && world.mode === 'ride') { world.mode = 'side'; syncViewBtn(); } save(); });
  $('set-mute').addEventListener('change', e => { P.settings.muted = e.target.checked; engine.setMuted(e.target.checked); syncSoundBtn(); save(); });
  $('code-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('code-out').value); toast('Save code copied.'); } catch { $('code-out').select(); } });
  $('code-load').addEventListener('click', () => { try { P = store.restoreCode($('code-in').value); save(); d.close(); toast('Progress restored.'); goHub(); } catch (err) { toast(err.message || 'That code did not work.'); } });
  $('start-over').addEventListener('click', () => dialog('Start over?', '<p>This clears your rider, song and achievements in this browser. Copy your save code first if you want to keep them.</p>', [
    { label: 'Cancel' }, { label: 'Start over', primary: true, run: () => { P = store.freshProfile(); save(); startSetup(); } }]));
  d.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', () => { P.song = S.clampSong(P.coasters[+b.dataset.load]); save(); d.close(); toast('Coaster loaded.'); goHub(); }));
  d.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { P.coasters.splice(+b.dataset.del, 1); save(); d.close(); openMenu(); }));
}
$('btn-sound').addEventListener('click', () => { P.settings.muted = !P.settings.muted; engine.setMuted(P.settings.muted); syncSoundBtn(); save(); });
function syncSoundBtn() { const b = $('btn-sound'); b.setAttribute('aria-pressed', String(P.settings.muted)); b.querySelector('.visually-hidden').textContent = P.settings.muted ? 'Sound is off. Turn sound on' : 'Mute sound'; }
$('brand').addEventListener('click', e => { e.preventDefault(); if (screen === 'station') { const st = STATIONS.find(s => s.id === station); goHub(); world.walkX = st.x; } });

// Pause rides when the tab is hidden.
document.addEventListener('visibilitychange', () => { if (document.hidden && engine.playing) { engine.pause(); syncPlayBtn(); if (screen === 'ride') $('ride-pause').textContent = 'Resume'; } });
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/ride?c=')) route(); });

// ---------- loop ----------
world.reducedMotion = P.settings.reducedMotion;
engine.setMuted(P.settings.muted); syncSoundBtn();
world.setLook(P.look); refreshWorldSong();
if (location.hash.startsWith('#/ride?c=')) $('btn-enter').textContent = 'Open the coaster';
let last = performance.now(), uiTick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (screen === 'hub') {
    const dir = (held.has('arrowright') || held.has('d') ? 1 : 0) - (held.has('arrowleft') || held.has('a') ? 1 : 0);
    if (dir) { world.walkTarget = Math.max(-6, Math.min(62, world.walkX + dir * 2)); }
    hubTick(false);
  }
  const beat = (screen === 'station' || screen === 'ride') ? engine.beat() : 0;
  world.update(dt, beat);
  if ((uiTick += dt) > 0.1) {
    uiTick = 0;
    if (screen === 'station') {
      const len = S.totalBeats(P.song); scrub.max = String(len);
      if (!scrubbing && document.activeElement !== scrub) scrub.value = String(Math.round(beat * 2) / 2);
      $('cc-time').textContent = `Bar ${Math.floor(beat / BEATS_PER_BAR) + 1} · Beat ${Math.floor(beat % BEATS_PER_BAR) + 1}`;
      scrub.setAttribute('aria-valuetext', beatLabel(Math.round(beat * 2) / 2)); syncPlayBtn();
    }
    if (screen === 'ride' && rideCtx) {
      const spb = 60 / rideCtx.song.bpm;
      $('ride-time').textContent = `${fmt(beat * spb)} / ${fmt(S.durationSeconds(rideCtx.song))}`;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
void pitchStyle; void PATH_Z;
window.__tuneland = { world, engine, get profile() { return P; } }; // for automated tests
