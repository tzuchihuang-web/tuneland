// Tuneland app: screens, the talking guide, stations, ride and sharing.
import { World, MAX_PLOTS } from './world.js';
import { startGame, GAME_INFO } from './minigames.js';
import { engine } from './audio.js';
import { renderGrid, beatLabel, lengthWords } from './grid.js';
import { AVATAR_OPTIONS, GUIDE_OPTIONS, defaultLook, defaultGuide } from './avatar.js';
import { ENVIRONMENTS, TEMPO, LENGTHS, noteName, pitchStyle, BEATS_PER_BAR, SCALE, SCALE_FULL, DYNAMICS, CHORDS, CHORD_IDS, PROGRESSIONS, INSTRUMENTS, MELODY_INSTRUMENTS, VOICES, VOICE_IDS } from './config.js';
import { Conversation } from './dialogue.js';
import { heightAt } from './track.js';
import * as S from './song.js';
import * as store from './store.js';
import * as cloud from './cloud.js';

const $ = id => document.getElementById(id);
const world = new World($('world'));
let P = store.load();
// Cloud (Supabase): if this player's cloud copy is newer than this browser's, use it; otherwise send ours up.
// The game never waits on it for long and works the same without it.
const cloudReady = (async () => {
  try {
    const remote = await cloud.pullProfile();
    if (remote?.data && remote.updatedAt > (P.updatedAt || 0) + 1000 && screen === 'start') { P = store.fromData(remote.data); store.save(P); }
    else cloud.queueProfile(P);
    return true;
  } catch { return false; }
})();
let screen = 'start', station = null, undoStack = [], future = [], entrySnapshot = null;
let rideCtx = null, pendingRemix = null, focusKey = null, selectedNote = null, scrubbing = false;
let triedTempos = new Set(), triedInstruments = new Set();
let focusSel = null, chordBar = 0;

const STATIONS = [
  // Notes covers both pitch (high and low) and note length (long and short).
  { id: 'pitch', num: 1, name: 'Notes', color: '#E4505D', ach: 'station-pitch' },
  { id: 'tempo', num: 2, name: 'Fast & Slow', color: '#4B78DB', ach: 'station-tempo' },
  { id: 'dynamics', num: 3, name: 'Loud & Soft', color: '#B05CC8', ach: 'station-dynamics' },
  { id: 'beat', num: 4, name: 'Beat', color: '#1B91F8', ach: 'station-beat' },
  { id: 'chords', num: 5, name: 'Chords', color: '#2FA37A', ach: 'station-chords' },
  { id: 'voices', num: 6, name: 'Voices', color: '#B0703C', ach: 'station-voices' },
  { id: 'timbre', num: 7, name: 'Timbre', color: '#D9488F', ach: 'station-timbre' },
  { id: 'platform', num: 8, name: 'Platform', color: '#1B1540' },
];
// Where each station sits along the winding path (distance walked, in world units).
const spot = st => world.spotS[st.num - 1];
// Progress belongs to each coaster (song.progress). Notes, Fast & Slow and Loud & Soft come in order, then the
// platform opens for a test ride; after that ride every other station is open, in any order. Once you have ridden
// a coaster of your own, every station of a new one is open from the start.
const isDone = (id, song = P.song) => !!song?.progress?.[id];
const veteran = () => !!P.stations.platform?.rode;
function isOpen(st, song = P.song) {
  if (veteran() || st.num === 1) return true;
  if (st.num <= 3) return isDone(STATIONS[st.num - 2].id, song);
  if (st.id === 'platform') return isDone('dynamics', song);
  return !!song?.rode;
}
const markDone = (id, song = P.song) => { song.progress = { ...(song.progress || {}), [id]: true }; };
function lockedLine(st) { return st.id === 'platform' ? 'The platform opens after Loud & Soft, for a test ride.' : st.num <= 3 ? `${st.name} opens after you finish ${STATIONS[st.num - 2].name}.` : `${st.name} opens after your first test ride.`; }
const stationById = id => STATIONS.find(s => s.id === id);
const has = id => P.achievements.includes(id);
// After the first ride the melody grid offers all seven note names.
const gridScale = () => (has('first-ride') ? SCALE_FULL : SCALE);

// ---------- helpers ----------
function show(name, modeClass = name) {
  screen = name;
  for (const s of ['start', 'setup', 'hub', 'station', 'ride']) $('screen-' + s).hidden = s !== name;
  document.body.className = 'mode-' + modeClass + (P.settings.reducedMotion ? ' reduced-motion' : '');
  $('hud').hidden = !['hub', 'station'].includes(name);
  $('bubble').hidden = name !== 'hub';
  world.guideDock = name === 'station';
  world.resize(); syncBadgeCount(); syncMusic();
}
// Park music plays in the park and while you set up your rider; it stops whenever your own song can play.
const parkLevel = k => { const v = P.settings[k]; return typeof v === 'number' ? v : k === 'musicVol' && P.settings.music === false ? 0 : k === 'musicVol' ? 70 : 100; };
let gameOn = false; // a ride's mini game has its own music, so the park music waits
function syncMusic() { engine.setParkLevels(parkLevel('musicVol') / 100, parkLevel('crowdVol') / 100); engine.setMusic(!gameOn && ['hub', 'setup'].includes(screen)); }
function playRide(id) {
  gameOn = true; syncMusic(); $('bubble').hidden = true;
  const view = { ...world.hubView, pan: world.hubView.pan.clone() }; world.frameRide(id);
  startGame(id, { engine, world, dialog, announce, $, onEnd: () => {
    gameOn = false; syncMusic(); lastNear = undefined; Object.assign(world.hubView, view); syncViewBtns();
    if (screen === 'hub') $('bubble').hidden = false;
  } });
}
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3400); }
function announce(msg) { const a = $('announce'); a.textContent = ''; setTimeout(() => { a.textContent = msg; }, 30); }
function award(id) {
  const a = store.unlock(P, id); if (!a) return;
  toast(`Badge earned: ${a.name}${a.reward !== 'Badge' ? '. Unlocked: ' + a.reward : ''}`); syncBadgeCount();
}
function syncBadgeCount() { $('badge-count').textContent = `Badges ${P.achievements.length}/${store.ACHIEVEMENTS.length}`; }
function save() { syncSlot(); P.updatedAt = Date.now(); store.save(P); cloud.queueProfile(P); }
// A coaster taken from My coasters stays linked to its saved copy, so every change is kept there too.
function syncSlot() {
  const id = P?.song?.saved; if (!id || !P.coasters) return;
  const i = P.coasters.findIndex(c => c.saved === id); if (i >= 0) P.coasters[i] = S.cloneSong(P.song);
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const riderName = () => store.displayName(P);

function describeSong(song) {
  if (!song.melody.length) return 'Your coaster is a flat track with no notes yet.';
  const hi = Math.max(...song.melody.map(n => n.midi)), lo = Math.min(...song.melody.map(n => n.midi));
  const longs = song.melody.filter(n => n.dur >= 2).length;
  return `Your coaster has ${song.melody.length} notes. It climbs as high as ${noteName(hi)} and dips to ${noteName(lo)}, with ${longs} long flat stretches. At ${song.bpm} beats per minute the ride lasts ${Math.round(S.durationSeconds(song))} seconds.`;
}
// Tunnels belong to Loud & Soft: they stay hidden until you have been to that station (shared rides always show them).
function refreshWorldSong(song = P.song, share = false) { world.showTunnels = share || !!P.seenDynamics || station === 'dynamics'; world.setSong(song); refreshPark(); $('scene-desc').textContent = describeSong(song); }
// The park: every coaster has its own plot, with its own path of stations, in the place it was built for.
// Plots are kept on each coaster, so a coaster's area never moves when others are added or removed.
function ensurePlots() {
  const used = new Set(), take = () => { let k = 0; while (used.has(k)) k++; used.add(k); return k; };
  const linked = P.song.saved ? P.coasters.find(c => c.saved === P.song.saved) : null;
  const oldestFirst = [...P.coasters].reverse(), ok = v => Number.isInteger(v) && v >= 0 && v < MAX_PLOTS && !used.has(v);
  for (const c of oldestFirst) { if (ok(c.plot)) used.add(c.plot); else c.plot = undefined; }
  if (!linked) { if (ok(P.song.plot)) used.add(P.song.plot); else P.song.plot = take(); }
  for (const c of oldestFirst) if (c.plot === undefined) c.plot = take();
  if (linked) P.song.plot = linked.plot;
}
const boothSpec = song => STATIONS.map(st => ({ ...st, short: st.name, open: isOpen(st, song), done: isDone(st.id, song) }));
let others = []; // the other plots: { idx in My coasters, plot, title, song }
function refreshPark() {
  ensurePlots();
  others = P.coasters.map((c, idx) => ({ idx, c })).filter(({ c }) => !(P.song.saved && c.saved === P.song.saved))
    .map(({ idx, c }) => ({ idx, plot: c.plot, key: (c.saved || idx) + ':' + S.encodeSong(c) + ':' + c.env + ':' + Object.keys(c.progress || {}).join() + (c.rode ? 'r' : ''), title: c.title || 'Untitled', song: S.clampSong(S.cloneSong(c)), booths: boothSpec(c) }));
  world.setPark(others, P.song.plot ?? 0);
}
// Start building another plot's coaster. The coaster you were building keeps its plot: if it is not in
// My coasters yet, it is saved there first (it is never lost).
function activateZone(zi, then) {
  const z = others[zi], target = z && P.coasters[z.idx]; if (!target) return;
  const cur = P.song, unsaved = cur.melody.length > 0 && !isSaved(cur), full = P.coasters.length >= 10;
  const dropped = unsaved && full ? [...P.coasters].reverse().find(c => c !== target) : null;
  const go = () => {
    if (unsaved) {
      const copy = S.cloneSong(cur); copy.saved = new Date().toISOString();
      P.coasters.unshift(copy); if (dropped) P.coasters.splice(P.coasters.indexOf(dropped), 1);
      P.savedCount = (P.savedCount || 0) + 1; if (P.savedCount >= 2) award('second-song'); if (P.savedCount >= 3) award('night-owl');
    }
    P.song = S.clampSong(S.cloneSong(target)); P.song.saved = target.saved; P.env = P.song.env;
    undoStack = []; future = []; selectedNote = null; world.clearExit(); world.seated = false; world.walkTarget = null;
    save(); refreshWorldSong(); goHub();
    toast(`Now building “${target.title || 'Untitled'}”. Changes are kept in My coasters.`);
    then && then();
  };
  if (!dropped) return go();
  dialog(`Build “${target.title || 'Untitled'}”?`, `<p>“${esc(cur.title || 'Untitled')}” is not in My coasters yet, so it will be saved there first. My coasters is full, so the oldest one, “${esc(dropped.title || 'Untitled')}”, will be removed, and its area with it.</p>`,
    [{ label: 'Cancel' }, { label: 'Go ahead', primary: true, run: go }]);
}
function otherTalk(n) {
  const z = others[n.zone], st = STATIONS[n.i]; if (!z || !st) return;
  const enter = () => activateZone(n.zone, () => enterStop(st));
  hubTalk.start([{ say: `${st.id === 'platform' ? 'The platform' : st.name} of “${z.title}”. ${st.id === 'platform' ? 'Climb aboard to ride it.' : 'Go in to change this coaster.'}`, shape: st.id === 'platform' ? 'ticket' : 'cube',
    actions: [{ label: st.id === 'platform' ? `Board “${z.title}”` : `Enter ${st.name}`, primary: true, run: enter }] }]);
  announce(`You are at ${st.name} of “${z.title}”. Press E or Enter to go in.`);
}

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
  await Promise.race([cloudReady, new Promise(r => setTimeout(r, 2500))]);
  engine.setMuted(P.settings.muted); syncSoundBtn();
  stopAttract(); route(); syncMusic();
  checkCrowd();
}
$('btn-enter').addEventListener('click', () => enter(false));
$('btn-enter-muted').addEventListener('click', () => enter(true));

// Crowd Pleaser: other riders have taken your shared coasters for 10 rides in all.
async function checkCrowd() {
  if (P.achievements.includes('crowd-pleaser')) return;
  try { const rows = await cloud.myRides(); if (rows.reduce((a, r) => a + r.rides, 0) >= 10) award('crowd-pleaser'); } catch { /* offline */ }
}
function route() {
  const h = location.hash;
  const m = h.match(/^#\/c\/([a-z0-9]+)$/);
  if (m) {
    cloud.fetchCoaster(m[1]).then(row => {
      const song = S.clampSong(row.song); song.title = song.title || row.title;
      startRide(song, { share: true, author: { n: row.author || 'a Tuneland rider' }, cloudId: row.id });
    }).catch(err => { toast(err.message || 'That coaster could not load.'); window.history.replaceState(null, '', '#/'); route(); });
    return;
  }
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
const envLocked = e => !e.available || (e.unlock && !has(e.unlock));
const envNote = (id, e) => envLocked(e) ? 'Locked. Save three coasters to My coasters to open it (Night Owl badge).' : id === 'meadow' ? 'Trees sway with the beat beside the track.' : id === 'water' ? 'Boats rock with the beat beside the track.' : 'Stars twinkle with the beat, and the Milky Way and shooting stars come out when it gets loud.';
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
      <div class="row"><button type="button" id="look-random" class="btn ghost small-btn"><svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18"><rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/><circle cx="16" cy="16" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg> Random look</button></div>
      ${radios('skin', 'Skin', AVATAR_OPTIONS.skin, P.look.skin, sw)}
      ${radios('hair', 'Hair', AVATAR_OPTIONS.hair, P.look.hair)}
      ${radios('hairColor', 'Hair colour', AVATAR_OPTIONS.hairColor, P.look.hairColor, sw)}
      ${radios('top', 'Outfit', AVATAR_OPTIONS.top, P.look.top)}
      ${radios('shirt', 'Outfit colour', AVATAR_OPTIONS.shirt, P.look.shirt, sw)}
      ${radios('pants', 'Trousers', AVATAR_OPTIONS.pants, P.look.pants, sw)}
      ${radios('hat', 'Hat', AVATAR_OPTIONS.hat, P.look.hat)}
      ${radios('extra', 'Extra', AVATAR_OPTIONS.extra, P.look.extra)}
      <p class="small">You can change clothes, and dress up your guide, any time from the Wardrobe button at the top.</p>`;
    body.querySelectorAll('input[type=radio]').forEach(r => r.addEventListener('change', () => { P.look[r.name] = r.value; world.setLook(P.look); save(); }));
    $('nm').addEventListener('input', e => { P.name = store.cleanText(e.target.value, 24); save(); });
    // Random look: one open choice from every group (never the plain starting colours).
    $('look-random').addEventListener('click', () => {
      for (const [k, list] of Object.entries(AVATAR_OPTIONS)) {
        const open = list.filter(o => !(o.unlock && !P.achievements.includes(o.unlock)) && !/^(skin|s|p)0$/.test(o.id));
        if (!open.length || !body.querySelector(`input[name="${k}"]`)) continue;
        P.look[k] = open[Math.floor(Math.random() * open.length)].id;
        const r = body.querySelector(`input[name="${k}"][value="${P.look[k]}"]`); if (r) r.checked = true;
      }
      world.setLook(P.look); save(); announce('Your rider has a new random look.');
    });
  } else if (setupStep === 2) {
    $('setup-title').textContent = 'Choose where your coaster runs';
    body.innerHTML = `<div class="big-choice" role="radiogroup" aria-label="Environment">${Object.entries(ENVIRONMENTS).map(([id, e]) => `
      <label class="choice"><input type="radio" name="env" value="${id}" ${P.env === id ? 'checked' : ''} ${envLocked(e) ? 'disabled' : ''}>
      <span>${esc(e.label)}<small>${envNote(id, e)}</small></span></label>`).join('')}</div>`;
    body.querySelectorAll('input[name=env]').forEach(r => r.addEventListener('change', () => { P.env = r.value; P.song.env = r.value; save(); refreshWorldSong(); }));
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
  if (choice === 'remix') { P.song.remixOf = pendingRemix.author?.n || 'a friend'; award('remixer'); }
  P.song.env = ENVIRONMENTS[P.env] && !envLocked(ENVIRONMENTS[P.env]) ? P.env : 'meadow';
  pendingRemix = null; P.created = true; P.stations = {}; P.welcomed = false; save();
  award('first-ticket'); goHub();
});

// ---------- hub: the guide talks from above its own head ----------
const hubTalk = new Conversation({ text: $('bubble-text'), actions: $('bubble-actions'), onShape: s => world.setGuideShape(s), onStep: s => { world.overview = !!s.overview; if (screen === 'hub' && !gameOn) $('bubble').hidden = false; } });
let lastNear = undefined;

function goHub() {
  engine.stop(); station = null; world.carAt = 0;
  world.setLook(P.look); refreshWorldSong();
  world.setBooths(boothSpec(P.song));
  world.mode = 'hub'; show('hub'); renderNav();
  lastNear = undefined; hubTick(true);
  setTimeout(() => hubTalk.focusFirst(), 50);
}
function nearestStation() { const n = world.stopNear(); return n && n.zone < 0 ? STATIONS[n.i] : null; }
// Where the guide suggests going: Notes, Fast & Slow, Loud & Soft, a test ride, then whatever is left.
const nextStation = () => (isDone('dynamics') && !P.song.rode ? STATIONS.at(-1) : null) || STATIONS.find(s => !isDone(s.id) && isOpen(s)) || STATIONS.at(-1);
function hubTick(force) {
  const near = world.walkTarget === null && !world.flight ? world.stopNear() : null;
  const st = near && near.zone < 0 ? STATIONS[near.i] : null, other = near && near.zone >= 0 ? near : null;
  const ride = !near && world.walkTarget === null && !world.flight ? world.rideNear() : null;
  const here = world.plotHere();
  const nearKey = st || (other ? other.zone + ':' + other.i : ride ? 'ride:' + ride.id : here ? 'plot:' + here.zone : 'plaza');
  if (nearKey === lastNear && !force) return; lastNear = nearKey;
  if (world.walkTarget !== null && !force) return;
  // Out on the plaza, away from the rides, the guide keeps quiet: nothing about any coaster.
  $('bubble').hidden = !!(P.welcomed && !st && !other && !ride && !here) || gameOn;
  if (P.welcomed && !st && !other && !ride && !here) return;
  if (P.welcomed && !st && !other && !ride && here.zone >= 0) {
    const z = others[here.zone];
    return z && hubTalk.start([{ say: `This is “${z.title}”. Walk up to any of its stations to work on it, or to its platform to ride it.` }]);
  }
  if (!P.welcomed) {
    P.welcomed = true; save();
    return hubTalk.start([
      { say: `Hi ${riderName()}! I'm ${P.guide?.name ? P.guide.name + ', ' : ''}your guide. I'm a cube, but I change shape to show you how music works.`, next: 'Hi!' },
      { say: 'See the coaster behind us? It is your song. Every station changes one part of the music, and the track changes with it.', next: 'Got it', overview: true },
      { say: `Let's start at ${nextStation().name}.`, actions: [{ label: `Walk to ${nextStation().name}`, primary: true, run: () => walkTo(spot(nextStation())) }] },
    ]);
  }
  if (other && P.welcomed) return otherTalk(other);
  if (ride && P.welcomed) {
    hubTalk.start([{ say: `${ride.id === 'teacups' ? 'These are' : 'This is'} the ${ride.name.toLowerCase()}. ${GAME_INFO[ride.id].pitch}`, shape: 'happy', actions: [{ label: `Play: ${GAME_INFO[ride.id].title.split(': ')[1]}`, primary: true, run: () => playRide(ride.id) }] }]);
    return announce(`You are at the ${ride.name.toLowerCase()}. Press E or Enter to play its game.`);
  }
  if (st && isOpen(st) && st.id === 'platform') {
    hubTalk.start([{ say: hubLine(st), shape: 'ticket', actions: [{ label: 'Board the coaster', primary: true, run: boardCoaster }] }]);
    announce('You are at the platform. Press E or Enter to board your coaster.');
  } else if (st && isOpen(st)) {
    hubTalk.start([{ say: hubLine(st), actions: [{ label: `Enter ${st.name}`, primary: true, run: () => openStation(st.id) }, ...(isDone(st.id) ? [{ label: 'Next stop', run: () => walkBy(1) }] : [])] }]);
    announce(`You are at ${st.name}. Press E or Enter to go in.`);
  } else if (st) {
    hubTalk.start([{ say: lockedLine(st), actions: [{ label: `Walk to ${nextStation().name}`, primary: true, run: () => walkTo(spot(nextStation())) }] }]);
  } else {
    const n = nextStation();
    hubTalk.start([{ say: `Next up: ${n.name}.`, actions: [{ label: `Walk to ${n.name}`, primary: true, run: () => walkTo(spot(n)) }] }]);
  }
}
function hubLine(st) {
  if (st.id === 'platform' && isDone(st.id)) return 'Your coaster is ready for another ride. Climb aboard whenever you like.';
  if (isDone(st.id)) return `${st.name} is done. You can go back in and change things any time.`;
  return {
    pitch: 'This is Notes. Here you choose how high each note is and how long it lasts, and the track follows.',
    tempo: 'Fast & Slow decides how quickly the beats go by. Watch the car and the swaying trees change speed.',
    dynamics: 'Loud & Soft sets how strongly each bar is played. The louder a bar, the busier the park beside it.',
    beat: 'Beat adds a steady clap under your melody. Watch the lamps by the track light up on every clap.',
    voices: 'Voices adds a bass, an accompaniment and a harmony line. Each one gets its own track.',
    timbre: 'Timbre is the sound of the instrument. Pick one for your melody and the track is rebuilt from new material.',
    chords: 'Chords stacks notes under your melody, bar by bar. Each chord paints its bar\'s first sleeper and tints the sky.',
    platform: 'Your coaster is waiting at the platform. Climb aboard and ride your whole song. You can name it and share it after.',
  }[st.id];
}
// You can walk as far as the furthest station that is open.
// With saved coasters, the walkway past the platform leads along their lanes.
const maxWalk = () => Math.max(...STATIONS.filter(st => isOpen(st)).map(spot)) + 0.5;
// Walk along your path to a stop. If you are off the path (out exploring the park), the guide flies you there.
function walkTo(s) {
  if (world.flight) return;
  s = Math.min(s, maxWalk());
  if (!world.onPath()) { const st = STATIONS.find(x => Math.abs(spot(x) - s) < 0.5) || STATIONS[0]; return flyTo(s, st); }
  world.walkS = world.nearestS(world.walkPos.x, world.walkPos.z); world.walkTarget = s; hubTalk.start([{ say: 'Off we go!' }]);
}
// The route map is a shortcut: hold on to the guide and it flies you straight to that stop.
function flyTo(s, st) {
  if (world.boarding || world.seated || world.flight) return;
  world.walkTarget = s; // keeps the hub quiet until you land
  hubTalk.start([{ say: `Hold on to me. Flying to ${st.name}!`, shape: 'happy' }]);
  announce(`Flying to ${st.name}.`);
  world.fly(s, () => { lastNear = undefined; hubTick(true); });
}
// The guide carries you to a station and says something there (the tutorial's two flights).
function guideFly(st, lines) {
  if (world.boarding || world.seated || world.flight) return;
  const s = spot(st); world.walkTarget = s;
  hubTalk.start([{ say: `Hold on to me. Flying to ${st.name}!`, shape: 'happy' }]);
  announce(`Flying to ${st.name}.`);
  world.fly(s, () => { lastNear = st; $('bubble').hidden = false; hubTalk.start(lines); setTimeout(() => hubTalk.focusFirst(), 50); });
}
function walkBy(dir) {
  const zone = world.zoneAtWalker();
  if (zone >= 0) {
    // In another coaster's area: hop between its stops with the guide.
    const near = world.stopNear(12), cur = near && near.zone === zone ? near.i : dir > 0 ? -1 : STATIONS.length;
    const i = Math.max(0, Math.min(STATIONS.length - 1, cur + dir)), z = others[zone];
    hubTalk.start([{ say: `Flying to ${STATIONS[i].name} of “${z.title}”!`, shape: 'happy' }]);
    return world.fly(0, () => { lastNear = undefined; hubTick(true); }, world.stopPoint(zone, i));
  }
  const ss = STATIONS.map(spot), cur = world.walkTarget ?? (world.onPath() ? world.nearestS(world.walkPos.x, world.walkPos.z) : world.walkS);
  const target = dir > 0 ? ss.find(s => s > cur + 0.5) : [...ss].reverse().find(s => s < cur - 0.5);
  if (target !== undefined) walkTo(target);
}
function enterStop(st) { if (st.id === 'platform') boardCoaster(); else openStation(st.id); }

// ---------- the platform: walk up, sit down, ride ----------
function boardCoaster() {
  if (world.boarding || world.seated) return;
  hubTalk.start([{ say: 'All aboard! Hold on tight.', shape: 'happy' }]);
  engine.setMusic(false, 3.6); // the park music fades away while you climb in and the car goes up the lift
  refreshWorldSong(); world.carAt = 0;
  world.board(() => {
    // The car climbs the lift hill, then the ride begins at the first note.
    const t0 = performance.now(), dur = P.settings.reducedMotion ? 1 : 1600;
    const climb = () => {
      const k = Math.min(1, (performance.now() - t0) / dur); world.carAt = k;
      if (k < 1) return requestAnimationFrame(climb);
      world.carAt = null; startRide(P.song, { share: false });
    };
    climb();
  });
}
function backToPark() {
  world.clearExit(); engine.stop(); world.seated = false; world.carAt = 0; world.walkS = spot(STATIONS.at(-1)); goHub();
}
$('walk-next').addEventListener('click', () => walkBy(1));
$('walk-prev').addEventListener('click', () => walkBy(-1));

// Keys use physical key codes so they also work with an input method (for example Zhuyin) switched on.
const held = new Set();
// Walking keys follow the screen, not the order of the stops: Right walks toward the right of the screen
// wherever the winding path is heading, Up walks away from you, and so on.
const WALK_KEYS = { ArrowRight: [1, 0], KeyD: [1, 0], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
// Which way the held keys point, on the ground, turned with the camera. Null when no walking key is held.
function heldWalkDir() {
  let kx = 0, kz = 0; for (const k of held) if (WALK_KEYS[k]) { kx += WALK_KEYS[k][0]; kz += WALK_KEYS[k][1]; }
  if (!kx && !kz) return null;
  const yaw = world.hubView.yaw, dx = kx * Math.cos(yaw) + kz * Math.sin(yaw), dz = -kx * Math.sin(yaw) + kz * Math.cos(yaw), l = Math.hypot(dx, dz);
  return { x: dx / l, z: dz / l };
}
const isField = t => t.matches('input, textarea, select, [contenteditable]');
let shiftHeld = false;
document.addEventListener('keydown', e => {
  shiftHeld = e.shiftKey;
  if (screen !== 'hub' || $('dlg').open || isField(e.target)) return;
  if (WALK_KEYS[e.code]) { held.add(e.code); e.preventDefault(); return; }
  if (e.code === 'KeyM') { e.preventDefault(); openMap(); return; }
  // Space jumps (over the path rails, for example). It no longer presses the button that has focus; Enter still does.
  if (e.code === 'Space') { e.preventDefault(); world.jump(); return; }
  const onButton = e.target.closest('button, a');
  if (e.code === 'KeyE' || ((e.code === 'Enter' || e.code === 'NumpadEnter') && !onButton)) {
    const st = nearestStation(); if (st && isOpen(st)) { e.preventDefault(); enterStop(st); return; }
    const n = world.stopNear(); if (n && n.zone >= 0) { e.preventDefault(); activateZone(n.zone, () => enterStop(STATIONS[n.i])); return; }
    const r = !n && world.rideNear(); if (r) { e.preventDefault(); playRide(r.id); }
  }
});
document.addEventListener('keyup', e => {
  shiftHeld = e.shiftKey;
  if (e.code === 'Space' && screen === 'hub' && !isField(e.target) && !$('dlg').open) e.preventDefault();
  held.delete(e.code);
});
addEventListener('blur', () => { held.clear(); shiftHeld = false; });

// ---------- the park map ----------
// The minimap (bottom right of the park) and the full map. Both turn with the camera, so up on the map is the way
// you are looking. Choose a coaster or a ride on the full map and the guide flies you there.
// The map is a real picture of the park from straight above (see world.mapImage), turned so up is the way you
// look, with names on top. big: the full map, with coaster and ride names.
const RIDE_ICON = { carousel: '🎠', ferris: '🎡', drop: '🗼', teacups: '☕', swing: '🎢' };
function drawMap(cv, m, big) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, rad = Math.min(W, H) / 2 - 2, img = world.mapImage();
  const S = img ? img.S : m.S, sc = rad / (S * 0.94), phi = m.me.yaw, c = Math.cos(phi), s = Math.sin(phi);
  const at = (x, z) => [W / 2 + (x * c - z * s) * sc, H / 2 + (x * s + z * c) * sc];
  g.clearRect(0, 0, W, H);
  g.save(); g.beginPath(); g.arc(W / 2, H / 2, rad, 0, Math.PI * 2); g.clip();
  g.fillStyle = '#8FD16F'; g.fillRect(0, 0, W, H);
  if (img) { g.save(); g.translate(W / 2, H / 2); g.rotate(phi); g.drawImage(img.canvas, -S * sc, -S * sc, 2 * S * sc, 2 * S * sc); g.restore(); }
  const label = (text, x, y, color, size) => {
    g.font = `bold ${size}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + 14; g.fillStyle = 'rgba(255,248,236,.94)'; g.strokeStyle = color; g.lineWidth = 2;
    g.beginPath(); g.roundRect(x - w / 2, y - size * 0.85, w, size * 1.7, 8); g.fill(); g.stroke(); g.fillStyle = '#1F2A44'; g.fillText(text, x, y + 1);
  };
  if (big) {
    for (const p of m.plots) { const cx = p.corners.reduce((a, q) => a + q[0], 0) / 4, cz = p.corners.reduce((a, q) => a + q[1], 0) / 4, [x, y] = at(cx, cz); label(p.zone < 0 ? `${p.title} (yours)` : p.title, x, y, p.zone < 0 ? '#E4505D' : '#7A5CC8', 15); }
    for (const r of m.rides) { const [x, y] = at(r.x, r.z); label(`${RIDE_ICON[r.id] || ''} ${r.name}`, x, y + 22, '#2FA37A', 12); }
    { const [x, y] = at(0, 0); label('Plaza', x, y + 15 * sc + 14, '#1B91F8', 12); }
  } else {
    for (const r of m.rides) { const [x, y] = at(r.x, r.z); g.font = '13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(RIDE_ICON[r.id] || '•', x, y); }
  }
  // You: an arrow pointing the way the camera looks (always up).
  const [mx, my] = at(m.me.x, m.me.z), k = big ? 1.7 : 1.1;
  g.fillStyle = '#E4505D'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(mx, my - 8 * k); g.lineTo(mx + 6 * k, my + 6 * k); g.lineTo(mx, my + 3 * k); g.lineTo(mx - 6 * k, my + 6 * k); g.closePath(); g.fill(); g.stroke();
  g.restore();
  g.strokeStyle = '#1F2A44'; g.lineWidth = 2.5; g.beginPath(); g.arc(W / 2, H / 2, rad, 0, Math.PI * 2); g.stroke();
  return at;
}
function syncMapHud() {
  const m = world.mapData(); if (!m) return;
  drawMap($('minimap-canvas'), m, false);
  // Inside a coaster's area the station route shows; out on the plaza you get the map instead.
  const here = world.plotHere();
  $('station-nav').hidden = !here;
  // The walk bar (Previous stop / Next stop) belongs to a coaster too, so it goes away on the plaza.
  document.querySelector('.walk-bar').hidden = !here;
  if (here && here.zone !== navZone) { navZone = here.zone; renderNav(); }
}
// Fly to a place given in park coordinates.
// (tx, tz): what to look at when you land.
function travel(x, z, say, tx, tz) {
  if (world.boarding || world.seated || world.flight) return;
  hubTalk.start([{ say, shape: 'happy' }]);
  const to = world.fromPark(x, z), look = world.fromPark(tx, tz);
  world.walkTarget = null; world.hubView.pan.set(0, 0, 0); world.hubView.yaw = Math.atan2(to.x - look.x, to.z - look.z);
  world.fly(0, () => { lastNear = undefined; hubTick(true); }, to);
}
function goToPlot(p) { const cx = p.corners.reduce((a, q) => a + q[0], 0) / 4, cz = p.corners.reduce((a, q) => a + q[1], 0) / 4; travel(p.entrance[0], p.entrance[1], `Off to “${p.title}”!`, cx, cz); }
function goToRide(r) { const d = Math.hypot(r.x, r.z) || 1, back = ({ carousel: 8.5, ferris: 10, drop: 5, teacups: 9, swing: 9 }[r.id] || 8) + 3; travel(r.x - r.x / d * back, r.z - r.z / d * back, `Off to the ${r.name.toLowerCase()}!`, r.x, r.z); }
function goToPlaza() { travel(0, 11, 'Off to the plaza!', 0, 0); }
function openMap() {
  const m = world.mapData(); if (!m || world.boarding || world.seated) return;
  const d = dialog('Park map', `<div class="map-wrap"><canvas id="map-big" width="720" height="720" role="img" aria-label="Map of the park seen from above. Up is the way you are facing. The red arrow is you. Pick the plaza, a coaster or a ride below to fly there."></canvas>
    <div class="map-list"><h3>Plaza</h3><ul id="map-plaza"></ul><h3>Coasters</h3><ul id="map-plots"></ul><h3>Rides</h3><ul id="map-rides"></ul></div></div>`, [{ label: 'Close' }]);
  d.classList.add('wide');
  d.addEventListener('close', () => d.classList.remove('wide'), { once: true });
  const cv = $('map-big'), at = drawMap(cv, m, true);
  const btn = (label, run) => { const li = document.createElement('li'), b = document.createElement('button'); b.className = 'btn ghost small-btn'; b.textContent = label; b.addEventListener('click', () => { d.close(); run(); }); li.append(b); return li; };
  $('map-plaza').append(btn('Central plaza', goToPlaza));
  for (const p of m.plots) $('map-plots').append(btn(p.zone < 0 ? `${p.title} (yours now)` : p.title, () => goToPlot(p)));
  for (const r of m.rides) $('map-rides').append(btn(r.name, () => goToRide(r)));
  cv.addEventListener('click', e => {
    const b = cv.getBoundingClientRect(), x = (e.clientX - b.left) * cv.width / b.width, y = (e.clientY - b.top) * cv.height / b.height;
    const r = m.rides.find(r => { const [rx, ry] = at(r.x, r.z); return Math.hypot(rx - x, ry - y) < 14; });
    if (r) { d.close(); return goToRide(r); }
    const inside = (poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    const p = m.plots.find(p => inside(p.corners.map(q => at(...q))));
    if (p) { d.close(); return goToPlot(p); }
    const [px, py] = at(0, 0), [ex, ey] = at(15, 0);
    if (Math.hypot(px - x, py - y) < Math.hypot(ex - px, ey - py) + 10) { d.close(); goToPlaza(); }
  });
}
$('minimap').addEventListener('click', openMap);

// The route shows the coaster whose area you are in (navZone: -1 yours, or another plot).
let navZone = -1;
const isOpenFor = (st, song) => isOpen(st, song);
function renderNav() {
  // Route map: one circle per station, joined by a line. Filled circles are stations you have visited.
  const list = $('route-list'); list.innerHTML = '';
  const zone = screen === 'hub' ? navZone : -1, z = zone >= 0 ? others[zone] : null, song = z ? z.song : P.song;
  $('station-nav').setAttribute('aria-label', z ? `Stations of “${z.title}”` : 'Stations');
  for (const st of STATIONS) {
    const isDone = id => !!song.progress?.[id], isOpen = s => isOpenFor(s, song);
    const visited = isDone(st.id), here = screen === 'station' && station === st.id;
    const li = document.createElement('li'); li.className = 'route-item' + (visited ? ' visited' : '') + (here ? ' here' : '');
    const b = document.createElement('button'); b.className = 'route-stop'; b.disabled = !isOpen(st);
    b.innerHTML = `<span class="node" aria-hidden="true">${isDone(st.id) ? '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' : st.num}</span><span class="route-name">${esc(st.name)}</span>`;
    b.setAttribute('aria-label', `Station ${st.num}, ${st.name}${isDone(st.id) ? ', finished' : visited ? ', visited' : isOpen(st) ? ', not visited yet' : ', locked'}`);
    if (here) b.setAttribute('aria-current', 'step');
    b.addEventListener('click', () => {
      if (z) { hubTalk.start([{ say: `Flying to ${st.name} of “${z.title}”!`, shape: 'happy' }]); return world.fly(0, () => { lastNear = undefined; hubTick(true); }, world.stopPoint(zone, st.num - 1)); }
      if (screen === 'station' && st.id !== 'platform') return openStation(st.id);
      if (screen === 'station') { world.walkS = spot(stationById(station)); goHub(); }
      flyTo(spot(st), st);
    });
    li.append(b); list.append(li);
  }
}

// ---------- the guide's shapes: the 3D cube reshapes itself (see avatar.js) ----------
const setShape = s => world.setGuideShape(s);

// ---------- stations: the guide explains, waits for you to try, then hands over ----------
const dock = new Conversation({ text: $('dock-text'), actions: $('dock-actions'), onShape: setShape });
const freeStep = (say) => ({ say, shape: 'happy' });

const SCRIPTS = {
  // Each station changes exactly one thing in the coaster or the park, and the guide says which.
  // Every highlight outlines the exact control the guide is talking about.
  pitch: () => [
    { say: 'Welcome to Notes. Here you decide two things about every note: how high it is and how long it lasts. What changes: the height of the track and the length of each rail. The car stays parked at the start until you make your first change.', shape: 'stairs', next: 'Show me' },
    { say: 'In the grid, left to right is time. Each beat is split into two squares, so one square is half a beat. Each row is a note: the higher the row, the higher the note.', shape: 'stairs', highlight: '#grid .note-grid', next: 'OK' },
    { say: 'Try it: pick any empty square in the grid to place a note.', shape: 'cube', highlight: '#grid .note-grid',
      wait: (t, d) => t === 'note' && d.result !== 'removed' && `You heard ${noteName(d.midi)}. Look at the coaster: the track moves to that height exactly when the note plays.` },
    { say: 'Now place a note right after it, in a higher row.', shape: 'stairs', highlight: () => focusKey ? `#grid .cell[data-c="${Math.round((S.noteStartingAt(P.song, focusKey.beat)?.dur ?? 1) / 0.5 + focusKey.beat / 0.5)}"]` : '#grid .note-grid',
      wait: (t, d) => t === 'note' && d.result !== 'removed' && (d.prev && d.midi > d.prev ? 'A higher note makes the track climb. A lower one makes it dip.' : 'That works too. Higher than the note before means a climb, lower means a dip.') },
    { say: 'The buttons above the grid are note lengths, from an eighth note (half a beat) to a whole note (four beats). They change the selected note, and every note you place next. Press Half.', shape: 'long', highlight: '[data-len="2"]',
      wait: (t, d) => t === 'length' && d.dur >= 2 && 'See its rail stretch out? You hear the note for longer, and its flat stretch of track is longer too.' },
    { say: 'Now press Eighth, and fit two eighth notes into one beat: one in each half.', shape: 'short', highlight: '[data-len="0.5"]',
      wait: t => (t === 'note' || t === 'length') && hasPair(P.song) && 'Two quick notes in one beat make two little steps in the track.' },
    { say: 'Changed your mind? Pick the selected note again, or press Remove note, to take it away.', shape: 'cube', highlight: '#rm-note',
      wait: (t, d) => (t === 'remove' || (t === 'note' && d.result === 'removed')) && 'Gone. Where there is no note you get a rest: the track stays level and its middle stripe turns pale.' },
    freeStep('Your turn. Write a melody with at least 4 notes and 3 different heights, and mix short and long notes. Press Finish station when it sounds right to you.'),
  ],
  tempo: () => [
    { say: 'This is Fast & Slow. Tempo is how quickly the beats go by, counted in beats per minute.', shape: 'fast', next: 'OK' },
    { say: () => `What changes: the speed of the car, and the ${P.song.env === 'water' ? 'boats rock' : 'trees sway'} once per beat, so they move faster too. The track keeps exactly the same shape.`, shape: 'cube', next: 'Let me try' },
    { say: 'Press Run: 140 to speed up.', shape: 'fast', highlight: '[data-bpm="140"]',
      wait: (t, d) => t === 'bpm' && d.bpm >= 130 && `The car races along now, and the ${P.song.env === 'water' ? 'boats rock' : 'trees sway'} faster, one sway per beat. The hills and rails stay exactly where they were.` },
    { say: 'Now press Stroll: 70.', shape: 'slow', highlight: '[data-bpm="70"]',
      wait: (t, d) => t === 'bpm' && d.bpm <= 80 && 'Slower and calmer. The ride takes longer and the sway slows down, but not one rail moved.' },
    freeStep('Your turn. Use the slider, or tap Tap the beat in time with your own pulse. Then press Finish station.'),
  ],
  dynamics: () => [
    { say: 'This is Loud & Soft. Each bar can be played softly, at a medium level, or loudly.', shape: 'slow', next: 'Show me' },
    { say: () => `What changes: how busy the park is beside that bar. Soft has no ${P.song.env === 'water' ? 'boats' : 'trees'}, medium has one, loud has five plus ${P.song.env === 'water' ? 'jumping fish' : 'hopping rabbits'}. The track does not change.`, shape: 'cube', next: 'OK' },
    { say: 'Set Bar 2 to Loud.', shape: 'fast', highlight: '#dyn-bars .mini-choice:has(input[name="dyn-1"][value="3"])',
      wait: (t, d) => t === 'dyn' && (d.level === 3 || d.preset) && `Listen: that bar is louder, and ${P.song.env === 'water' ? 'boats and fish' : 'trees and rabbits'} filled the park beside it.` },
    { say: 'Now set Bar 3 to Soft.', shape: 'slow', highlight: '#dyn-bars .mini-choice:has(input[name="dyn-2"][value="1"])',
      wait: (t, d) => t === 'dyn' && (d.level === 1 || d.preset) && 'Quieter, and the park beside that bar is empty and open.' },
    { say: 'Try a quick shape: Grow louder starts soft and ends loud. Musicians call that a crescendo.', shape: 'stairs', highlight: '[data-preset="grow"]',
      wait: (t, d) => t === 'dyn' && d.preset && 'Hear how it builds? The park fills up as the music grows.' },
    freeStep('Your turn. Shape the loud and soft parts of your song. One exception to remember: a rest longer than one beat is silent, and the car rides through a tunnel exactly as long as the rest. Press Finish station when you are happy.'),
  ],
  beat: () => [
    { say: 'This is Beat. A steady clap under your melody helps everyone feel the pulse. What changes: a lamp appears beside the track for each clap, and it lights up the moment you hear the clap.', shape: 'cube', next: 'Show me' },
    { say: 'Each square is one beat, four in every bar. Beat 1 is the strong one, so it has a thicker border.', shape: 'stairs', highlight: '#clap-bars .bar-card:first-child', next: 'OK' },
    { say: 'Turn on beat 1 in Bar 1.', shape: 'cube', highlight: '[data-beat="0"]',
      wait: (t, d) => t === 'clap' && (d.on || d.pattern) && 'There is your clap. A lamp now stands beside the track there, and it lights up right on the clap.' },
    { say: 'Now press Beats 2 and 4. That is the backbeat you hear in a lot of pop music.', shape: 'fast', highlight: '[data-pat="24"]',
      wait: (t, d) => t === 'clap' && d.pattern === '24' && 'Feel how it swings? The lamps now light on every other beat.' },
    freeStep('Your turn. Build any clap pattern you like, then press Finish station.'),
  ],
  chords: () => [
    { say: 'This is Chords. A chord is three notes played together. It sits under your melody for a whole bar.', shape: 'stairs', next: 'Show me' },
    { say: 'What changes: the first sleeper of each bar gets three colour blocks, one for each note of its chord. While the chord plays, the sky changes colour too: warm for bright chords, cool for gentle ones.', shape: 'cube', next: 'OK' },
    { say: 'Bar 1 is picked. Choose C, a bright chord.', shape: 'happy', highlight: '[data-chord="C"]',
      wait: (t, d) => t === 'chord' && d.id && `That was ${CHORDS[d.id].name}. Bar ${d.bar + 1}'s first sleeper now carries ${CHORDS[d.id].notes.map(m => noteName(m).replace(/\d/, '')).join(', ')}.` },
    { say: 'Now choose Am, a gentle chord, for the next bar. Listen to how the mood changes.', shape: 'slow', highlight: '[data-chord="Am"]',
      wait: (t, d) => t === 'chord' && (d.mood === 'gentle' || d.loop) && 'Softer and a little sad. The sky cools down while that bar plays.' },
    { say: 'Not sure which chords go together? Press a progression, like C G Am F. It fills every bar with chords that always work.', shape: 'happy', highlight: '[data-prog="pop"]',
      wait: (t, d) => t === 'chord' && d.loop && 'Every bar has a chord now, and each bar\'s first sleeper shows its notes.' },
    freeStep('Your turn. Try other progressions, or pick chords bar by bar. Press Finish station when it sounds right.'),
  ],
  voices: () => [
    { say: 'This is Voices. A song is usually more than one line: a bass at the bottom, an accompaniment playing the chords, and sometimes a harmony beside the melody. What changes: every part you turn on gets its own track, with a partner riding it.', shape: 'stairs', next: 'Show me' },
    { say: 'The bass plays the lowest notes, usually the root of each chord. Its track runs low on your left, close to the ground.', shape: 'short', highlight: '#voice-bass', next: 'OK' },
    { say: 'Turn the bass on: choose Roots.', shape: 'long', highlight: '.mini-choice:has(input[name="voice-bass"][value="roots"])',
      wait: (t, d) => t === 'voice' && d.voice === 'bass' && d.style && 'Hear that deep note under each bar? A low track appeared on your left, and the bass partner is riding it.' },
    { say: 'Now the accompaniment. Choose Arpeggio: your chords, one note at a time.', shape: 'stairs', highlight: '.mini-choice:has(input[name="voice-chords"][value="arpeggio"])',
      wait: (t, d) => t === 'voice' && d.voice === 'chords' && d.style && 'The pink track on your far left zigzags through each chord. It replaces the held chords, so the song moves more.' },
    { say: 'Last, the harmony. Choose A third below. It plays along with your melody, a little lower.', shape: 'split', highlight: '.mini-choice:has(input[name="voice-harmony"][value="below"])',
      wait: (t, d) => t === 'voice' && d.voice === 'harmony' && d.style && 'Its track copies the shape of your melody track, just a little lower. Up still means higher, on every track.' },
    freeStep('Your turn. Try a walking bass, chords off the beat, or a harmony above. Press Finish station when it sounds right.'),
  ],
  timbre: () => [
    { say: 'This is Timbre. Timbre is the colour of a sound: the same note sounds different on a piano and on a flute. What changes: the material and shape of your melody track. Heights and lengths stay the same.', shape: 'cube', next: 'Show me' },
    { say: 'Choose Xylophone.', shape: 'short', highlight: '.inst-card:has(input[value="xylophone"])',
      wait: (t, d) => t === 'instrument' && d.id === 'xylophone' && 'A bright wooden tap. The track turned into separate wooden keys, one for every half beat.' },
    { say: 'Now choose Piano again to compare.', shape: 'cube', highlight: '.inst-card:has(input[value="piano"])',
      wait: (t, d) => t === 'instrument' && d.id === 'piano' && 'Round and full. The track is made of solid wooden blocks again.' },
    freeStep('Your turn. The Harp and the Flute open up with badges: save two coasters for the Harp, and use all seven notes in one melody for the Flute. Press Finish station when you have picked your sound.'),
  ],
  platform: () => [
    { say: 'Your coaster is ready to board. Give your song a name, or leave it blank.', shape: 'ticket', highlight: '#title', next: 'OK' },
    { say: 'Press Ride my coaster to ride your whole song from the first note to the last.', shape: 'ticket', highlight: '#ride-me',
      wait: t => t === 'ride' && true },
    freeStep('Want friends to ride it? Get a share link. They can ride it, then build their own.'),
  ],
};

const GOALS = {
  dynamics: s => [['Make a soft bar', s.dyn.includes(1)], ['Make a loud bar', s.dyn.includes(3)], ['Make it grow: a bar louder than the one before', s.dyn.some((v, i) => i && v > s.dyn[i - 1])], ['Bonus: a rest longer than one beat (tunnel)', S.silentSpans(s).length > 0]],
  beat: s => [['Add at least 4 claps', s.claps.length >= 4], ['Clap on a strong beat (beat 1)', s.claps.some(b => b % 4 === 0)], ['Try the backbeat: beats 2 and 4', s.claps.some(b => b % 4 === 1) && s.claps.some(b => b % 4 === 3)]],
  chords: s => [['Give 4 bars a chord', s.chords.filter(Boolean).length >= 4], ['Use a bright chord', s.chords.some(c => CHORDS[c]?.mood === 'bright')], ['Use a gentle chord', s.chords.some(c => CHORDS[c]?.mood === 'gentle')]],
  pitch: s => [['Place at least 4 notes', s.melody.length >= 4], ['Use at least 3 different notes', new Set(s.melody.map(n => n.midi)).size >= 3], ['Use an eighth note (half a beat)', s.melody.some(n => n.dur <= 0.5)], ['Use a half note or longer (two beats or more)', s.melody.some(n => n.dur >= 2)], ['Bonus: leave a rest', hasRest(s)], ['Bonus: use all five of C, D, E, G and A', usesAllFive(s)]],
  tempo: () => [['Try a slow tempo (80 or below)', [...triedTempos].some(t => t <= 80)], ['Try a fast tempo (130 or above)', [...triedTempos].some(t => t >= 130)]],
  voices: s => [['Turn on the bass', !!s.voices.bass], ['Add an accompaniment', !!s.voices.chords], ['Add a harmony line', !!s.voices.harmony]],
  timbre: () => [['Listen to at least two instruments', triedInstruments.size >= 2], ['Bonus: unlock the Harp or the Flute', has('second-song') || has('full-scale')]],
  platform: s => [['Name your song (optional)', !!s.title], ['Ride your coaster', !!P.stations.platform?.rode], ['Make a share link', P.achievements.includes('first-share')]],
};
const usesAllFive = s => [0, 2, 4, 7, 9].every(pc => s.melody.some(n => n.midi % 12 === pc));
// Two eighth notes sharing one beat.
const hasPair = s => s.melody.some(n => n.dur === 0.5 && n.start % 1 === 0 && s.melody.some(m => m.start === n.start + 0.5 && m.dur === 0.5));
function hasRest(s) { if (!s.melody.length) return false; let t = 0; for (const n of s.melody) { if (n.start > t) return true; t = n.start + n.dur; } return t < S.totalBeats(s); }

// Size the half-beat columns so a whole 8-bar song fits the editing area when there is room (16 bars scroll).
// Never below 24px, the smallest comfortable target.
function fitCol() {
  const avail = ($('station-body').clientWidth || innerWidth - 40) - 96;
  return Math.max(24, Math.floor(avail / (Math.min(P.song.bars, 8) * 8)));
}
let brushLen = 1; // the note length new notes get, chosen with the length buttons
// A small drawing of each note value, so the length buttons look like real notes.
function noteIcon(beats) {
  const open = beats >= 2, stem = beats < 4, flag = beats === 0.5, dot = beats === 1.5 || beats === 3;
  return `<svg class="note-icon" viewBox="0 0 26 30" width="20" height="24" aria-hidden="true" focusable="false"><ellipse cx="9" cy="23" rx="6.2" ry="4.4" transform="rotate(-22 9 23)" fill="${open ? 'none' : 'currentColor'}" stroke="currentColor" stroke-width="2.2"/>${stem ? '<path d="M14.6 21.5V3" stroke="currentColor" stroke-width="2.2"/>' : ''}${flag ? '<path d="M14.6 3c1 4 7 5 6 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' : ''}${dot ? '<circle cx="21.5" cy="23" r="2.2" fill="currentColor"/>' : ''}</svg>`;
}
function openStation(id) {
  if (id === 'dynamics' && !P.seenDynamics) { P.seenDynamics = true; save(); }
  station = id; selectedNote = null; world.carAt = null; world.seated = false; focusKey = null; undoStack = []; future = []; entrySnapshot = S.cloneSong(P.song); abMode = 'after';
  if (id === 'tempo') triedTempos = new Set([P.song.bpm]);
  if (id === 'timbre') triedInstruments = new Set([P.song.instrument]);
  const st = stationById(id);
  show('station'); renderNav();
  $('station-title').textContent = `${st.num}. ${st.name}`;
  $('st-finish').textContent = id === 'platform' ? 'Done' : 'Finish station';
  ['st-undo', 'st-redo', 'st-reset'].forEach(b => { $(b).hidden = id === 'platform'; });
  world.mode = P.settings.reducedMotion ? 'side' : (world.stationView || 'side'); syncViewBtn();
  refreshWorldSong(); engine.setSong(P.song); engine.loop = true; engine.onEnd = null;
  // The car waits at the start until the player changes something, then it starts running.
  engine.stop(); engine.seek(0); waitForEdit = id !== 'platform'; syncPlayBtn(); syncAB();
  renderStation();
  const seen = P.stations[id]?.toured;
  dock.start(seen ? [freeStep(`Welcome back to ${st.name}. Change anything you like. Press Hear the tips again for the walkthrough.`)] : SCRIPTS[id]());
  if (!seen) { P.stations[id] = { ...(P.stations[id] || {}), toured: true }; save(); renderNav(); }
  $('station-title').focus();
}
$('st-tips').addEventListener('click', () => { dock.start(SCRIPTS[station]()); dock.focusFirst(); });

function renderStation() {
  const body = $('station-body'), id = station, song = P.song;
  if (id === 'pitch') {
    const sel = selectedNote, cur = sel ? sel.dur : brushLen;
    body.innerHTML = `<div class="toolbar" role="group" aria-label="Song length">
      <span class="small">Song length</span>
      <button class="btn ghost small-btn" data-bars="8" aria-pressed="${song.bars === 8}">8 bars</button>
      <button class="btn ghost small-btn" data-bars="16" aria-pressed="${song.bars === 16}">16 bars</button>
      <button class="btn ghost small-btn" id="clear-mel">Clear all notes</button></div>
      <div class="toolbar len-bar" id="len-buttons" role="group" aria-label="Note length${sel ? ' of the selected note' : ' for new notes'}">${LENGTHS.map((l, i) => `<button class="btn ghost small-btn len-btn" data-len="${l.beats}" aria-pressed="${cur === l.beats}" aria-keyshortcuts="${i + 1}">${noteIcon(l.beats)}<span><b>${l.name}</b> ${l.detail}</span></button>`).join('')}
      <button class="btn ghost small-btn" id="rm-note" ${sel ? '' : 'disabled'} aria-keyshortcuts="Delete">Remove note (rest)</button></div>
      <p class="small" id="sel-info">${sel ? `Selected: ${noteName(sel.midi)} at ${beatLabel(sel.start)}, ${lengthWords(sel.dur)}. Drag its right edge or pick a length to change it, or pick the note again to remove it.` : `Pick a square to place a note ${lengthWords(brushLen)} long. Pick a note to select it. Drag a note's right edge to make it longer or shorter.`}</p>
      <div id="grid"></div>`;
    body.querySelectorAll('[data-bars]').forEach(b => b.addEventListener('click', () => change(() => S.setBars(song, +b.dataset.bars), `Song is now ${b.dataset.bars} bars long.`)));
    $('clear-mel').addEventListener('click', () => change(() => { song.melody = []; }, 'All notes cleared. The track is flat.'));
    body.querySelectorAll('[data-len]').forEach(b => b.addEventListener('click', () => setLen(+b.dataset.len)));
    $('rm-note').addEventListener('click', removeSelected);
    const g = renderGrid($('grid'), song, { scale: gridScale(), res: 0.5, colW: fitCol(), selected: sel, focusKey, onResize: resizeNote, onCell: ({ midi, beat }) => {
      focusKey = { midi, beat };
      const hit = S.noteAt(song, beat);
      // The selected note, picked again: take it away.
      if (hit && hit === selectedNote && hit.midi === midi) {
        const gone = hit;
        change(() => S.removeNote(song, gone), null); selectedNote = null; renderStation();
        announce(`Removed ${noteName(midi)} at ${beatLabel(gone.start)}. That stretch is now a rest.`);
        dock.emit('note', { result: 'removed', midi, beat }); return;
      }
      // Another note of this pitch: select it.
      if (hit && hit.midi === midi) {
        selectedNote = hit; engine.playNote(hit.midi, hit.dur * 60 / song.bpm); engine.seek(Math.max(0, hit.start - 1));
        announce(`Selected ${noteName(hit.midi)} at ${beatLabel(hit.start)}, ${lengthWords(hit.dur)}.`); renderStation(); dock.emit('select', {}); return;
      }
      // An empty square, or a square under a note of another pitch: place a note there.
      let result, placed;
      change(() => {
        if (hit && hit.start === beat) { hit.midi = midi; result = 'changed'; }
        else result = S.setPitchAt(song, beat, midi, brushLen);
        placed = S.noteStartingAt(song, beat);
      }, null);
      selectedNote = placed;
      const i = song.melody.indexOf(placed), prev = i > 0 ? song.melody[i - 1].midi : null;
      engine.playNote(midi, Math.min(placed.dur, 1) * 60 / song.bpm); engine.seek(Math.max(0, beat - 1.5)); renderStation();
      announce(`${noteName(midi)} at ${beatLabel(beat)}, ${lengthWords(placed.dur)}. The track ${trendWord(song, beat)}. It is selected.`);
      if (usesAllFive(song)) award('all-five');
      dock.emit('note', { result, midi, beat, prev });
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
  if (id === 'dynamics') {
    body.innerHTML = `<p class="small">Choose how strongly each bar is played. Soft bars have no ${song.env === 'water' ? 'boats' : 'trees'} beside them, medium bars have one, loud bars have five plus ${song.env === 'water' ? 'jumping fish' : 'hopping rabbits'}.</p>
      <div class="toolbar" id="dyn-presets" role="group" aria-label="Quick shapes">
        <button class="btn ghost small-btn" data-preset="grow">Grow louder</button><button class="btn ghost small-btn" data-preset="fade">Fade away</button>
        <button class="btn ghost small-btn" data-preset="wave">Soft, then loud, then soft</button><button class="btn ghost small-btn" data-preset="even">All medium</button></div>
      <div class="bar-strip" id="dyn-bars">${song.dyn.map((lv, bar) => `<fieldset class="bar-card"><legend>Bar ${bar + 1}</legend>
        <div class="meter" aria-hidden="true"><i style="height:${lv * 33}%"></i></div>
        ${[1, 2, 3].map(v => `<label class="mini-choice"><input type="radio" name="dyn-${bar}" value="${v}" ${lv === v ? 'checked' : ''}><span>${DYNAMICS[v].name}</span></label>`).join('')}</fieldset>`).join('')}</div>`;
    body.querySelectorAll('#dyn-bars input').forEach(r => r.addEventListener('change', () => {
      const bar = +r.name.split('-')[1], v = +r.value;
      focusSel = `input[name="dyn-${bar}"][value="${v}"]`;
      change(() => { song.dyn[bar] = v; }, `Bar ${bar + 1} is now ${DYNAMICS[v].name.toLowerCase()}.`);
      dock.emit('dyn', { bar, level: v });
    }));
    body.querySelectorAll('[data-preset]').forEach(b => b.addEventListener('click', () => {
      const n = song.bars, shape = { grow: i => 1 + Math.floor(i * 3 / n), fade: i => 3 - Math.floor(i * 3 / n), wave: i => (i < n / 4 || i >= n * 3 / 4) ? 1 : 3, even: () => 2 }[b.dataset.preset];
      change(() => { song.dyn = song.dyn.map((_, i) => shape(i)); }, `${b.textContent}.`); dock.emit('dyn', { preset: b.dataset.preset });
    }));
  }
  if (id === 'beat') {
    const on = new Set(song.claps), custom = song.beatSound === 'drums' && song.drumMode === 'custom';
    const clapTools = custom ? '' : `<p class="small">Each square is one beat. Turn a clap on and a lamp appears beside the track that lights when you hear it. Beat 1 of every bar is the strong beat.</p>
      <div class="toolbar" role="group" aria-label="Clap patterns">
        <button class="btn ghost small-btn" data-pat="all">Every beat</button><button class="btn ghost small-btn" data-pat="13">Beats 1 and 3</button>
        <button class="btn ghost small-btn" data-pat="24">Beats 2 and 4</button><button class="btn ghost small-btn" data-pat="none">No claps</button></div>`;
    body.innerHTML = `${clapTools}
      <fieldset class="inline-choice"><legend>Sound</legend>
        <label class="mini-choice"><input type="radio" name="beat-sound" value="clap" ${song.beatSound !== 'drums' ? 'checked' : ''}><span>Clap</span></label>
        <label class="mini-choice"><input type="radio" name="beat-sound" value="drums" ${song.beatSound === 'drums' ? 'checked' : ''} ${has('first-ride') ? '' : 'disabled'}><span>Drum kit${has('first-ride') ? '' : ' (locked: ride your coaster once)'}</span></label></fieldset>
      ${song.beatSound === 'drums' ? `<fieldset class="inline-choice"><legend>Drum pattern</legend>
        <label class="mini-choice"><input type="radio" name="drum-mode" value="auto" ${custom ? '' : 'checked'}><span>Follow my claps</span></label>
        <label class="mini-choice"><input type="radio" name="drum-mode" value="custom" ${custom ? 'checked' : ''}><span>Make my own</span></label></fieldset>` : ''}
      ${custom ? drumGrid(song) : `<div class="bar-strip" id="clap-bars">${Array.from({ length: song.bars }, (_, bar) => `<div class="bar-card" role="group" aria-label="Bar ${bar + 1}"><span class="bar-name" aria-hidden="true">Bar ${bar + 1}</span>
        <div class="beats">${[0, 1, 2, 3].map(k => { const b = bar * 4 + k; return `<button class="beat-btn ${k === 0 ? 'strong' : ''}" data-beat="${b}" aria-pressed="${on.has(b)}" aria-label="Bar ${bar + 1}, beat ${k + 1}${k === 0 ? ', strong beat' : ''}">${k + 1}</button>`; }).join('')}</div></div>`).join('')}</div>`}`;
    body.querySelectorAll('[data-beat]').forEach(btn => btn.addEventListener('click', () => {
      const b = +btn.dataset.beat, was = on.has(b);
      focusSel = `[data-beat="${b}"]`;
      change(() => { song.claps = was ? song.claps.filter(x => x !== b) : [...song.claps, b].sort((x, y) => x - y); }, `Clap ${was ? 'off' : 'on'}: bar ${Math.floor(b / 4) + 1}, beat ${b % 4 + 1}.`);
      if (!was) engine.loadClap().then(() => engine.playClap(0, b % 4 ? 0.5 : 0.75));
      dock.emit('clap', { beat: b, on: !was });
    }));
    body.querySelectorAll('input[name=drum-mode]').forEach(r => r.addEventListener('change', () => {
      focusSel = `input[name=drum-mode][value=${r.value}]`;
      change(() => { song.drumMode = r.value; }, r.value === 'custom' ? 'Make my own: place the kick, snare and hi-hat in one bar. It plays in every bar.' : 'The drums follow your claps: kick on beats 1 and 3, snare on 2 and 4.');
      engine.loadDrums(); dock.emit('drum', { mode: r.value });
    }));
    body.querySelectorAll('[data-drum]').forEach(btn => btn.addEventListener('click', () => {
      const kind = btn.dataset.drum, st = +btn.dataset.step, was = song.drums[kind].includes(st);
      focusSel = `[data-drum="${kind}"][data-step="${st}"]`;
      change(() => { song.drums = { ...song.drums, [kind]: was ? song.drums[kind].filter(x => x !== st) : [...song.drums[kind], st].sort((x, y) => x - y) }; }, `${DRUMS[kind]} ${was ? 'off' : 'on'} at ${stepName(st)}. A ${was ? '' : 'new '}lamp ${was ? 'is gone' : 'appears'} beside the track in every bar.`);
      if (!was) engine.loadDrums().then(() => engine.playHit(kind, 0, 0.7));
      dock.emit('drum', { kind, step: st, on: !was });
    }));
    body.querySelectorAll('[data-drumpat]').forEach(btn => btn.addEventListener('click', () => {
      const pat = DRUM_PRESETS[btn.dataset.drumpat];
      change(() => { song.drums = S.cloneSong(pat.drums); }, `${pat.label}: ${pat.say}`);
      engine.loadDrums(); dock.emit('drum', { preset: btn.dataset.drumpat });
    }));
    body.querySelectorAll('input[name=beat-sound]').forEach(r => r.addEventListener('change', () => {
      focusSel = `input[name=beat-sound][value=${r.value}]`;
      const load = r.value === 'drums' ? engine.loadDrums() : engine.loadClap();
      change(() => { song.beatSound = r.value; }, r.value === 'drums' ? 'Drum kit: a kick drum on beats 1 and 3, a snare on 2 and 4.' : 'Clap.');
      load.then(() => engine.playBeat(0, 0, 0.7, r.value));
    }));
    body.querySelectorAll('[data-pat]').forEach(btn => btn.addEventListener('click', () => {
      const keep = { all: () => true, 13: k => k % 2 === 0, 24: k => k % 2 === 1, none: () => false }[btn.dataset.pat];
      change(() => { song.claps = Array.from({ length: S.totalBeats(song) }, (_, b) => b).filter(b => keep(b % 4)); }, `${btn.textContent}.`);
      engine.loadClap(); dock.emit('clap', { pattern: btn.dataset.pat });
    }));
  }
  if (id === 'chords') {
    const sel = Math.min(chordBar, song.bars - 1);
    const dots = notes => notes.map(m => `<i style="background:${pitchStyle(m).color}" title="${noteName(m).replace(/\d/, '')}"></i>`).join('');
    body.innerHTML = `<p class="small">Pick a bar, then a chord. A chord is three notes played together under your melody. Under each bar with a chord, tiny ${song.env === 'water' ? 'ripples' : song.env === 'stars' ? 'specks of light' : 'flowers'} appear: warm gold for bright chords, cool blue for gentle ones. When that bar plays, they glow and the sunlight and sky turn warm or cool with it.</p>
      <div class="bar-strip chord-bars" role="group" aria-label="Bars">${song.chords.map((c, bar) => `<button class="chord-bar ${bar === sel ? 'sel' : ''}" data-cbar="${bar}" aria-pressed="${bar === sel}">
        <span class="bar-name">Bar ${bar + 1}</span><b>${c ? esc(c) : 'None'}</b><span class="dots" aria-hidden="true">${c ? dots(CHORDS[c].notes) : ''}</span></button>`).join('')}</div>
      <h3 id="chord-pick-label">Chord for bar ${sel + 1}</h3>
      <div class="chord-pal" role="group" aria-labelledby="chord-pick-label">${CHORD_IDS.map(cid => `<button class="chord-btn" data-chord="${cid}" aria-pressed="${song.chords[sel] === cid}">
        <b>${cid}</b><span>${CHORDS[cid].name}, ${CHORDS[cid].mood}</span><span class="dots" aria-hidden="true">${dots(CHORDS[cid].notes)}</span></button>`).join('')}
        <button class="chord-btn" data-chord="" aria-pressed="${!song.chords[sel]}"><b>None</b><span>No chord</span></button></div>
      <h3 id="prog-label">Or use a progression that always works</h3>
      <div class="prog-list" role="group" aria-labelledby="prog-label">${PROGRESSIONS.map(pr => `<button class="prog-btn" data-prog="${pr.id}" aria-pressed="${song.chords.every((c, i) => c === pr.chords[i % pr.chords.length])}"><b>${pr.chords.join(' ')}</b><span>${pr.name}: ${pr.note}</span></button>`).join('')}
        <button class="prog-btn" id="chord-clear"><b>Clear</b><span>Remove every chord</span></button></div>`;
    body.querySelectorAll('[data-cbar]').forEach(b => b.addEventListener('click', () => { chordBar = +b.dataset.cbar; focusSel = `[data-cbar="${chordBar}"]`; renderStation(); engine.seek(chordBar * 4); }));
    body.querySelectorAll('[data-chord]').forEach(b => b.addEventListener('click', () => {
      const cid = b.dataset.chord, bar = sel;
      change(() => { song.chords[bar] = cid; }, cid ? `Bar ${bar + 1}: ${CHORDS[cid].name}. Its first sleeper now shows ${CHORDS[cid].notes.map(m => noteName(m).replace(/\d/, '')).join(', ')}.` : `Bar ${bar + 1}: no chord.`);
      if (cid) { engine.loadInstrument('piano').then(() => CHORDS[cid].notes.forEach(mm => engine.playNote(mm, 1.2, 0, 'piano', 0.4))); engine.seek(bar * 4); }
      if (cid && CHORDS[cid].mood === 'gentle') award('into-the-blue');
      if (bar < song.bars - 1 && cid) chordBar = bar + 1;
      focusSel = `[data-chord="${cid}"]`; renderStation(); dock.emit('chord', { bar, id: cid, mood: cid ? CHORDS[cid].mood : '' });
    }));
    body.querySelectorAll('[data-prog]').forEach(b => b.addEventListener('click', () => {
      const pr = PROGRESSIONS.find(x => x.id === b.dataset.prog);
      change(() => { song.chords = song.chords.map((_, i) => pr.chords[i % pr.chords.length]); }, `Chords set to ${pr.chords.map(c => CHORDS[c].name).join(', ')}, repeating.`);
      engine.loadInstrument('piano');
      if (pr.chords.some(c => CHORDS[c].mood === 'gentle')) award('into-the-blue');
      focusSel = `[data-prog="${pr.id}"]`; renderStation(); dock.emit('chord', { loop: true, prog: pr.id });
    }));
    $('chord-clear').addEventListener('click', () => change(() => { song.chords = song.chords.map(() => ''); }, 'All chords cleared.'));
  }
  if (id === 'voices') {
    const withChords = song.chords.filter(Boolean).length, hasMelody = song.melody.length > 0;
    const needs = v => v === 'harmony' ? (hasMelody ? '' : 'Your melody has no notes yet, so the harmony has nothing to follow.') : (withChords ? '' : 'Needs chords. Bars without a chord stay quiet.');
    const card = v => `<fieldset class="voice-card" id="voice-${v}"><legend><span class="swatch" style="background:${VOICES[v].color}"></span>${VOICES[v].label}</legend>
      <p class="small">${VOICES[v].detail}</p>${needs(v) ? `<p class="small voice-need">${needs(v)}</p>` : ''}
      <div class="choice-row">${[['', 'Off', 'not playing'], ...Object.entries(VOICES[v].styles).map(([k, o]) => [k, o.label, o.detail])].map(([k, label, detail]) =>
        `<label class="mini-choice"><input type="radio" name="voice-${v}" value="${k}" ${song.voices[v] === k ? 'checked' : ''}><span>${label}<small>${detail}</small></span></label>`).join('')}</div></fieldset>`;
    body.innerHTML = `<p class="small">Most songs are built from a few parts playing together: the melody on top, a bass line at the bottom, an accompaniment that plays the chords, and sometimes a harmony line that follows the melody. Every part you turn on gets its own track, with a partner riding it. ${withChords ? `${withChords} of ${song.bars} bars have a chord.` : ''}</p>
      ${withChords ? '' : `<div class="notice" id="voice-nochords"><p>Your song has no chords yet, so the bass and the accompaniment have nothing to play.</p><button class="btn ghost small-btn" id="voice-fill">Use the chords C, G, Am, F</button></div>`}
      <div class="voice-grid">${VOICE_IDS.map(card).join('')}</div>`;
    $('voice-fill')?.addEventListener('click', () => { focusSel = 'input[name=voice-bass][value=roots]'; change(() => { song.chords = song.chords.map((_, i) => ['C', 'G', 'Am', 'F'][i % 4]); }, 'Chords set to C, G, A minor, F.'); });
    body.querySelectorAll('input[name^=voice-]').forEach(r => r.addEventListener('change', () => {
      const v = r.name.slice(6), style = r.value, V = VOICES[v];
      focusSel = `input[name=${r.name}][value="${style}"]`;
      engine.loadInstrument(V.instrument || song.instrument);
      change(() => { song.voices = { ...song.voices, [v]: style }; }, style ? `${V.label}: ${V.styles[style].label}. Its track runs ${V.side}.` : `${V.label} off. Its track is gone.`);
      dock.emit('voice', { voice: v, style });
    }));
  }
  if (id === 'timbre') {
    body.innerHTML = `<p class="small">Timbre is the colour of a sound. The same notes sound different on each instrument, and the melody track is rebuilt from a different material. Heights and lengths never change here.</p>
      <div class="inst-grid" role="radiogroup" aria-label="Melody instrument">${MELODY_INSTRUMENTS.map(k => {
        const inst = INSTRUMENTS[k], locked = inst.unlock && !has(inst.unlock), ach = store.ACHIEVEMENTS.find(a => a.id === inst.unlock);
        return `<label class="inst-card ${locked ? 'locked' : ''}"><input type="radio" name="inst" value="${k}" ${song.instrument === k ? 'checked' : ''} ${locked ? 'disabled' : ''}>
          <span><b>${inst.label}</b><small>Track: ${inst.track}</small>${locked ? `<small class="lock">Locked. ${esc(ach?.how || '')}</small>` : ''}</span></label>`;
      }).join('')}</div>`;
    body.querySelectorAll('input[name=inst]').forEach(r => r.addEventListener('change', async () => {
      const k = r.value; focusSel = `input[name=inst][value=${k}]`; triedInstruments.add(k);
      await engine.loadInstrument(k);
      change(() => { song.instrument = k; }, `${INSTRUMENTS[k].label}. The track is now ${INSTRUMENTS[k].track.toLowerCase()}.`);
      [60, 64, 67].forEach((m, i) => engine.playNote(m, 0.4, engine.ctx.currentTime + i * 0.18, k, 0.8));
      dock.emit('instrument', { id: k });
    }));
  }
  if (focusSel) { body.querySelector(focusSel)?.focus(); focusSel = null; }
  dock.relight();
  if (id === 'platform') {
    body.innerHTML = `<label class="field" for="title">Song name (optional)</label>
      <input id="title" class="text-input" maxlength="30" value="${esc(song.title)}" placeholder="Untitled" style="max-width:520px">
      <p class="small">${song.bars} bars, ${song.melody.length} notes, ${song.bpm} BPM. The ride lasts ${Math.round(S.durationSeconds(song))} seconds.${song.remixOf ? ` Remix of a coaster by ${esc(song.remixOf)}.` : ''}</p>
      <div class="row"><button class="btn primary" id="ride-me">Ride my coaster</button><button class="btn ghost" id="share-me">${existingShare(song) ? 'Copy share link' : 'Get share link'}</button><button class="btn ghost" id="keep-me">Save to My coasters</button><button class="btn ghost" id="new-me">Start a new coaster</button></div>
      <div id="share-box"></div>`;
    $('title').addEventListener('input', e => { song.title = store.cleanText(e.target.value, 30); save(); updateGoals(); });
    $('ride-me').addEventListener('click', () => { dock.emit('ride'); startRide(P.song, { share: false }); });
    $('share-me').addEventListener('click', () => { const url = existingShare(song); if (url) { copyText(url); showShared($('share-box'), url); } else makeShare(); });
    { const url = existingShare(song); if (url) showShared($('share-box'), url); }
    $('keep-me').addEventListener('click', keepCoaster);
    $('new-me').addEventListener('click', () => newCoaster());
  }
  updateGoals(); updateUndo();
}
// ---------- drum kit: make my own ----------
const DRUMS = { kick: 'Kick drum', snare: 'Snare', hat: 'Hi-hat' };
const DRUM_HELP = { kick: 'the big low drum', snare: 'the sharp crack', hat: 'the small ticking cymbal' };
const stepName = st => `beat ${Math.floor(st / 2) + 1}${st % 2 ? ' and' : ''}`;
const DRUM_PRESETS = {
  rock: { label: 'Rock', say: 'kick on 1 and 3, snare on 2 and 4, hi-hat on every half beat.', drums: { kick: [0, 4], snare: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7] } },
  disco: { label: 'Four on the floor', say: 'kick on every beat, snare on 2 and 4, hi-hat between the beats.', drums: { kick: [0, 2, 4, 6], snare: [2, 6], hat: [1, 3, 5, 7] } },
  half: { label: 'Half time', say: 'kick on 1, snare on 3, hi-hat on every beat. It feels slower.', drums: { kick: [0], snare: [4], hat: [0, 2, 4, 6] } },
  clear: { label: 'Clear', say: 'no drums.', drums: { kick: [], snare: [], hat: [] } },
};
function drumGrid(song) {
  const head = Array.from({ length: S.DRUM_STEPS }, (_, st) => `<span class="${st % 2 ? '' : 'on-beat'}" aria-hidden="true">${st % 2 ? '&' : st / 2 + 1}</span>`).join('');
  return `<p class="small">One bar, split into half beats. Turn on where each drum plays; the bar repeats all through your song. Each hit puts a lamp beside the track: red for the kick, yellow for the snare, blue for the hi-hat.</p>
    <div class="toolbar" role="group" aria-label="Drum patterns">${Object.entries(DRUM_PRESETS).map(([k, p]) => `<button class="btn ghost small-btn" data-drumpat="${k}">${p.label}</button>`).join('')}</div>
    <div class="drum-grid"><span></span>${head}
    ${Object.keys(DRUMS).map(kind => `<span class="drum-name drum-${kind}">${DRUMS[kind]}<small>${DRUM_HELP[kind]}</small></span>${Array.from({ length: S.DRUM_STEPS }, (_, st) =>
      `<button class="drum-btn drum-${kind} ${st % 2 ? '' : 'on-beat'}" data-drum="${kind}" data-step="${st}" aria-pressed="${song.drums[kind].includes(st)}" aria-label="${DRUMS[kind]}, ${stepName(st)}"></button>`).join('')}`).join('')}</div>`;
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
  brushLen = beats;
  const n = selectedNote;
  if (!n) { renderStation(); announce(`New notes will last ${lengthWords(beats)}.`); dock.emit('length', { dur: beats, brush: true }); return; }
  change(() => S.setLength(P.song, n, beats), null);
  engine.playNote(n.midi, n.dur * 60 / P.song.bpm); engine.seek(Math.max(0, n.start - 1));
  announce(`${noteName(n.midi)} now lasts ${lengthWords(n.dur)}.`);
  dock.emit('length', { dur: n.dur });
}
// Dragging a note's edge (or Shift + arrow keys on the selected note): any length in half beats; it can cover later notes.
function resizeNote(n, dur) {
  const song = P.song;
  dur = Math.max(0.5, Math.min(dur, S.totalBeats(song) - n.start)); // stretching over later notes covers them (S.setLength trims or removes them)
  selectedNote = n; focusKey = { midi: n.midi, beat: n.start };
  if (dur === n.dur) { renderStation(); return announce(`${noteName(n.midi)} lasts ${lengthWords(n.dur)}.`); }
  change(() => S.setLength(song, n, dur), null);
  engine.playNote(n.midi, n.dur * 60 / song.bpm); engine.seek(Math.max(0, n.start - 1));
  announce(`${noteName(n.midi)} now lasts ${lengthWords(n.dur)}.`);
  dock.emit('length', { dur: n.dur });
}
function removeSelected() {
  const n = selectedNote; if (!n) return;
  change(() => S.removeNote(P.song, n), `Removed ${noteName(n.midi)}. That stretch is now a rest.`);
  selectedNote = null; renderStation(); dock.emit('remove');
}
document.addEventListener('keydown', e => {
  if (screen !== 'station' || station !== 'pitch' || $('dlg').open || isField(e.target)) return;
  const num = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 }[e.code];
  if (num !== undefined) { e.preventDefault(); setLen(LENGTHS[num].beats); }
  if ((e.code === 'Delete' || e.code === 'Backspace') && selectedNote) { e.preventDefault(); removeSelected(); }
  if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selectedNote) { e.preventDefault(); resizeNote(selectedNote, selectedNote.dur + (e.key === 'ArrowRight' ? 0.5 : -0.5)); }
});

function change(fn, msg) {
  undoStack.push(snap()); future = [];
  fn(); afterChange(msg);
}
let waitForEdit = false;
function startOnEdit() { if (!waitForEdit) return; waitForEdit = false; if (!engine.playing) { engine.play(); syncPlayBtn(); } }
function afterChange(msg) {
  abMode = 'after'; // any edit goes back to your current version
  save(); refreshWorldSong(); engine.setSong(P.song); startOnEdit();
  if (S.silentSpans(P.song).length) award('silent-tunnel');
  if ([0, 2, 4, 5, 7, 9, 11].every(pc => P.song.melody.some(n => n.midi % 12 === pc))) award('full-scale');
  if (selectedNote && !P.song.melody.includes(selectedNote)) selectedNote = null;
  if (msg) announce(msg);
  renderStation(); syncAB();
}
// Undo keeps every layer a station can change.
const snap = () => JSON.stringify({ m: P.song.melody, b: P.song.bars, d: P.song.dyn, k: P.song.claps, c: P.song.chords, t: P.song.bpm, v: P.song.voices, i: P.song.instrument, s: P.song.beatSound, dm: P.song.drumMode, dr: P.song.drums });
function restore(state) { const s = JSON.parse(state); engine.retime(); Object.assign(P.song, { melody: s.m, bars: s.b, dyn: s.d, claps: s.k, chords: s.c, bpm: s.t, voices: s.v, instrument: s.i, beatSound: s.s, drumMode: s.dm || 'auto', drums: s.dr || S.defaultDrums() }); selectedNote = null; }
$('st-undo').addEventListener('click', () => { if (!undoStack.length) return; future.push(snap()); restore(undoStack.pop()); afterChange('Undone.'); });
$('st-redo').addEventListener('click', () => { if (!future.length) return; undoStack.push(snap()); restore(future.pop()); afterChange('Redone.'); });
$('st-reset').addEventListener('click', () => dialog('Reset this station?', '<p>Your song goes back to how it was when you came into this station.</p>', [
  { label: 'Cancel' },
  { label: 'Reset', primary: true, run: () => { undoStack.push(snap()); engine.retime(); P.song = S.cloneSong(entrySnapshot); selectedNote = null; afterChange('Station reset.'); } },
]));
function updateUndo() { $('st-undo').disabled = !undoStack.length; $('st-redo').disabled = !future.length; }
function updateGoals() {
  if (!station) return;
  $('station-goals').innerHTML = GOALS[station](P.song).map(([t, ok]) => `<li class="${ok ? 'met' : ''}">${esc(t)}<span class="visually-hidden">${ok ? ', done' : ', not yet'}</span></li>`).join('');
}
function leaveStation() { const st = stationById(station); world.walkS = spot(st); goHub(); }
$('st-leave').addEventListener('click', leaveStation);
$('st-finish').addEventListener('click', () => {
  const st = stationById(station);
  P.stations[station] = { ...(P.stations[station] || {}), done: true }; markDone(station); save();
  if (st.ach) award(st.ach);
  world.walkS = spot(st); goHub();
  const next = nextStation();
  if (next.id === 'platform' && !P.song.rode) {
    if (!veteran()) guideFly(next, [{ say: `Great work on ${st.name}! Your coaster is ready for a test ride. Climb aboard and hear your song.`, shape: 'ticket', actions: [{ label: 'Board the coaster', primary: true, run: boardCoaster }] }]);
    else { walkTo(spot(next)); hubTalk.start([{ say: `Great work on ${st.name}! Your coaster is ready for a test ride. Follow me to the platform.`, shape: 'ticket' }]); }
  }
  else if (!isDone(next.id)) { walkTo(spot(next)); hubTalk.start([{ say: next.num <= 3 && !veteran() ? `Great work on ${st.name}! ${next.name} is open now. Follow me.` : `Great work on ${st.name}! Let's try ${next.name} next, or walk to any station you like.` }]); }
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
// Play from the start, whatever version is showing.
$('cc-restart').addEventListener('click', () => { waitForEdit = false; engine.stop(); engine.play(0); syncPlayBtn(); announce('Playing from the start.'); });

// Before / After: hear and see your coaster as it was when you came into this station, then with your changes.
// Only one version shows at a time; switching morphs the track from one shape into the other.
let abMode = 'after';
const songKey = s => JSON.stringify({ m: s.melody, b: s.bars, d: s.dyn, k: s.claps, c: s.chords, t: s.bpm, v: s.voices, i: s.instrument, s: s.beatSound, dm: s.drumMode, dr: s.drums });
function syncAB() {
  const show = screen === 'station' && station !== 'platform' && !!entrySnapshot && songKey(entrySnapshot) !== songKey(P.song);
  if (!show) abMode = 'after';
  $('cc-ab').hidden = !show;
  $('cc-ab').querySelectorAll('[data-ab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ab === abMode)));
}
function showVersion(mode) {
  if (mode === abMode || !entrySnapshot) return;
  abMode = mode;
  const before = mode === 'before', target = before ? entrySnapshot : P.song;
  world.morphTo(target, before ? P.song : entrySnapshot); engine.setSong(target);
  waitForEdit = false; if (!engine.playing) engine.play();
  syncPlayBtn(); syncAB();
  announce(before ? 'Before: your coaster as it was when you came in.' : 'After: your coaster with your changes.');
}
$('cc-ab').querySelectorAll('[data-ab]').forEach(b => b.addEventListener('click', () => showVersion(b.dataset.ab)));
function syncPlayBtn() { $('cc-play').textContent = engine.playing ? 'Pause' : 'Play'; }

// ---------- sharing ----------
function shareUrl() { return `${location.origin}${location.pathname}#/ride?c=${S.encodeSong(P.song, { n: riderName() })}`; }
// A share link: a short cloud link (#/c/id) that counts rides, or, when the cloud cannot be reached,
// a long link that carries the whole song in it and works anywhere.
async function cloudShareUrl() {
  const enc = S.encodeSong(P.song, { n: riderName() });
  P.shares = P.shares || {};
  let id = P.shares[enc];
  if (!id) {
    id = await Promise.race([cloud.shareCoaster(P.song, riderName()), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 6000))]);
    P.shares = Object.fromEntries([...Object.entries(P.shares), [enc, id]].slice(-20)); save();
  }
  return `${location.origin}${location.pathname}#/c/${id}`;
}
// The link this song already has, if it was shared before (no network needed).
function existingShare(song = P.song) { try { const au = { n: riderName() }, id = P.shares?.[S.encodeSong(song, au)] || P.shares?.[S.encodeSong(S.clampSong(S.cloneSong(song)), au)]; return id ? `${location.origin}${location.pathname}#/c/${id}` : null; } catch { return null; } }
async function copyText(text, field) { try { await navigator.clipboard.writeText(text); toast('Link copied.'); } catch { field?.select(); toast('Press Ctrl+C or Cmd+C to copy.'); } }
// Shows a link that already exists right away, with a Copy button, without asking the cloud again.
function showShared(target, url) {
  target.innerHTML = `<label class="field" for="share-url">Share link</label><input id="share-url" class="text-input" readonly value="${esc(url)}" style="max-width:640px"><div class="row"><button class="btn primary small-btn" id="copy-share">Copy link</button></div><p class="small">You shared this coaster before, so it keeps the same link.</p>`;
  $('copy-share').addEventListener('click', () => copyText(url, $('share-url')));
}
async function makeShare(target = $('share-box')) {
  target.innerHTML = '<p class="small" role="status">Making your share link…</p>';
  let url, cloudLink = true;
  try { url = await cloudShareUrl(); } catch { url = shareUrl(); cloudLink = false; }
  target.innerHTML = `<label class="field" for="share-url">Share link</label><input id="share-url" class="text-input" readonly value="${esc(url)}" style="max-width:640px"><div class="row"><button class="btn primary small-btn" id="copy-share">Copy link</button></div><p class="small">Anyone with this link can ride your coaster. It shows your name or rider code (${esc(riderName())}).${cloudLink ? ' Rides by other people are counted toward the Crowd Pleaser badge.' : ' The cloud could not be reached, so this longer link carries the whole song and rides are not counted.'}</p>`;
  $('copy-share').addEventListener('click', () => copyText(url, $('share-url')));
  $('share-url').focus(); $('share-url').select();
  award('first-share'); updateGoals(); dock.emit('share');
}
function keepCoaster() {
  if (P.song.saved && P.coasters.some(c => c.saved === P.song.saved)) { save(); return toast(`“${P.song.title || 'Untitled'}” is in My coasters, and your changes are kept there.`); }
  const copy = S.cloneSong(P.song); copy.saved = new Date().toISOString(); P.song.saved = copy.saved;
  P.coasters = [copy, ...P.coasters].slice(0, 10); save();
  toast(`Saved “${copy.title || 'Untitled'}” to My coasters (${P.coasters.length} of 10).`);
  P.savedCount = (P.savedCount || 0) + 1; save();
  if (P.savedCount >= 2) award('second-song');
  if (P.savedCount >= 3) award('night-owl');
}

// Fly to the entrance of the coaster you are building, looking into its area.
function landAtEntrance() {
  world.flight = null; world.hubView.pan.set(0, 0, 0); world.hubView.yaw = 0;
  world.walkTarget = 0; world.fly(0, () => { world.walkTarget = null; lastNear = undefined; hubTick(true); }, world.entrancePoint(-1));
}
// ---------- a new coaster ----------
// Keeps your rider, badges and unlocks; only the song starts again. Every station stays open.
const isSaved = song => P.coasters.some(c => S.encodeSong(c) === S.encodeSong(song));
function newCoaster() {
  const cur = P.song, unsaved = cur.melody.length > 0 && !isSaved(cur);
  const envs = Object.entries(ENVIRONMENTS).map(([id, e]) => `<label class="mini-choice"><input type="radio" name="nc-env" value="${id}" ${cur.env === id ? 'checked' : ''} ${envLocked(e) ? 'disabled' : ''}><span>${esc(e.label)}${envLocked(e) ? ' (locked)' : ''}</span></label>`).join('');
  const copies = P.coasters.length ? `<label class="choice"><input type="radio" name="nc-start" value="copy"><span>Start from one of My coasters<small>A copy, so the saved one stays as it is.</small></span></label>
    <label class="field" for="nc-copy">Coaster to copy</label><select id="nc-copy" class="text-input">${P.coasters.map((c, i) => `<option value="${i}">${esc(c.title || 'Untitled')} (${c.melody.length} notes)</option>`).join('')}</select>` : '';
  dialog('Start a new coaster', `<p>Your rider, badges and unlocked instruments stay. The new song goes through the same stations, and every station is already open.</p>
    ${unsaved ? `<label class="switch"><input type="checkbox" id="nc-save" checked> Save “${esc(cur.title || 'Untitled')}” to My coasters first</label><p class="small">It is not in My coasters yet, so it would be lost otherwise.</p>` : ''}
    <fieldset><legend>How do you want to start?</legend><div class="big-choice">
      <label class="choice"><input type="radio" name="nc-start" value="scratch" checked><span>Start from scratch<small>An empty, flat track. You place every note.</small></span></label>
      <label class="choice"><input type="radio" name="nc-start" value="demo"><span>Load the demo song “Meadow Steps”<small>A finished 8-bar tune you can change at every station.</small></span></label>
      ${copies}</div></fieldset>
    <fieldset class="inline-choice"><legend>Where it runs</legend>${envs}</fieldset>`, [
    { label: 'Cancel' },
    { label: 'Start building', primary: true, run: () => {
      if (unsaved && $('nc-save')?.checked) keepCoaster();
      const how = document.querySelector('input[name=nc-start]:checked')?.value || 'scratch';
      const env = document.querySelector('input[name=nc-env]:checked')?.value || 'meadow';
      const song = how === 'demo' ? S.demoSong() : how === 'copy' ? S.clampSong(S.cloneSong(P.coasters[+$('nc-copy').value])) : S.emptySong();
      if (how === 'copy') delete song.saved;
      song.progress = {}; song.rode = false; delete song.plot;
      song.env = env; P.env = env; P.song = song;
      undoStack = []; future = []; selectedNote = null;
      world.clearExit(); world.seated = false; world.walkTarget = null;
      save(); goHub(); landAtEntrance();
      toast(how === 'scratch' ? 'New coaster started. The track is flat: begin at Notes.' : 'New coaster started. Change it at any station.');
    } },
  ]);
  // Picking a coaster in the list also chooses that starting point.
  $('nc-copy')?.addEventListener('change', () => { document.querySelector('input[name=nc-start][value=copy]').checked = true; });
}

// ---------- ride ----------
function startRide(song, { share, author, cloudId }) {
  rideCtx = { song, share, author, cloudId }; world.clearExit(); world.carAt = null;
  if (share) world.setLook(P.created ? P.look : undefined);
  refreshWorldSong(song, !!share); engine.stop(); engine.setSong(song); engine.loop = false; engine.onEnd = endRide;
  world.mode = P.settings.reducedMotion ? 'side' : 'ride';
  show('ride', share ? 'share' : 'ride'); document.body.classList.add('mode-ride');
  $('ride-sign').hidden = !share; $('ride-play').hidden = !share;
  $('ride-title').textContent = song.title || 'Untitled';
  $('ride-by').textContent = share ? `Made by ${author?.n || 'a Tuneland rider'}${song.remixOf ? `, remixing a coaster by ${song.remixOf}` : ''}` : '';
  syncRideView();
  if (share) { $('ride-play').focus(); $('ride-pause').disabled = true; }
  else { $('ride-pause').disabled = false; engine.play(0); $('ride-pause').focus(); }
}
$('ride-play').addEventListener('click', async () => {
  try { await engine.unlock(); } catch { /* muted */ }
  $('ride-play').hidden = true; $('ride-sign').hidden = true; $('ride-pause').disabled = false;
  if (rideCtx.cloudId && !rideCtx.counted) { rideCtx.counted = true; cloud.countRide(rideCtx.cloudId); }
  await engine.play(0); $('ride-pause').focus();
});
$('ride-pause').addEventListener('click', () => { if (engine.playing) engine.pause(); else engine.play(); $('ride-pause').textContent = engine.playing ? 'Pause' : 'Resume'; });
$('ride-restart').addEventListener('click', () => { world.clearExit(); engine.stop(); engine.play(0); $('ride-pause').textContent = 'Pause'; $('ride-pause').disabled = false; $('ride-play').hidden = true; $('ride-sign').hidden = true; });
$('ride-view').addEventListener('click', () => { world.mode = world.mode === 'ride' ? 'side' : 'ride'; syncRideView(); });
function syncRideView() { $('ride-view').textContent = world.mode === 'ride' ? 'Side view' : 'Ride view'; }
$('ride-exit').addEventListener('click', () => { world.clearExit(); engine.stop(); if (rideCtx.share) buildYourOwn(); else backToPark(); });

// A picture of the song: the track profile drawn from the notes, plus four readings.
// What changed between two rides of the same coaster, in plain words (shown after a ride).
const RIDE_FIELDS = ['bars', 'bpm', 'instrument', 'env', 'melody', 'dyn', 'claps', 'chords', 'voices', 'beatSound', 'drumMode', 'drums'];
const rideCopy = song => S.cloneSong(Object.fromEntries(RIDE_FIELDS.map(k => [k, song[k]])));
function songChanges(a, b) {
  const out = [], bars = xs => (xs.length > 1 ? 'bars ' : 'bar ') + xs.map(x => x + 1).join(', ');
  const diffBars = (x, y) => Array.from({ length: Math.min(x.length, y.length) }, (_, i) => i).filter(i => x[i] !== y[i]);
  if (a.bars !== b.bars) out.push(`Song length: ${a.bars} → ${b.bars} bars.`);
  const key = n => `${n.start}:${n.dur}:${n.midi}`, ka = new Set(a.melody.map(key)), kb = new Set(b.melody.map(key));
  const changed = Math.max(b.melody.filter(n => !ka.has(key(n))).length, a.melody.filter(n => !kb.has(key(n))).length);
  if (changed) out.push(`Notes: ${changed} note${changed > 1 ? 's' : ''} changed${a.melody.length !== b.melody.length ? ` (${a.melody.length} → ${b.melody.length} notes)` : ''}, so the track has a new shape.`);
  if (a.bpm !== b.bpm) out.push(`Fast & Slow: ${a.bpm} → ${b.bpm} BPM, ${b.bpm > a.bpm ? 'faster' : 'slower'}.`);
  const dd = diffBars(a.dyn, b.dyn);
  if (dd.length) out.push(dd.length <= 3 ? `Loud & Soft: ${dd.map(i => `bar ${i + 1} ${DYNAMICS[a.dyn[i]].name.toLowerCase()} → ${DYNAMICS[b.dyn[i]].name.toLowerCase()}`).join(', ')}.` : `Loud & Soft: ${dd.length} bars changed.`);
  if (a.beatSound !== b.beatSound) out.push(`Beat: ${a.beatSound === 'drums' ? 'drum kit' : 'claps'} → ${b.beatSound === 'drums' ? 'drum kit' : 'claps'}.`);
  else if (JSON.stringify(a.claps) !== JSON.stringify(b.claps)) out.push(`Beat: ${a.claps.length} → ${b.claps.length} claps.`);
  else if (a.drumMode !== b.drumMode || JSON.stringify(a.drums) !== JSON.stringify(b.drums)) out.push('Beat: a new drum pattern.');
  const cd = diffBars(a.chords, b.chords), cn = c => c || 'none';
  if (cd.length) out.push(cd.length <= 3 ? `Chords: ${cd.map(i => `bar ${i + 1} ${cn(a.chords[i])} → ${cn(b.chords[i])}`).join(', ')}.` : `Chords: ${cd.length} bars changed (${bars(cd.slice(0, 3))}…).`);
  for (const v of VOICE_IDS) {
    const x = a.voices?.[v] || '', y = b.voices?.[v] || '';
    if (x !== y) out.push(`Voices: ${VOICES[v].label.toLowerCase()} ${!x ? 'added' : !y ? 'removed' : 'changed'}.`);
  }
  if (a.instrument !== b.instrument) out.push(`Timbre: ${INSTRUMENTS[a.instrument]?.label || a.instrument} → ${INSTRUMENTS[b.instrument]?.label || b.instrument}.`);
  return out;
}
function songPicture(song, prev) {
  const W = 600, H = 190, padL = 44, padR = 14, padT = 16, padB = 30;
  const len = S.totalBeats(song), lo = SCALE[0], hi = SCALE.at(-1);
  const X = b => padL + (b / len) * (W - padL - padR);
  const Y = m => padT + (1 - (m - lo) / (hi - lo)) * (H - padT - padB);
  const yOfHeight = h => { const m = (h - 3) / 0.42 + 60; return Y(m); };
  let path = '';
  for (let b = 0; b <= len; b += 0.125) path += `${b ? 'L' : 'M'}${X(b).toFixed(1)} ${yOfHeight(heightAt(song, Math.min(b, len - 0.001))).toFixed(1)}`;
  let oldPath = '';
  if (prev && prev.bars === song.bars && JSON.stringify(prev.melody) !== JSON.stringify(song.melody)) for (let b = 0; b <= len; b += 0.125) oldPath += `${b ? 'L' : 'M'}${X(b).toFixed(1)} ${yOfHeight(heightAt(prev, Math.min(b, len - 0.001))).toFixed(1)}`;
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
  return `<div class="chart-head"><button type="button" class="btn ghost small-btn" id="dlg-play" aria-pressed="false">Play song</button><button type="button" class="btn ghost small-btn" id="dlg-download">Download</button><span class="small" id="dlg-play-time" aria-hidden="true"></span></div>
    <svg class="summary-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your song as a track: ${esc(describeSong(song))}" data-x0="${padL}" data-x1="${W - padR}" data-len="${len}">
    ${bars}${yLabels}${xLabels}
    ${oldPath ? `<path d="${oldPath}" fill="none" stroke="#E27A22" stroke-width="2.5" stroke-dasharray="7 5"/>` : ''}
    <path d="${path}" fill="none" stroke="#1B1540" stroke-width="2.5" stroke-dasharray="1 0" opacity=".35"/>
    ${notes}<line class="playhead" x1="${padL}" x2="${padL}" y1="${padT - 6}" y2="${H - padB + 4}" stroke="#1B91F8" stroke-width="3" stroke-linecap="round" visibility="hidden"/></svg>
    ${oldPath ? '<div class="chart-key" aria-hidden="true"><span><i></i>Track now</span><span><i class="old"></i>Track on your last ride</span></div>' : ''}
    <div class="stat-row">${stats.map(([l, v, icon]) => `<div class="stat"><svg viewBox="0 0 28 28" aria-hidden="true">${icon}</svg><b>${v}</b><span>${l}</span></div>`).join('')}</div>`;
}
// The end-of-ride chart can play the finished song; a line runs across the chart with the music.
let chartPlay = null;
function wireChartPlayer(song) {
  const btn = $('dlg-play'), svg = document.querySelector('#dlg .summary-chart'); if (!btn || !svg) return;
  const line = svg.querySelector('.playhead'), x0 = +svg.dataset.x0, x1 = +svg.dataset.x1, len = +svg.dataset.len;
  const fmt = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const total = len * 60 / song.bpm;
  const draw = b => { const x = x0 + (Math.min(b, len) / len) * (x1 - x0); line.setAttribute('x1', x); line.setAttribute('x2', x); $('dlg-play-time').textContent = `${fmt(b * 60 / song.bpm)} / ${fmt(total)}`; };
  const stop = (atEnd) => {
    if (!chartPlay) return;
    cancelAnimationFrame(chartPlay.raf); engine.onEnd = chartPlay.onEnd; engine.loop = chartPlay.loop; chartPlay = null;
    if (!atEnd) engine.stop();
    btn.textContent = 'Play song'; btn.setAttribute('aria-pressed', 'false');
    if (atEnd) { draw(len); announce('The song finished.'); }
  };
  btn.addEventListener('click', async () => {
    if (chartPlay) return stop(false);
    chartPlay = { onEnd: engine.onEnd, loop: engine.loop, raf: 0 };
    engine.setSong(song); engine.loop = false; engine.onEnd = () => stop(true);
    btn.textContent = 'Stop'; btn.setAttribute('aria-pressed', 'true'); line.setAttribute('visibility', 'visible'); draw(0);
    await engine.play(0);
    const tick = () => { if (!chartPlay) return; draw(engine.beat()); chartPlay.raf = requestAnimationFrame(tick); };
    tick();
  });
  $('dlg').addEventListener('close', () => stop(false), { once: true });
  // Download: the whole song made into a WAV file, named after the song.
  const dl = $('dlg-download');
  dl?.addEventListener('click', async () => {
    dl.disabled = true; dl.textContent = 'Preparing…';
    try {
      const blob = await engine.renderWav(song);
      const a = document.createElement('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = `${(song.title || 'Untitled').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'song'}.wav`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      announce('Your song is downloading.');
    } catch { toast('The song could not be made into a file. Try again.'); }
    dl.disabled = false; dl.textContent = 'Download';
  });
}
// The music is over: the car rolls onto the exit platform, you step out, and then the summary opens.
function endRide() {
  $('ride-pause').textContent = 'Pause'; $('ride-pause').disabled = true;
  announce('The ride is over. The car rolls into the exit platform.');
  world.arrive(() => { if (screen === 'ride') rideSummary(); });
}
function rideAgain() { world.clearExit(); $('ride-pause').disabled = false; $('ride-pause').textContent = 'Pause'; engine.stop(); engine.play(0); }
function rideSummary() {
  if (rideCtx.share) return buildYourOwn();
  // Compare with the last ride of this coaster, then remember this one for next time.
  const prev = P.song.lastRide?.melody ? P.song.lastRide : null, changes = prev ? songChanges(prev, P.song) : [];
  P.song.lastRide = rideCopy(P.song);
  const diffHtml = !prev ? '' : changes.length
    ? `<div class="ride-diff"><h3>Since your last ride</h3><ul>${changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>`
    : '<p class="small ride-diff">Nothing changed since your last ride. Change something at a station, then ride again to hear the difference.</p>';
  const first = !P.song.rode, tutorial = !veteran();
  P.stations.platform = { ...(P.stations.platform || {}), rode: true, done: true }; P.song.rode = true; markDone('platform'); save(); award('first-ride');
  if (tutorial) return tutorialSummary();
  if (first) toast('Test ride done! Every station of this coaster is open now. Visit them in any order.');
  // After the ride: name it, share it, keep it.
  dialog('That was your song!', `<label class="field" for="song-title">Name your song (optional)</label>
    <input id="song-title" class="text-input" maxlength="30" value="${esc(P.song.title)}" placeholder="Untitled">` + songPicture(P.song, prev) + diffHtml + `<p class="small">Each colored bar is a note: its height is the pitch, its length is how long it lasts. The grey line is the track you just rode. Press Play song to hear it again while a blue line follows the music, or Download to keep it as a sound file.</p>
    <div id="dlg-share"></div>`, [
    { label: 'Ride again', run: rideAgain },
    { label: 'Back to the park', run: backToPark },
    { label: 'Start a new coaster', run: () => newCoaster() },
    { label: 'Save to My coasters', keepOpen: true, run: (btn) => { keepCoaster(); btn.disabled = true; btn.textContent = 'Saved'; } },
    existingShare() ? { label: 'Copy share link', primary: true, keepOpen: true, run: () => copyText(existingShare(), $('share-url')) }
      : { label: 'Share coaster', primary: true, keepOpen: true, run: (btn) => { makeShare($('dlg-share')); btn.textContent = 'Link ready'; btn.disabled = true; } },
  ]);
  if (existingShare()) showShared($('dlg-share'), existingShare());
  $('song-title').addEventListener('input', e => { P.song.title = store.cleanText(e.target.value, 30); save(); });
  wireChartPlayer(P.song);
}
// The very first test ride: just the song picture and one way on, to Beat with the guide.
function tutorialSummary() {
  let gone = false;
  const go = () => {
    if (gone) return; gone = true;
    // Take off from the exit platform, where the ride just left you.
    world.clearExit(); engine.stop(); world.seated = false; world.carAt = 0; world.fromExit(); goHub();
    const beat = stationById('beat');
    guideFly(beat, [
      { say: 'This is Beat. It adds a steady clap under your melody. Every station is open now: Beat, Chords, Voices and Timbre are new elements to play with, and you can go back to Notes, Fast & Slow and Loud & Soft too. Explore them in any order, change anything you like, then ride again to hear it.', actions: [{ label: 'Enter Beat', primary: true, run: () => openStation('beat') }, { label: 'Explore on my own', run: () => { $('bubble').hidden = true; } }] },
    ]);
  };
  const d = dialog('That was your song!', songPicture(P.song) + `<p class="small">Each colored bar is a note: its height is the pitch, its length is how long it lasts. The grey line is the track you just rode. Press Play song to hear it again while a blue line follows the music.</p>`, [
    { label: 'Next', primary: true, run: go },
  ]);
  d.addEventListener('close', () => setTimeout(go, 0), { once: true });
  wireChartPlayer(P.song);
}
function buildYourOwn() {
  const { song, author } = rideCtx;
  dialog('Build your own coaster', songPicture(song) + `<p>Every hill, flat stretch and tree on that ride came from the music in “${esc(song.title || 'Untitled')}”. In Tuneland you build a song one station at a time, and it becomes your own coaster.</p>`, [
    { label: 'Ride again', run: rideAgain },
    { label: 'Remix this coaster', run: () => { pendingRemix = { song, author }; leaveShare(); } },
    { label: 'Start my own', primary: true, run: () => { pendingRemix = null; leaveShare(); } },
  ]);
  wireChartPlayer(song);
}
function leaveShare() {
  window.history.replaceState(null, '', location.pathname);
  engine.stop();
  // Off the exit platform and back to the park entrance, at the first stop.
  world.clearExit(); world.seated = false; world.boarding = null; world.carAt = 0; world.walkTarget = null; world.walkS = spot(STATIONS[0]);
  if (P.created && pendingRemix) { P.song = S.cloneSong(pendingRemix.song); P.song.remixOf = pendingRemix.author?.n || 'a friend'; if (envLocked(ENVIRONMENTS[P.song.env] || {})) P.song.env = 'meadow'; P.stations = {}; pendingRemix = null; save(); award('remixer'); return goHub(); }
  if (P.created) return goHub();
  startSetup();
}

// ---------- badges: their own place ----------
const BADGE_ICON = {
  'first-ticket': '<rect x="10" y="18" width="44" height="28" rx="5" fill="#FFD23A" stroke="#1B1540" stroke-width="3"/><path d="M20 28h24M20 36h16" stroke="#1B1540" stroke-width="3"/>',
  'station-pitch': '<rect x="8" y="38" width="14" height="16" fill="#E4505D" stroke="#1B1540" stroke-width="3"/><rect x="25" y="26" width="14" height="28" fill="#E4505D" stroke="#1B1540" stroke-width="3"/><rect x="42" y="12" width="14" height="42" fill="#E4505D" stroke="#1B1540" stroke-width="3"/>',
  'station-tempo': '<path d="M20 54L28 10h8l8 44z" fill="#4B78DB" stroke="#1B1540" stroke-width="3"/><path d="M32 42l12-20" stroke="#1B1540" stroke-width="3"/>',
  'station-dynamics': '<rect x="8" y="40" width="10" height="14" fill="#B05CC8" stroke="#1B1540" stroke-width="3"/><rect x="27" y="28" width="10" height="26" fill="#B05CC8" stroke="#1B1540" stroke-width="3"/><rect x="46" y="12" width="10" height="42" fill="#B05CC8" stroke="#1B1540" stroke-width="3"/>',
  'station-beat': [0, 1, 2, 3].map(i => `<rect x="${6 + i * 14}" y="${i % 2 ? 30 : 18}" width="10" height="${i % 2 ? 20 : 32}" fill="${i % 2 ? '#FFFDF6' : '#FFD23A'}" stroke="#1B1540" stroke-width="3"/>`).join(''),
  'station-chords': ['#E4505D', '#E8B923', '#2FA37A'].map((c, i) => `<rect x="12" y="${12 + i * 14}" width="40" height="11" rx="3" fill="${c}" stroke="#1B1540" stroke-width="3"/>`).join(''),
  'silent-tunnel': '<path d="M8 54V30a24 24 0 0 1 48 0v24h-12V32a12 12 0 0 0-24 0v22z" fill="#8C7FC0" stroke="#1B1540" stroke-width="3"/>',
  'into-the-blue': '<circle cx="32" cy="32" r="20" fill="#9FB4FF" stroke="#1B1540" stroke-width="3"/><path d="M22 36q10 8 20 0" fill="none" stroke="#1B1540" stroke-width="3"/>',
  'all-five': ['#E4505D', '#F08A2C', '#E8B923', '#2FA37A', '#4B78DB'].map((c, i) => `<rect x="${6 + i * 11}" y="${18 + (i % 2) * 10}" width="9" height="22" fill="${c}" stroke="#1B1540" stroke-width="2"/>`).join(''),
  'first-ride': '<path d="M4 46c10 0 10-26 22-26s12 26 34 26" fill="none" stroke="#1B1540" stroke-width="4"/><rect x="20" y="10" width="16" height="10" rx="2" fill="#1F63F2" stroke="#1B1540" stroke-width="3"/>',
  'station-voices': '<path d="M4 50h56" stroke="#7A5232" stroke-width="6"/><path d="M4 34c12-10 20 10 30 0s18-10 26 0" fill="none" stroke="#E36FA8" stroke-width="5"/><path d="M4 26c12-8 20 8 30 0s18-8 26 0" fill="none" stroke="#1E9AAE" stroke-width="4"/><path d="M4 18h56" stroke="#1B1540" stroke-width="4"/>',
  'station-timbre': '<rect x="8" y="14" width="10" height="36" fill="#C8925A" stroke="#1B1540" stroke-width="3"/><rect x="27" y="20" width="10" height="30" fill="#A0522D" stroke="#1B1540" stroke-width="3"/><rect x="46" y="10" width="10" height="44" rx="5" fill="#BFE6FF" stroke="#1B1540" stroke-width="3"/>',
  'second-song': '<path d="M14 54L30 8M30 8c14 6 20 20 20 46" fill="none" stroke="#C99A2E" stroke-width="4"/>' + [0, 1, 2, 3].map(i => `<path d="M${22 + i * 6} ${30 - i * 4}V54" stroke="#F2D27A" stroke-width="2"/>`).join(''),
  'night-owl': '<rect x="6" y="6" width="52" height="52" rx="8" fill="#2B2275" stroke="#1B1540" stroke-width="3"/><path d="M40 16a12 12 0 1 0 8 22a14 14 0 0 1-8-22z" fill="#FFD23A"/><circle cx="18" cy="20" r="2" fill="#fff"/><circle cx="26" cy="44" r="2" fill="#fff"/>',
  'full-scale': ['#E4505D', '#F08A2C', '#E8B923', '#9B6BD6', '#2FA37A', '#4B78DB', '#7D8799'].map((c, i) => `<rect x="${4 + i * 8}" y="${44 - i * 5}" width="7" height="${10 + i * 5}" fill="${c}" stroke="#1B1540" stroke-width="2"/>`).join(''),
  'remixer': '<path d="M14 24a18 18 0 0 1 32-6M50 40a18 18 0 0 1-32 6" fill="none" stroke="#1B1540" stroke-width="4"/><path d="M46 8v10H36M18 56V46h10" fill="none" stroke="#D9488F" stroke-width="4"/>',
  'crowd-pleaser': '<path d="M32 6l7 15 16 2-12 11 3 16-14-8-14 8 3-16L9 23l16-2z" fill="#E8B923" stroke="#1B1540" stroke-width="3"/><circle cx="32" cy="30" r="5" fill="#E4505D"/>',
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
  // One row per coaster: the one you are building first, then the rest of My coasters. Each can be renamed and moved.
  const envSelect = (id, cur, label) => `<select id="${id}" class="env-select">${Object.entries(ENVIRONMENTS).map(([k, e]) => `<option value="${k}" ${cur === k ? 'selected' : ''} ${envLocked(e) && cur !== k ? 'disabled' : ''}>${esc(e.label)}${envLocked(e) ? ' (locked: save three coasters)' : ''}</option>`).join('')}</select>`;
  const row = (c, key, now) => `<li class="coaster-row${now ? ' now' : ''}" data-key="${key}">
      <div class="coaster-edit"><div><label class="field" for="cn-${key}">Name</label><input id="cn-${key}" class="text-input" maxlength="30" value="${esc(c.title || '')}" placeholder="Untitled"></div>
      <div><label class="field" for="ce-${key}">Environment</label>${envSelect('ce-' + key, c.env || 'meadow', c.title || 'Untitled')}</div></div>
      <p class="small">${now ? '<b>Building now.</b> ' : ''}${c.bars} bars, ${c.melody.length} notes, ${c.bpm} BPM${now && !c.saved ? '. Not in My coasters yet.' : ''}</p>
      <div class="row">${now ? '' : `<button class="btn ghost small-btn" data-load="${key}">Load</button>`}${existingShare(c) ? `<button class="btn ghost small-btn" data-copy="${esc(existingShare(c))}">Copy link</button>` : ''}${now && !c.saved ? '<button class="btn ghost small-btn" id="menu-keep">Save to My coasters</button>' : ''}${c.saved && P.coasters.some(x => x.saved === c.saved) ? `<button class="btn ghost small-btn" data-del="${P.coasters.findIndex(x => x.saved === c.saved)}">Delete</button>` : (!now ? `<button class="btn ghost small-btn" data-del="${key}">Delete</button>` : '')}</div></li>`;
  const rest = P.coasters.map((c, i) => ({ c, i })).filter(({ c }) => !(P.song.saved && c.saved === P.song.saved));
  const d = dialog('Menu', `
    <section class="menu-block" aria-labelledby="mb-1"><h3 id="mb-1">Sound and motion</h3>
    <label class="switch"><input type="checkbox" id="set-mute" ${P.settings.muted ? 'checked' : ''}> Mute sound</label>
    <label class="switch"><input type="checkbox" id="set-rm" ${P.settings.reducedMotion ? 'checked' : ''}> Reduce motion (rides use the side view)</label>
    <div class="level-row"><label class="field" for="set-music-vol">Park music volume</label><input id="set-music-vol" type="range" min="0" max="100" step="5" value="${parkLevel('musicVol')}" aria-valuetext="${parkLevel('musicVol')} percent"><output id="set-music-out" for="set-music-vol">${parkLevel('musicVol')}%</output></div>
    <div class="level-row"><label class="field" for="set-crowd-vol">Crowd sounds volume (screams and cheers from the rides)</label><input id="set-crowd-vol" type="range" min="0" max="100" step="5" value="${parkLevel('crowdVol')}" aria-valuetext="${parkLevel('crowdVol')} percent"><output id="set-crowd-out" for="set-crowd-vol">${parkLevel('crowdVol')}%</output></div>
    <p class="small">Park sounds play in the park and stop while your own song plays. Set a slider to 0 to turn it off.</p></section>
    <section class="menu-block" aria-labelledby="mb-2"><h3 id="mb-2">My coasters</h3>
    <ul class="list coaster-list">${row(P.song, 'now', true)}${rest.map(({ c, i }) => row(c, i, false)).join('')}</ul>
    <div class="row"><button class="btn primary small-btn" id="menu-new">Start a new coaster</button></div></section>
    <section class="menu-block" aria-labelledby="mb-3"><h3 id="mb-3">Save code</h3><p class="small">Your progress is saved in this browser. Copy this code to keep a backup or move to another device.</p>
    <textarea id="code-out" class="code-box" readonly aria-label="Your save code">${esc(store.saveCode(P))}</textarea>
    <div class="row"><button class="btn ghost small-btn" id="code-copy">Copy save code</button></div>
    <label class="field" for="code-in">Restore from a save code</label><textarea id="code-in" class="code-box"></textarea>
    <div class="row"><button class="btn ghost small-btn" id="code-load">Restore</button><button class="btn ghost small-btn" id="start-over">Start over</button></div></section>`,
  [{ label: 'Close', primary: true }]);
  // Rename and move: the coaster you are building, or one in My coasters.
  const target = key => key === 'now' ? P.song : P.coasters[+key];
  const redraw = () => { if (screen === 'hub') { refreshWorldSong(); lastNear = undefined; } };
  d.querySelectorAll('.coaster-row').forEach(li => {
    const key = li.dataset.key;
    $('cn-' + key).addEventListener('input', e => { target(key).title = store.cleanText(e.target.value, 30); save(); });
    $('cn-' + key).addEventListener('change', redraw);
    $('ce-' + key).addEventListener('change', e => {
      const c = target(key), env = e.target.value; c.env = env;
      if (key === 'now') { P.env = env; if (station) engine.setSong(P.song); }
      save(); redraw(); toast(`“${c.title || 'Untitled'}” now runs in: ${ENVIRONMENTS[env].label}.`);
    });
  });
  $('menu-keep')?.addEventListener('click', () => { keepCoaster(); d.close(); openMenu(); });
  $('set-rm').addEventListener('change', e => { P.settings.reducedMotion = e.target.checked; world.reducedMotion = e.target.checked; document.body.classList.toggle('reduced-motion', e.target.checked); if (e.target.checked && world.mode === 'ride') { world.mode = 'side'; syncViewBtn(); } save(); });
  $('set-mute').addEventListener('change', e => { P.settings.muted = e.target.checked; engine.setMuted(e.target.checked); syncSoundBtn(); save(); });
  for (const [id, key] of [['set-music', 'musicVol'], ['set-crowd', 'crowdVol']]) {
    $(id + '-vol').addEventListener('input', e => { const v = +e.target.value; P.settings[key] = v; $(id + '-out').textContent = v + '%'; e.target.setAttribute('aria-valuetext', v + ' percent'); syncMusic(); });
    $(id + '-vol').addEventListener('change', () => save());
  }
  d.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', () => copyText(b.dataset.copy)));
  $('menu-new').addEventListener('click', () => newCoaster());
  $('code-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('code-out').value); toast('Save code copied.'); } catch { $('code-out').select(); } });
  $('code-load').addEventListener('click', () => { try { P = store.restoreCode($('code-in').value); save(); d.close(); toast('Progress restored.'); goHub(); } catch (err) { toast(err.message || 'That code did not work.'); } });
  $('start-over').addEventListener('click', () => dialog('Start over?', '<p>This clears your rider, song and badges in this browser. Copy your save code first if you want to keep them.</p>', [
    { label: 'Cancel' }, { label: 'Start over', primary: true, run: () => { P = store.freshProfile(); save(); startSetup(); } }]));
  d.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', () => { P.song = S.clampSong(S.cloneSong(P.coasters[+b.dataset.load])); save(); d.close(); toast('Coaster loaded.'); goHub(); landAtEntrance(); }));
  d.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    const gone = P.coasters.splice(+b.dataset.del, 1)[0];
    if (gone?.saved && P.song.saved === gone.saved) delete P.song.saved; // the coaster you are building stays, unsaved
    save(); if (screen === 'hub') { refreshWorldSong(); lastNear = undefined; } d.close(); openMenu();
  }));
}
$('btn-sound').addEventListener('click', () => { P.settings.muted = !P.settings.muted; engine.setMuted(P.settings.muted); syncSoundBtn(); save(); });
function syncSoundBtn() { const b = $('btn-sound'); b.setAttribute('aria-pressed', String(P.settings.muted)); b.querySelector('.visually-hidden').textContent = P.settings.muted ? 'Sound is off. Turn sound on' : 'Mute sound'; }
$('brand').addEventListener('click', e => { e.preventDefault(); if (screen === 'station') leaveStation(); });

document.addEventListener('visibilitychange', () => { if (document.hidden && engine.playing) { engine.pause(); syncPlayBtn(); if (screen === 'ride') $('ride-pause').textContent = 'Resume'; } });
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/ride?c=')) route(); });


// ---------- wardrobe: change clothes and dress up the guide, any time ----------
$('btn-wardrobe').addEventListener('click', openWardrobe);
function openWardrobe() {
  P.look = { ...defaultLook(), ...P.look }; P.guide = { ...defaultGuide(), ...(P.guide || {}) };
  const gr = (name, legend, list, cur, fmt) => radios(name, legend, list, cur, fmt).replace(/name="(\w+)"/g, 'name="w-$1"');
  const d = dialog('Wardrobe', `<div class="wardrobe">
    <div class="wd-stage"><canvas id="wd-preview" class="wardrobe-preview" role="img" aria-label="Your rider and your guide, as they look now"></canvas>
      <p class="small" id="wd-caption" aria-hidden="true">Changes show here right away.</p></div>
    <div class="wd-options">
    <h3>Your rider</h3>
    ${gr('top', 'Outfit', AVATAR_OPTIONS.top, P.look.top)}
    ${gr('shirt', 'Outfit colour', AVATAR_OPTIONS.shirt, P.look.shirt, sw)}
    ${gr('pants', 'Trousers', AVATAR_OPTIONS.pants, P.look.pants, sw)}
    ${gr('hair', 'Hair', AVATAR_OPTIONS.hair, P.look.hair)}
    ${gr('hairColor', 'Hair colour', AVATAR_OPTIONS.hairColor, P.look.hairColor, sw)}
    ${gr('skin', 'Skin', AVATAR_OPTIONS.skin, P.look.skin, sw)}
    ${gr('hat', 'Hat', AVATAR_OPTIONS.hat, P.look.hat)}
    ${gr('extra', 'Extra', AVATAR_OPTIONS.extra, P.look.extra)}
    <h3>Your guide</h3>
    <label class="field" for="g-name">Guide's name (optional)</label>
    <input id="g-name" class="text-input" maxlength="16" value="${esc(P.guide.name || '')}" placeholder="Your guide">
    ${radios('g-color', 'Colour', GUIDE_OPTIONS.color, P.guide.color, sw)}
    ${radios('g-eyes', 'Eyes', GUIDE_OPTIONS.eyes, P.guide.eyes)}
    ${radios('g-topper', 'On top', GUIDE_OPTIONS.topper, P.guide.topper)}</div></div>`, [{ label: 'Done', primary: true }]);
  d.classList.add('wide');
  const pv = wardrobePreview($('wd-preview'));
  d.querySelectorAll('input[name^="w-"]').forEach(r => r.addEventListener('change', () => { P.look[r.name.slice(2)] = r.value; world.setLook(P.look); pv.refresh(); save(); }));
  d.querySelectorAll('input[name^="g-"]').forEach(r => r.addEventListener('change', () => { P.guide[r.name.slice(2)] = r.value; world.setGuide(P.guide); pv.refresh(); save(); }));
  $('g-name').addEventListener('input', e => { P.guide.name = store.cleanText(e.target.value, 16); save(); });
  d.addEventListener('close', () => { pv.dispose(); d.classList.remove('wide'); }, { once: true });
}
// A small turntable of your rider and your guide inside the Wardrobe.
function wardrobePreview(canvas) {
  const THREE = world.THREE, r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const w = canvas.clientWidth || 400, h = canvas.clientHeight || 420;
  r.setPixelRatio(Math.min(2, devicePixelRatio)); r.setSize(w, h, false);
  const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff, 0x8c7fc0, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 5, 6); scene.add(sun);
  // Fit both characters whatever the canvas shape: tall on wide screens, short and wide on phones.
  const aspect = w / h, cam = new THREE.PerspectiveCamera(30, aspect, 0.1, 50), dist = Math.max(4.6, 1.75 / (Math.tan(Math.PI / 12) * aspect)); // both characters fit across, with a margin
  cam.position.set(0, 1.6, dist); cam.lookAt(0, 1.2, 0);
  let rider, guide, raf, t = 0;
  const refresh = () => {
    if (rider) scene.remove(rider); if (guide) scene.remove(guide);
    rider = world.makeAvatar(P.look); rider.position.set(-0.9, 0, 0); rider.scale.setScalar(1.25);
    guide = world.makeGuide(P.guide); guide.position.set(1.0, 0.95, 0); guide.scale.setScalar(1.1);
    scene.add(rider, guide);
  };
  const loop = () => { t += 0.016; const a = P.settings.reducedMotion ? 0.35 : Math.sin(t * 0.8) * 0.6; rider.rotation.y = a; guide.rotation.y = -a; r.render(scene, cam); raf = requestAnimationFrame(loop); };
  refresh(); loop();
  return { refresh, dispose: () => { cancelAnimationFrame(raf); r.dispose(); } };
}

// ---------- the park view: zoom, turn and slide to explore ----------
{
  const cv = $('world'), pts = new Map(); let pinch = 0;
  const inHub = () => screen === 'hub' && !$('dlg').open;
  cv.addEventListener('wheel', e => { if (!inHub()) return; e.preventDefault(); world.zoomBy(Math.exp(e.deltaY * 0.0012)); syncViewBtns(); }, { passive: false });
  cv.addEventListener('pointerdown', e => { if (!inHub()) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }); cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p || !inHub()) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) { const [a, b] = [...pts.values()], dist = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) world.zoomBy(pinch / dist); pinch = dist; }
    else if (p.pan) world.panBy(dx, dy); else world.orbitBy(-dx * 0.006, dy * 0.004);
    syncViewBtns();
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', e => { if (inHub()) e.preventDefault(); });
  $('view-in').addEventListener('click', () => { world.zoomBy(0.8); syncViewBtns(); });
  $('view-out').addEventListener('click', () => { world.zoomBy(1.25); syncViewBtns(); });
  $('view-reset').addEventListener('click', () => { world.resetView(); syncViewBtns(); });
  document.addEventListener('keydown', e => {
    if (!inHub() || isField(e.target)) return;
    if (e.key === '+' || e.key === '=') { world.zoomBy(0.8); syncViewBtns(); }
    else if (e.key === '-' || e.key === '_') { world.zoomBy(1.25); syncViewBtns(); }
    else if (e.key === '0') { world.resetView(); syncViewBtns(); }
  });
}
function syncViewBtns() { $('view-reset').disabled = !world.viewChanged; }

// ---------- loop ----------
world.reducedMotion = P.settings.reducedMotion;
engine.setMuted(P.settings.muted); syncSoundBtn();
world.setLook(P.look); world.setGuide({ ...defaultGuide(), ...(P.guide || {}) }); refreshWorldSong();
if (location.hash.startsWith('#/ride?c=')) $('btn-enter').lastChild.textContent = 'Open the coaster';
// Title screen: the park runs behind the logo, with every ride turning and a train of riders on a demo coaster.
function startAttract() {
  const o = AVATAR_OPTIONS, look = (i) => ({ ...defaultLook(), skin: o.skin[(i * 3 + 1) % o.skin.length].id, hair: o.hair[i % 3].id, hairColor: o.hairColor[(i * 2 + 1) % o.hairColor.length].id, shirt: o.shirt[(i * 2 + 3) % o.shirt.length].id, pants: o.pants[(i % 4) + 1].id });
  world.setLook(P.created ? P.look : look(4)); world.mode = 'hub';
  const demo = S.demoSong(); demo.env = 'meadow'; demo.title = '';
  world.setAttract([look(0), look(1), look(2)]);
  world.showTunnels = false; world.setSong(demo); world.setPark([], 0); world.carAt = null;
}
function stopAttract() { if (!world.attract) return; world.setAttract(null); world.carAt = 0; }
startAttract();
// The park is drawn: fade the loading screen out.
requestAnimationFrame(() => requestAnimationFrame(() => {
  const l = $('loader'); if (!l) return;
  const hide = () => { l.classList.add('done'); l.setAttribute('aria-hidden', 'true'); setTimeout(() => l.remove(), 600); };
  if (window.__loader) window.__loader.finish(hide); else hide();
}));
let last = performance.now(), uiTick = 0;
function placeDock() {
  const d = $('dock');
  if (screen !== 'station' || innerWidth <= 760) { d.style.left = d.style.top = ''; d.dataset.x = d.dataset.y = ''; return; }
  const g = world.guideScreen();
  const x = Math.round(g.x + 10), y = Math.round(Math.max(d.offsetHeight + 64, g.y));
  if (Math.abs(x - (+d.dataset.x || 0)) < 3 && Math.abs(y - (+d.dataset.y || 0)) < 3) return;
  d.dataset.x = x; d.dataset.y = y; d.style.left = x + 'px'; d.style.top = y + 'px';
}
function placeBubble() {
  placeDock();
  const b = $('bubble'); if (b.hidden) return;
  const g = world.guideScreen();
  const w = b.offsetWidth, half = w / 2, margin = 12;
  // The bubble always stays with the guide. When the camera pulls back, it stays on screen next to where the guide is.
  const x = Math.max(half + margin, Math.min(innerWidth - half - margin, g.x));
  const y = Math.min(innerHeight - 24, Math.max(b.offsetHeight + 70, g.y - 18));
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
    const dir = heldWalkDir();
    if (dir && !world.boarding && !world.seated && !world.flight) { world.walkTarget = null; world.moveDir = dir; } else world.moveDir = null;
    world.running = shiftHeld;
    hubTick(false);
  }
  const beat = (screen === 'station' || screen === 'ride') ? engine.beat() : 0;
  world.update(dt, beat);
  placeBubble();
  if ((uiTick += dt) > 0.1) {
    uiTick = 0;
    if (screen === 'hub') syncMapHud(); else $('station-nav').hidden = false;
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
window.__tuneland = { world, engine, openStation, boardCoaster, get profile() { return P; } }; // for automated tests

// Refit the note grid when the window changes size.
let refitTimer;
addEventListener('resize', () => { clearTimeout(refitTimer); refitTimer = setTimeout(() => { if (screen === 'station' && station === 'pitch') renderStation(); }, 200); });
