// Tuneland app: screens, the talking guide, stations, ride and sharing.
import { World } from './world.js';
import { engine } from './audio.js';
import { renderGrid, beatLabel, lengthWords } from './grid.js';
import { AVATAR_OPTIONS } from './avatar.js';
import { ENVIRONMENTS, TEMPO, LENGTHS, noteName, pitchStyle, BEATS_PER_BAR, SCALE } from './config.js';
import { Conversation } from './dialogue.js';
import { heightAt } from './track.js';
import * as S from './song.js';
import * as store from './store.js';

const $ = id => document.getElementById(id);
const world = new World($('world'));
let P = store.load();
let screen = 'start', station = null, undoStack = [], future = [], entrySnapshot = null;
let rideCtx = null, pendingRemix = null, focusKey = null, selectedNote = null, scrubbing = false;
let triedTempos = new Set();

const STATIONS = [
  { id: 'pitch', num: 1, name: 'High & Low', x: 6, color: '#E4505D', ach: 'station-pitch' },
  { id: 'length', num: 2, name: 'Long & Short', x: 22, color: '#F08A2C', ach: 'station-length' },
  { id: 'tempo', num: 3, name: 'Fast & Slow', x: 38, color: '#4B78DB', ach: 'station-tempo' },
  { id: 'platform', num: 4, name: 'Platform', x: 56, color: '#2FA37A' },
];
const isDone = id => !!P.stations[id]?.done;
const isOpen = st => st.num === 1 || isDone(STATIONS[st.num - 2].id);
const stationById = id => STATIONS.find(s => s.id === id);

// ---------- helpers ----------
function show(name, modeClass = name) {
  screen = name;
  for (const s of ['start', 'setup', 'hub', 'station', 'ride']) $('screen-' + s).hidden = s !== name;
  document.body.className = 'mode-' + modeClass + (P.settings.reducedMotion ? ' reduced-motion' : '');
  $('hud').hidden = !['hub', 'station'].includes(name);
  $('bubble').hidden = name !== 'hub';
  world.resize(); syncBadgeCount();
}
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3400); }
function announce(msg) { const a = $('announce'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 30); }
function award(id) {
  const a = store.unlock(P, id); if (!a) return;
  toast(`Badge earned: ${a.name}${a.reward !== 'Badge' ? '. Unlocked: ' + a.reward : ''}`); syncBadgeCount();
}
function syncBadgeCount() { $('badge-count').textContent = `Badges ${P.achievements.length}/${store.ACHIEVEMENTS.length}`; }
function save() { store.save(P); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const riderName = () => store.displayName(P);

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
    b.addEventListener('click', () => { if (!a.keepOpen) d.close(); a.run && a.run(b); }); box.append(b);
  }
  if (!d.open) d.showModal();
  $('dlg-title').focus();
  return d;
}

// ---------- start ----------
async function enter(muted) {
  P.settings.muted = muted; save(); engine.setMuted(muted); syncSoundBtn();
  try { await engine.unlock(); await engine.loadInstrument('piano'); } catch { toast('Sound could not load. You can still play muted.'); }
  route();
}
$('btn-enter').addEventListener('click', () => enter(false));
$('btn-enter-muted').addEventListener('click', () => enter(true));

function route() {
  const h = location.hash;
  if (h.startsWith('#/ride?c=')) {
    try { const { song, author } = S.decodeSong(h.slice(9)); return startRide(song, { share: true, author }); }
    catch { toast('That share link looks broken.'); window.history.replaceState(null, '', '#/'); }
  }
  if (!P.created) return startSetup();
  goHub();
}

// ---------- setup ----------
let setupStep = 1;
function startSetup() { setupStep = 1; world.setLook(P.look); world.mode = 'portrait'; refreshWorldSong(); show('setup'); renderSetup(); }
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
      <span>${esc(e.label)}<small>${id === 'meadow' ? 'Flowers open with your notes and trees sway with the beat.' : id === 'water' ? 'Coming in the next update.' : 'Unlock by finishing three coasters (coming soon).'}</small></span></label>`).join('')}</div>`;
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
  pendingRemix = null; P.created = true; P.stations = {}; P.welcomed = false; save();
  award('first-ticket'); goHub();
});

// ---------- hub: the guide talks from above its own head ----------
const hubTalk = new Conversation({ text: $('bubble-text'), actions: $('bubble-actions') });
let lastNear = undefined;

function goHub() {
  engine.stop(); station = null;
  world.setLook(P.look); refreshWorldSong();
  world.setBooths(STATIONS.map(st => ({ ...st, short: st.name, open: isOpen(st), done: isDone(st.id) })));
  world.mode = 'hub'; show('hub'); renderNav();
  lastNear = undefined; hubTick(true);
  setTimeout(() => hubTalk.focusFirst(), 50);
}
function nearestStation() {
  let best = null; for (const st of STATIONS) { const d = Math.abs(world.walkX - st.x); if (d < 3 && (!best || d < best.d)) best = { st, d }; }
  return best?.st || null;
}
const nextStation = () => STATIONS.find(s => !isDone(s.id) && isOpen(s)) || STATIONS.at(-1);
function hubTick(force) {
  const st = world.walkTarget === null ? nearestStation() : null;
  if (st === lastNear && !force) return; lastNear = st;
  if (world.walkTarget !== null && !force) return;
  if (!P.welcomed) {
    P.welcomed = true; save();
    return hubTalk.start([
      { say: `Hi ${riderName()}! I'm your guide. I'm a cube, but I change shape to show you how music works.`, next: 'Hi!' },
      { say: 'See the coaster behind us? It is your song. Every station changes one part of the music, and the track changes with it.', next: 'Got it' },
      { say: `Let's start at ${nextStation().name}.`, actions: [{ label: `Walk to ${nextStation().name}`, primary: true, run: () => walkTo(nextStation().x) }] },
    ]);
  }
  if (st && isOpen(st)) {
    hubTalk.start([{ say: hubLine(st), actions: [{ label: `Enter ${st.name}`, primary: true, run: () => openStation(st.id) }, ...(isDone(st.id) ? [{ label: 'Next stop', run: () => walkBy(1) }] : [])] }]);
    announce(`You are at ${st.name}. Press E or Enter to go in.`);
  } else if (st) {
    hubTalk.start([{ say: `${st.name} opens after you finish ${STATIONS[st.num - 2].name}.`, actions: [{ label: `Walk to ${nextStation().name}`, primary: true, run: () => walkTo(nextStation().x) }] }]);
  } else {
    const n = nextStation();
    hubTalk.start([{ say: `Next up: ${n.name}.`, actions: [{ label: `Walk to ${n.name}`, primary: true, run: () => walkTo(n.x) }] }]);
  }
}
function hubLine(st) {
  if (isDone(st.id)) return `${st.name} is done. You can go back in and change things any time.`;
  return {
    pitch: 'This is High & Low. Here you choose how high or low each note is, and the track follows.',
    length: 'Long & Short is next door. Here notes get longer or shorter, and so do the rails.',
    tempo: 'Fast & Slow decides how quickly the beats go by. Watch the car change speed.',
    platform: 'The Platform! Name your song, ride it from start to finish, and share it.',
  }[st.id];
}
function walkTo(x) { world.walkTarget = x; hubTalk.start([{ say: 'Off we go!' }]); }
function walkBy(dir) {
  const xs = STATIONS.map(s => s.x), cur = world.walkTarget ?? world.walkX;
  const target = dir > 0 ? xs.find(x => x > cur + 0.5) : [...xs].reverse().find(x => x < cur - 0.5);
  if (target !== undefined) walkTo(target);
}
$('walk-next').addEventListener('click', () => walkBy(1));
$('walk-prev').addEventListener('click', () => walkBy(-1));

// Keys use physical key codes so they also work with an input method (for example Zhuyin) switched on.
const held = new Set();
const isField = t => t.matches('input, textarea, select, [contenteditable]');
document.addEventListener('keydown', e => {
  if (screen !== 'hub' || $('dlg').open || isField(e.target)) return;
  if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) { held.add(e.code); e.preventDefault(); return; }
  const onButton = e.target.closest('button, a');
  if (e.code === 'KeyE' || ((e.code === 'Enter' || e.code === 'NumpadEnter') && !onButton)) {
    const st = nearestStation(); if (st && isOpen(st)) { e.preventDefault(); openStation(st.id); }
  }
});
document.addEventListener('keyup', e => {
  if (!held.delete(e.code) || screen !== 'hub' || held.size) return;
  const near = STATIONS.find(st => Math.abs(st.x - world.walkX) < 5);
  if (near) world.walkTarget = near.x;
});

function renderNav() {
  const nav = $('station-nav'); nav.innerHTML = '';
  for (const st of STATIONS) {
    const b = document.createElement('button'); b.className = 'nav-stop'; b.disabled = !isOpen(st);
    b.innerHTML = `<span class="dot" style="background:${st.color}"></span>${st.num}.<span class="nav-name"> ${esc(st.name)}</span>${isDone(st.id) ? ' ✓' : ''}`;
    b.setAttribute('aria-label', `Station ${st.num}, ${st.name}${isDone(st.id) ? ', finished' : isOpen(st) ? '' : ', locked'}`);
    if (station === st.id) b.setAttribute('aria-current', 'step');
    b.addEventListener('click', () => { if (screen === 'station') openStation(st.id); else walkTo(st.x); });
    nav.append(b);
  }
}

// ---------- the guide's shapes ----------
const cube = (x, y, w, h, c = '#FFD23A') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${c}" stroke="#1B1540" stroke-width="2.5"/>`;
const face = (x, y, s = 1, mood = 'calm') => `<rect x="${x - 9 * s}" y="${y - 5 * s}" width="${5 * s}" height="${7 * s}" fill="#1B1540"/><rect x="${x + 4 * s}" y="${y - 5 * s}" width="${5 * s}" height="${7 * s}" fill="#1B1540"/>` +
  (mood === 'happy' ? `<path d="M${x - 7 * s} ${y + 6 * s} Q${x} ${y + 13 * s} ${x + 7 * s} ${y + 6 * s}" stroke="#c1585a" stroke-width="${3 * s}" fill="none" stroke-linecap="round"/>` : `<rect x="${x - 6 * s}" y="${y + 7 * s}" width="${12 * s}" height="${3 * s}" fill="#c1585a"/>`);
const SHAPES = {
  cube: () => cube(30, 14, 60, 60) + face(60, 40, 1.3),
  happy: () => cube(30, 10, 60, 60) + face(60, 36, 1.3, 'happy') + '<path d="M18 20l6 4M102 20l-6 4M14 40h7M106 40h-7" stroke="#1B1540" stroke-width="3" stroke-linecap="round"/>',
  stairs: () => cube(6, 62, 28, 28, '#FBE3A1') + cube(36, 40, 28, 50, '#FCD574') + cube(66, 10, 34, 80) + face(83, 30, 1),
  long: () => cube(4, 34, 112, 30) + face(22, 46, 1),
  short: () => cube(46, 40, 28, 28) + face(60, 52, .8),
  fast: () => '<path d="M6 30h22M2 46h26M8 62h20" stroke="#1B1540" stroke-width="4" stroke-linecap="round"/>' + cube(36, 18, 60, 60) + face(66, 44, 1.3),
  slow: () => cube(30, 30, 60, 52) + face(60, 52, 1.2) + '<path d="M58 22q6-10 14-4" stroke="#1B1540" stroke-width="3" fill="none"/>',
  ticket: () => cube(18, 14, 60, 60) + face(48, 40, 1.3, 'happy') + '<rect x="72" y="52" width="42" height="28" rx="4" fill="#fff" stroke="#1B1540" stroke-width="3"/><path d="M80 62h26M80 70h18" stroke="#1B1540" stroke-width="3"/>',
};
const setShape = s => { $('guide-svg').innerHTML = (SHAPES[s] || SHAPES.cube)(); };

// ---------- stations: the guide explains, waits for you to try, then hands over ----------
const dock = new Conversation({ text: $('dock-text'), actions: $('dock-actions'), onShape: setShape });
const freeStep = (say) => ({ say, shape: 'happy' });

const SCRIPTS = {
  pitch: () => [
    { say: 'Welcome to High & Low. Here you decide how high or low each note is. The car stays parked at the start until you make your first change.', shape: 'stairs', next: 'Show me' },
    { say: 'In the grid, each column is one beat, so left to right is time. Each row is a note: the higher the row, the higher the note.', shape: 'stairs', highlight: '#grid', next: 'OK' },
    { say: 'Try it: pick any empty square to place a note.', shape: 'cube', highlight: '#grid',
      wait: (t, d) => t === 'note' && d.result !== 'removed' && `You heard ${noteName(d.midi)}. Look at the coaster: the track moves to that height exactly when the note plays.` },
    { say: 'Now place a note right after it, in a higher row.', shape: 'stairs',
      wait: (t, d) => t === 'note' && d.result !== 'removed' && (d.prev && d.midi > d.prev ? 'A higher note makes the track climb. A lower one makes it dip.' : 'That works too. Higher than the note before means a climb, lower means a dip.') },
    { say: 'Changed your mind? Pick a square that already has a note to take it away.', shape: 'cube',
      wait: (t, d) => t === 'note' && d.result === 'removed' && 'Gone. Where there is no note, the track simply stays level.' },
    freeStep('Your turn. Write a melody with at least 4 notes and 3 different heights. Press Finish station when it sounds right to you.'),
  ],
  length: () => [
    { say: 'This is Long & Short. Every note can last a different amount of time. The car waits until you change a note.', shape: 'long', next: 'Tell me more' },
    { say: 'Here the car always moves at the same speed. So a long note becomes a long flat rail, and a short note becomes a short one.', shape: 'long', next: 'OK' },
    { say: 'First, pick a note in the grid to select it.', shape: 'cube', highlight: '#grid',
      wait: t => t === 'select' && 'Selected. It has a yellow glow in the grid.' },
    { say: 'Now press Very long.', shape: 'long', highlight: '#len-buttons',
      wait: (t, d) => t === 'length' && d.dur >= 2 && 'See its rail stretch out? You hear the note longer, and the car spends longer on that flat part.' },
    { say: 'Now try Short.', shape: 'short', highlight: '#len-buttons',
      wait: (t, d) => t === 'length' && d.dur <= 0.5 && 'Short notes make quick little steps in the track.' },
    { say: 'Last trick: Remove note leaves a rest. Silence keeps the track level and turns its middle stripe pale.', shape: 'cube', highlight: '#rm-note',
      wait: t => t === 'remove' && 'That pale stretch is your rest: a moment of quiet in the song.' },
    freeStep('Your turn. Mix short notes, long notes and rests until the rhythm feels good, then press Finish station.'),
  ],
  tempo: () => [
    { say: 'This is Fast & Slow. Tempo is how quickly the beats go by, counted in beats per minute.', shape: 'fast', next: 'OK' },
    { say: 'The car is parked for now. Once you change the tempo it starts, and only its speed changes. The track keeps exactly the same shape.', shape: 'cube', next: 'Let me try' },
    { say: 'Press Run to speed up.', shape: 'fast', highlight: '#tempo-presets',
      wait: (t, d) => t === 'bpm' && d.bpm >= 130 && 'The car speeds up and the trees sway faster, one sway per beat. The hills and rails stay exactly where they were.' },
    { say: 'Now press Stroll.', shape: 'slow', highlight: '#tempo-presets',
      wait: (t, d) => t === 'bpm' && d.bpm <= 80 && 'Slower and calmer. The ride takes longer, but not one rail moved.' },
    freeStep('Your turn. Use the slider, or tap Tap the beat in time with your own pulse. Then press Finish station.'),
  ],
  platform: () => [
    { say: 'Your coaster is ready to board. Give your song a name, or leave it blank.', shape: 'ticket', highlight: '#title', next: 'OK' },
    { say: 'Press Ride my coaster to ride your whole song from the first note to the last.', shape: 'ticket', highlight: '#ride-me',
      wait: t => t === 'ride' && true },
    freeStep('Want friends to ride it? Get a share link. They can ride it, then build their own.'),
  ],
};

const GOALS = {
  pitch: s => [['Place at least 4 notes', s.melody.length >= 4], ['Use at least 3 different notes', new Set(s.melody.map(n => n.midi)).size >= 3], ['Bonus: use all five of C, D, E, G and A', usesAllFive(s)]],
  length: s => [['Make a short note (half a beat)', s.melody.some(n => n.dur <= 0.5)], ['Make a long note (two beats or more)', s.melody.some(n => n.dur >= 2)], ['Leave a rest', hasRest(s)]],
  tempo: () => [['Try a slow tempo (80 or below)', [...triedTempos].some(t => t <= 80)], ['Try a fast tempo (130 or above)', [...triedTempos].some(t => t >= 130)]],
  platform: s => [['Name your song (optional)', !!s.title], ['Ride your coaster', !!P.stations.platform?.rode], ['Make a share link', P.achievements.includes('first-share')]],
};
const usesAllFive = s => [0, 2, 4, 7, 9].every(pc => s.melody.some(n => n.midi % 12 === pc));
function hasRest(s) { if (!s.melody.length) return false; let t = 0; for (const n of s.melody) { if (n.start > t) return true; t = n.start + n.dur; } return t < S.totalBeats(s); }

function openStation(id) {
  station = id; selectedNote = null; focusKey = null; undoStack = []; future = []; entrySnapshot = S.cloneSong(P.song);
  if (id === 'tempo') triedTempos = new Set([P.song.bpm]);
  const st = stationById(id);
  show('station'); renderNav();
  $('station-title').textContent = `${st.num}. ${st.name}`;
  $('st-finish').textContent = id === 'platform' ? 'Done' : 'Finish station';
  ['st-undo', 'st-redo', 'st-reset'].forEach(b => { $(b).hidden = id === 'platform'; });
  world.mode = P.settings.reducedMotion ? 'side' : (world.stationView || 'side'); syncViewBtn();
  refreshWorldSong(); engine.setSong(P.song); engine.loop = true; engine.onEnd = null;
  // The car waits at the start until the player changes something, then it starts running.
  engine.stop(); engine.seek(0); waitForEdit = id !== 'platform'; syncPlayBtn();
  renderStation();
  const seen = P.stations[id]?.toured;
  dock.start(seen ? [freeStep(`Welcome back to ${st.name}. Change anything you like. Press Hear the tips again for the walkthrough.`)] : SCRIPTS[id]());
  if (!seen) { P.stations[id] = { ...(P.stations[id] || {}), toured: true }; save(); }
  $('station-title').focus();
}
$('st-tips').addEventListener('click', () => { dock.start(SCRIPTS[station]()); dock.focusFirst(); });

function renderStation() {
  const body = $('station-body'), id = station, song = P.song;
  if (id === 'pitch') {
    body.innerHTML = `<div class="toolbar" role="group" aria-label="Song length">
      <span class="small">Song length</span>
      <button class="btn ghost small-btn" data-bars="8" aria-pressed="${song.bars === 8}">8 bars</button>
      <button class="btn ghost small-btn" data-bars="16" aria-pressed="${song.bars === 16}">16 bars</button>
      <button class="btn ghost small-btn" id="clear-mel">Clear all notes</button></div><div id="grid"></div>`;
    body.querySelectorAll('[data-bars]').forEach(b => b.addEventListener('click', () => change(() => S.setBars(song, +b.dataset.bars), `Song is now ${b.dataset.bars} bars long.`)));
    $('clear-mel').addEventListener('click', () => change(() => { song.melody = []; }, 'All notes cleared. The track is flat.'));
    const g = renderGrid($('grid'), song, { res: 1, colW: 34, focusKey, onCell: ({ midi, beat }) => {
      focusKey = { midi, beat };
      let result;
      change(() => { result = S.setPitchAt(song, beat, midi); }, null);
      const i = song.melody.findIndex(n => n.start === beat);
      const prev = i > 0 ? song.melody[i - 1].midi : null;
      if (result !== 'removed') { engine.playNote(midi, 0.45); engine.seek(Math.max(0, beat - 1.5)); }
      announce(result === 'removed' ? `Removed ${noteName(midi)} at ${beatLabel(beat)}.` : `${noteName(midi)} at ${beatLabel(beat)}. The track ${trendWord(song, beat)}.`);
      if (usesAllFive(song)) award('all-five');
      dock.emit('note', { result, midi, beat, prev });
    } });
    if (focusKey) g.focusCell(focusKey.midi, focusKey.beat);
  }
  if (id === 'length') {
    const sel = selectedNote;
    body.innerHTML = `<p class="small" id="sel-info">${sel ? `Selected: ${noteName(sel.midi)} at ${beatLabel(sel.start)}, ${lengthWords(sel.dur)}.` : 'Select a note in the grid to change its length.'}</p>
      <div class="toolbar" id="len-buttons" role="group" aria-label="Note length">${LENGTHS.map((l, i) => `<button class="btn ghost small-btn" data-len="${l.beats}" ${sel ? '' : 'disabled'} aria-pressed="${sel ? sel.dur === l.beats : false}" aria-keyshortcuts="${i + 1}">${l.name}: ${l.detail}</button>`).join('')}
      <button class="btn ghost small-btn" id="rm-note" ${sel ? '' : 'disabled'} aria-keyshortcuts="Delete">Remove note (rest)</button></div>
      ${song.melody.length ? '' : '<p class="small">There are no notes yet. Click any square to add a short note, or go back to High &amp; Low.</p>'}
      <div id="grid"></div>`;
    body.querySelectorAll('[data-len]').forEach(b => b.addEventListener('click', () => setLen(+b.dataset.len)));
    $('rm-note').addEventListener('click', removeSelected);
    const g = renderGrid($('grid'), song, { res: 0.5, colW: 26, selected: sel, focusKey, onCell: ({ midi, beat }) => {
      focusKey = { midi, beat };
      const hit = S.noteAt(song, beat);
      if (hit && hit.midi === midi) {
        selectedNote = hit; engine.playNote(hit.midi, hit.dur * 60 / song.bpm); engine.seek(Math.max(0, hit.start - 1));
        announce(`Selected ${noteName(hit.midi)}, ${lengthWords(hit.dur)}.`); renderStation(); dock.emit('select', {}); return;
      }
      if (selectedNote && midi === selectedNote.midi && beat >= selectedNote.start + selectedNote.dur && !hit) return setLen(beat + 0.5 - selectedNote.start);
      let added;
      change(() => { S.setPitchAt(song, beat, midi, 0.5); added = S.noteStartingAt(song, beat); }, null);
      selectedNote = added; engine.playNote(midi, 0.3); announce(`Added a short ${noteName(midi)} at ${beatLabel(beat)}. It is selected.`); renderStation();
      dock.emit('select', {});
    } });
    if (focusKey) g.focusCell(focusKey.midi, focusKey.beat);
  }
  if (id === 'tempo') {
    body.innerHTML = `<div class="tempo-box">
      <p class="tempo-read" id="tempo-read" aria-hidden="true">${song.bpm} BPM</p>
      <label class="field" for="tempo">Tempo in beats per minute</label>
      <input id="tempo" type="range" min="${TEMPO.min}" max="${TEMPO.max}" step="1" value="${song.bpm}" aria-valuetext="${song.bpm} beats per minute">
      <div class="scale-labels" aria-hidden="true"><span>Slow ${TEMPO.min}</span><span>Fast ${TEMPO.max}</span></div>
      <div class="toolbar" id="tempo-presets" style="margin-top:10px">
        <button class="btn ghost small-btn" data-bpm="70">Stroll: 70</button>
        <button class="btn ghost small-btn" data-bpm="100">Walk: 100</button>
        <button class="btn ghost small-btn" data-bpm="140">Run: 140</button>
        <button class="btn ghost small-btn" id="tap">Tap the beat</button>
      </div>
      <p id="tempo-info" class="small">${tempoInfo(song)}</p></div>`;
    $('tempo').addEventListener('input', e => setBpm(+e.target.value, false));
    $('tempo').addEventListener('change', e => setBpm(+e.target.value, true));
    body.querySelectorAll('[data-bpm]').forEach(b => b.addEventListener('click', () => setBpm(+b.dataset.bpm, true)));
    let taps = [];
    $('tap').addEventListener('click', () => {
      const now = performance.now(); taps = taps.filter(t => now - t < 3000); taps.push(now);
      if (taps.length >= 3) { const gaps = taps.slice(1).map((t, i) => t - taps[i]); setBpm(Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)), true); }
      else announce(`Keep tapping: ${taps.length} of 3.`);
    });
  }
  if (id === 'platform') {
    body.innerHTML = `<label class="field" for="title">Song name (optional)</label>
      <input id="title" class="text-input" maxlength="30" value="${esc(song.title)}" placeholder="Untitled" style="max-width:520px">
      <p class="small">${song.bars} bars, ${song.melody.length} notes, ${song.bpm} BPM. The ride lasts ${Math.round(S.durationSeconds(song))} seconds.${song.remixOf ? ` Remix of a coaster by ${esc(song.remixOf)}.` : ''}</p>
      <div class="row"><button class="btn primary" id="ride-me">Ride my coaster</button><button class="btn ghost" id="share-me">Get share link</button><button class="btn ghost" id="keep-me">Save to My coasters</button></div>
      <div id="share-box"></div>`;
    $('title').addEventListener('input', e => { song.title = store.cleanText(e.target.value, 30); save(); updateGoals(); });
    $('ride-me').addEventListener('click', () => { dock.emit('ride'); startRide(P.song, { share: false }); });
    $('share-me').addEventListener('click', () => makeShare());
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
  engine.retime(); P.song.bpm = v; triedTempos.add(v); startOnEdit();
  $('tempo').value = v; $('tempo').setAttribute('aria-valuetext', `${v} beats per minute`);
  $('tempo-read').textContent = `${v} BPM`; $('tempo-info').textContent = tempoInfo(P.song);
  if (commit) { save(); announce(`${v} beats per minute.`); $('scene-desc').textContent = describeSong(P.song); dock.emit('bpm', { bpm: v }); }
  updateGoals();
}
function setLen(beats) {
  const n = selectedNote; if (!n) return;
  change(() => S.setLength(P.song, n, beats), null);
  engine.playNote(n.midi, n.dur * 60 / P.song.bpm); engine.seek(Math.max(0, n.start - 1));
  announce(`${noteName(n.midi)} now lasts ${lengthWords(n.dur)}.`);
  dock.emit('length', { dur: n.dur });
}
function removeSelected() {
  const n = selectedNote; if (!n) return;
  change(() => S.removeNote(P.song, n), `Removed ${noteName(n.midi)}. That stretch is now a rest.`);
  selectedNote = null; renderStation(); dock.emit('remove');
}
document.addEventListener('keydown', e => {
  if (screen !== 'station' || station !== 'length' || $('dlg').open || isField(e.target)) return;
  const num = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[e.code];
  if (num !== undefined && selectedNote) { e.preventDefault(); setLen(LENGTHS[num].beats); }
  if ((e.code === 'Delete' || e.code === 'Backspace') && selectedNote) { e.preventDefault(); removeSelected(); }
});

function change(fn, msg) {
  undoStack.push(JSON.stringify(P.song.melody.map(n => ({ ...n }))) + '|' + P.song.bars); future = [];
  fn(); afterChange(msg);
}
let waitForEdit = false;
function startOnEdit() { if (!waitForEdit) return; waitForEdit = false; if (!engine.playing) { engine.play(); syncPlayBtn(); } }
function afterChange(msg) {
  save(); refreshWorldSong(); engine.setSong(P.song); startOnEdit();
  if (selectedNote && !P.song.melody.includes(selectedNote)) selectedNote = null;
  if (msg) announce(msg);
  renderStation();
}
function restore(state) { const [mel, bars] = state.split('|'); P.song.melody = JSON.parse(mel); P.song.bars = +bars; selectedNote = null; }
$('st-undo').addEventListener('click', () => { if (!undoStack.length) return; future.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); restore(undoStack.pop()); afterChange('Undone.'); });
$('st-redo').addEventListener('click', () => { if (!future.length) return; undoStack.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); restore(future.pop()); afterChange('Redone.'); });
$('st-reset').addEventListener('click', () => dialog('Reset this station?', '<p>Your song goes back to how it was when you came into this station.</p>', [
  { label: 'Cancel' },
  { label: 'Reset', primary: true, run: () => { undoStack.push(JSON.stringify(P.song.melody) + '|' + P.song.bars); engine.retime(); P.song = S.cloneSong(entrySnapshot); selectedNote = null; afterChange('Station reset.'); } },
]));
function updateUndo() { $('st-undo').disabled = !undoStack.length; $('st-redo').disabled = !future.length; }
function updateGoals() {
  if (!station) return;
  $('station-goals').innerHTML = GOALS[station](P.song).map(([t, ok]) => `<li class="${ok ? 'met' : ''}">${esc(t)}<span class="visually-hidden">${ok ? ', done' : ', not yet'}</span></li>`).join('');
}
function leaveStation() { const st = stationById(station); world.walkX = st.x; goHub(); }
$('st-leave').addEventListener('click', leaveStation);
$('st-finish').addEventListener('click', () => {
  const st = stationById(station);
  P.stations[station] = { ...(P.stations[station] || {}), done: true }; save();
  if (st.ach) award(st.ach);
  const next = STATIONS[st.num];
  world.walkX = st.x; goHub();
  if (next) { walkTo(next.x); hubTalk.start([{ say: `Great work on ${st.name}! ${next.name} is open now. Follow me.` }]); }
});

// coaster preview controls
$('cc-play').addEventListener('click', () => { waitForEdit = false; if (engine.playing) engine.pause(); else engine.play(); syncPlayBtn(); });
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
function shareUrl() { return `${location.origin}${location.pathname}#/ride?c=${S.encodeSong(P.song, { n: riderName() })}`; }
function makeShare(target = $('share-box')) {
  const url = shareUrl();
  target.innerHTML = `<label class="field" for="share-url">Share link</label><input id="share-url" class="text-input" readonly value="${esc(url)}" style="max-width:640px"><div class="row"><button class="btn primary small-btn" id="copy-share">Copy link</button></div><p class="small">Anyone with this link can ride your coaster. It shows your name or rider code (${esc(riderName())}).</p>`;
  $('copy-share').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { $('share-url').select(); toast('Press Ctrl+C or Cmd+C to copy.'); }
  });
  $('share-url').focus(); $('share-url').select();
  award('first-share'); updateGoals(); dock.emit('share');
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

// A picture of the song: the track profile drawn from the notes, plus four readings.
function songPicture(song) {
  const W = 600, H = 190, padL = 44, padR = 14, padT = 16, padB = 30;
  const len = S.totalBeats(song), lo = SCALE[0], hi = SCALE.at(-1);
  const X = b => padL + (b / len) * (W - padL - padR);
  const Y = m => padT + (1 - (m - lo) / (hi - lo)) * (H - padT - padB);
  const yOfHeight = h => { const m = (h - 3) / 0.42 + 60; return Y(m); };
  let path = '';
  for (let b = 0; b <= len; b += 0.125) path += `${b ? 'L' : 'M'}${X(b).toFixed(1)} ${yOfHeight(heightAt(song, Math.min(b, len - 0.001))).toFixed(1)}`;
  const bars = Array.from({ length: song.bars + 1 }, (_, i) => `<line x1="${X(i * 4)}" x2="${X(i * 4)}" y1="${padT}" y2="${H - padB}" stroke="#ECEBF2" stroke-width="1.5"/>`).join('');
  const notes = song.melody.map(n => `<line x1="${X(n.start) + 1.5}" x2="${X(n.start + n.dur) - 1.5}" y1="${Y(n.midi)}" y2="${Y(n.midi)}" stroke="${pitchStyle(n.midi).color}" stroke-width="7" stroke-linecap="round"/>`).join('');
  const yLabels = [60, 72, 84].map(m => `<text x="${padL - 8}" y="${Y(m) + 4}" text-anchor="end" font-size="12" font-weight="700" fill="#4A4470">${noteName(m)}</text>`).join('');
  const xLabels = Array.from({ length: song.bars }, (_, i) => (song.bars <= 8 || i % 2 === 0) ? `<text x="${X(i * 4) + 4}" y="${H - 10}" font-size="11" font-weight="700" fill="#4A4470">Bar ${i + 1}</text>` : '').join('');
  const stats = [
    ['Notes', song.melody.length, '<circle cx="9" cy="19" r="5" fill="#1F63F2"/><path d="M14 19V5l9 3" stroke="#1B1540" stroke-width="2.5" fill="none"/>'],
    ['Seconds', Math.round(S.durationSeconds(song)), '<circle cx="14" cy="15" r="10" fill="none" stroke="#1B1540" stroke-width="2.5"/><path d="M14 9v6l4 3" stroke="#1F63F2" stroke-width="2.5" fill="none"/>'],
    ['Tempo (BPM)', song.bpm, '<path d="M9 25L13 4h2l4 21z" fill="none" stroke="#1B1540" stroke-width="2.5"/><path d="M14 18l7-10" stroke="#1F63F2" stroke-width="2.5"/>'],
    ['Long notes', song.melody.filter(n => n.dur >= 2).length, '<rect x="3" y="11" width="22" height="7" rx="3" fill="#1F63F2"/><rect x="3" y="21" width="7" height="5" rx="2" fill="#1B1540"/>'],
  ];
  return `<svg class="summary-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your song as a track: ${esc(describeSong(song))}">
    ${bars}${yLabels}${xLabels}
    <path d="${path}" fill="none" stroke="#1B1540" stroke-width="2.5" stroke-dasharray="1 0" opacity=".35"/>
    ${notes}</svg>
    <div class="stat-row">${stats.map(([l, v, icon]) => `<div class="stat"><svg viewBox="0 0 28 28" aria-hidden="true">${icon}</svg><b>${v}</b><span>${l}</span></div>`).join('')}</div>`;
}
function endRide() {
  $('ride-pause').textContent = 'Pause'; $('ride-pause').disabled = true;
  if (rideCtx.share) return buildYourOwn();
  P.stations.platform = { ...(P.stations.platform || {}), rode: true }; save(); award('first-ride');
  dialog('That was your song!', songPicture(P.song) + '<p class="small">Each colored bar is a note: its height is the pitch, its length is how long it lasts. The grey line is the track you just rode.</p>', [
    { label: 'Ride again', run: () => { $('ride-pause').disabled = false; engine.play(0); } },
    { label: 'Back to the platform', run: () => openStation('platform') },
    { label: 'Share coaster', primary: true, keepOpen: true, run: (btn) => { let box = $('dlg-share'); if (!box) { box = document.createElement('div'); box.id = 'dlg-share'; $('dlg-body').append(box); } makeShare(box); btn.disabled = true; btn.textContent = 'Link ready'; } },
  ]);
}
function buildYourOwn() {
  const { song, author } = rideCtx;
  dialog('Build your own coaster', songPicture(song) + `<p>Every hill, flat stretch and flower on that ride came from the music in “${esc(song.title || 'Untitled')}”. In Tuneland you build a song one station at a time, and it becomes your own coaster.</p>`, [
    { label: 'Ride again', run: () => { $('ride-pause').disabled = false; engine.stop(); engine.play(0); } },
    { label: 'Remix this coaster', run: () => { pendingRemix = { song, author }; leaveShare(); } },
    { label: 'Start my own', primary: true, run: () => { pendingRemix = null; leaveShare(); } },
  ]);
}
function leaveShare() {
  window.history.replaceState(null, '', location.pathname);
  engine.stop();
  if (P.created && pendingRemix) { P.song = S.cloneSong(pendingRemix.song); P.song.remixOf = pendingRemix.author?.n || 'a friend'; P.stations = {}; pendingRemix = null; save(); return goHub(); }
  if (P.created) return goHub();
  startSetup();
}

// ---------- badges: their own place ----------
const BADGE_ICON = {
  'first-ticket': '<rect x="10" y="18" width="44" height="28" rx="5" fill="#FFD23A" stroke="#1B1540" stroke-width="3"/><path d="M20 28h24M20 36h16" stroke="#1B1540" stroke-width="3"/>',
  'station-pitch': '<rect x="8" y="38" width="14" height="16" fill="#E4505D" stroke="#1B1540" stroke-width="3"/><rect x="25" y="26" width="14" height="28" fill="#E4505D" stroke="#1B1540" stroke-width="3"/><rect x="42" y="12" width="14" height="42" fill="#E4505D" stroke="#1B1540" stroke-width="3"/>',
  'station-length': '<rect x="6" y="18" width="52" height="12" rx="4" fill="#F08A2C" stroke="#1B1540" stroke-width="3"/><rect x="6" y="36" width="18" height="12" rx="4" fill="#F08A2C" stroke="#1B1540" stroke-width="3"/>',
  'station-tempo': '<path d="M20 54L28 10h8l8 44z" fill="#4B78DB" stroke="#1B1540" stroke-width="3"/><path d="M32 42l12-20" stroke="#1B1540" stroke-width="3"/>',
  'all-five': ['#E4505D', '#F08A2C', '#E8B923', '#2FA37A', '#4B78DB'].map((c, i) => `<rect x="${6 + i * 11}" y="${18 + (i % 2) * 10}" width="9" height="22" fill="${c}" stroke="#1B1540" stroke-width="2"/>`).join(''),
  'first-ride': '<path d="M4 46c10 0 10-26 22-26s12 26 34 26" fill="none" stroke="#1B1540" stroke-width="4"/><rect x="20" y="10" width="16" height="10" rx="2" fill="#1F63F2" stroke="#1B1540" stroke-width="3"/>',
  'first-share': '<circle cx="16" cy="32" r="7" fill="#2FA37A" stroke="#1B1540" stroke-width="3"/><circle cx="48" cy="16" r="7" fill="#2FA37A" stroke="#1B1540" stroke-width="3"/><circle cx="48" cy="48" r="7" fill="#2FA37A" stroke="#1B1540" stroke-width="3"/><path d="M22 29l20-10M22 35l20 10" stroke="#1B1540" stroke-width="3"/>',
};
function openBadges() {
  const got = P.achievements.length, all = store.ACHIEVEMENTS.length;
  dialog(`Badges: ${got} of ${all}`, `<div class="badge-progress" role="img" aria-label="${got} of ${all} badges earned"><i style="width:${got / all * 100}%"></i></div>
    <ul class="badge-grid">${store.ACHIEVEMENTS.map(a => { const has = P.achievements.includes(a.id); return `<li class="badge ${has ? 'got' : 'locked'}">
      <svg viewBox="0 0 64 64" aria-hidden="true">${BADGE_ICON[a.id] || ''}</svg>
      <b>${esc(a.name)}</b><span class="visually-hidden">${has ? 'Earned.' : 'Not earned yet.'}</span>
      <span class="how">${esc(a.how)}</span>${a.reward !== 'Badge' ? `<span class="reward">${has ? 'Unlocked' : 'Unlocks'}: ${esc(a.reward)}</span>` : ''}</li>`; }).join('')}</ul>`,
  [{ label: 'Close', primary: true }]);
}
$('btn-badges').addEventListener('click', openBadges);

// ---------- menu ----------
$('btn-menu').addEventListener('click', openMenu);
function openMenu() {
  const mine = P.coasters.length ? `<ul class="list">${P.coasters.map((c, i) => `<li><b>${esc(c.title || 'Untitled')}</b><br><span class="small">${c.bars} bars, ${c.melody.length} notes, ${c.bpm} BPM</span><div class="row"><button class="btn ghost small-btn" data-load="${i}">Load</button><button class="btn ghost small-btn" data-del="${i}">Delete</button></div></li>`).join('')}</ul>` : '<p class="small">No saved coasters yet. Use Save to My coasters at the Platform.</p>';
  const d = dialog('Menu', `
    <h3>Settings</h3>
    <label class="switch"><input type="checkbox" id="set-rm" ${P.settings.reducedMotion ? 'checked' : ''}> Reduce motion (rides use the side view)</label>
    <label class="switch"><input type="checkbox" id="set-mute" ${P.settings.muted ? 'checked' : ''}> Mute sound</label>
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
  $('start-over').addEventListener('click', () => dialog('Start over?', '<p>This clears your rider, song and badges in this browser. Copy your save code first if you want to keep them.</p>', [
    { label: 'Cancel' }, { label: 'Start over', primary: true, run: () => { P = store.freshProfile(); save(); startSetup(); } }]));
  d.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', () => { P.song = S.clampSong(P.coasters[+b.dataset.load]); save(); d.close(); toast('Coaster loaded.'); goHub(); }));
  d.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { P.coasters.splice(+b.dataset.del, 1); save(); d.close(); openMenu(); }));
}
$('btn-sound').addEventListener('click', () => { P.settings.muted = !P.settings.muted; engine.setMuted(P.settings.muted); syncSoundBtn(); save(); });
function syncSoundBtn() { const b = $('btn-sound'); b.setAttribute('aria-pressed', String(P.settings.muted)); b.querySelector('.visually-hidden').textContent = P.settings.muted ? 'Sound is off. Turn sound on' : 'Mute sound'; }
$('brand').addEventListener('click', e => { e.preventDefault(); if (screen === 'station') leaveStation(); });

document.addEventListener('visibilitychange', () => { if (document.hidden && engine.playing) { engine.pause(); syncPlayBtn(); if (screen === 'ride') $('ride-pause').textContent = 'Resume'; } });
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/ride?c=')) route(); });

// ---------- loop ----------
world.reducedMotion = P.settings.reducedMotion;
engine.setMuted(P.settings.muted); syncSoundBtn();
world.setLook(P.look); refreshWorldSong();
if (location.hash.startsWith('#/ride?c=')) $('btn-enter').textContent = 'Open the coaster';
let last = performance.now(), uiTick = 0;
function placeBubble() {
  const b = $('bubble'); if (b.hidden) return;
  const g = world.guideScreen();
  const w = b.offsetWidth, half = w / 2, margin = 12;
  const x = Math.max(half + margin, Math.min(innerWidth - half - margin, g.x));
  const y = Math.max(b.offsetHeight + 70, g.y - 18);
  // Only move when the guide really moved, so buttons in the bubble hold still under the pointer.
  const px = Math.round(x), py = Math.round(y), lx = +b.dataset.x || 0, ly = +b.dataset.y || 0;
  if (Math.abs(px - lx) < 3 && Math.abs(py - ly) < 3) return;
  b.dataset.x = px; b.dataset.y = py;
  b.style.left = px + 'px'; b.style.top = py + 'px';
  b.style.setProperty('--tail', `${Math.round(Math.max(24, Math.min(w - 24, g.x - (x - half))))}px`);
}
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (screen === 'hub') {
    const dir = (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) - (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
    if (dir) world.walkTarget = Math.max(-6, Math.min(62, world.walkX + dir * 2));
    hubTick(false);
  }
  const beat = (screen === 'station' || screen === 'ride') ? engine.beat() : 0;
  world.update(dt, beat);
  placeBubble();
  if ((uiTick += dt) > 0.1) {
    uiTick = 0;
    if (screen === 'station') {
      scrub.max = String(S.totalBeats(P.song));
      if (!scrubbing) scrub.value = String(Math.round(beat * 2) / 2);
      $('cc-time').textContent = `Bar ${Math.floor(beat / BEATS_PER_BAR) + 1}, beat ${Math.floor(beat % BEATS_PER_BAR) + 1}`;
      scrub.setAttribute('aria-valuetext', beatLabel(Math.round(beat * 2) / 2)); syncPlayBtn();
    }
    if (screen === 'ride' && rideCtx) $('ride-time').textContent = `${fmt(beat * 60 / rideCtx.song.bpm)} / ${fmt(S.durationSeconds(rideCtx.song))}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__tuneland = { world, engine, get profile() { return P; } }; // for automated tests
