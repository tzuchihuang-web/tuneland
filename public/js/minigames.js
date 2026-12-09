// Mini games on the park rides. Each game is about the music the ride itself moves to, and what you choose
// changes how the ride moves:
// Carousel: tempo and meter (the horses jump on the beat). Ferris wheel: pitch is height (your cabin rides as high
// as the note). Drop tower: keep the beat through a silence (the seats climb with a rising scale, then drop).
// Teacups: chords (every cup is a chord, and it spins when its chord plays). Swing ride: loud and soft (louder music
// flies the chairs further out).
import { noteName } from './config.js';

export const GAME_INFO = {
  carousel: { title: 'Carousel: tempo and dance', pitch: 'Choose a dance and how fast the carousel turns. The horses jump on every beat, highest on beat 1 of each bar.' },
  ferris: { title: 'Ferris wheel: high and low', pitch: 'Your gold cabin rides as high as the note: low notes at the bottom of the wheel, high notes at the top.' },
  drop: { title: 'Drop tower: count the silence', pitch: 'The seats climb one step with every note. At the top the music stops. Keep counting and press Drop right on the beat.' },
  teacups: { title: 'Teacups: chords', pitch: 'Every cup is a chord. Warm cups are bright (major), cool cups are gentle (minor). A cup spins when its chord plays.' },
  swing: { title: 'Swing ride: loud and soft', pitch: 'The louder the music, the faster the ride turns and the further the chairs fly out.' },
};

// ctx: { engine, world, dialog, announce, $, onEnd }. The game lives in the dialog and cleans up when it closes.
export function startGame(id, ctx) {
  const games = { carousel, ferris, drop, teacups, swing };
  const g = games[id]; if (!g) return;
  const cleanups = [];
  const d = ctx.dialog(GAME_INFO[id].title, '', [{ label: 'Leave the ride' }]);
  d.classList.add('game');
  d.addEventListener('close', () => { cleanups.forEach(f => f()); d.classList.remove('game'); ctx.onEnd && ctx.onEnd(); }, { once: true });
  g(ctx.$('dlg-body'), ctx, f => cleanups.push(f));
}

const rnd = n => Math.floor(Math.random() * n);
const pick = a => a[rnd(a.length)];
const now = e => e.ctx.currentTime;
const clock = () => performance.now() / 1000; // for your taps: the time you pressed, not when the sound engine got to it
function status(el, text, ctx) { el.textContent = text; ctx.announce(text); }
function scoreLine(score, total) { return `${score} of ${total}` + (score === total ? '. Perfect!' : score >= total * 0.6 ? '. Nice ears!' : '. Have another go to get better.'); }
const radios = (name, opts, value) => `<div class="choices" role="radiogroup">${opts.map(([v, label]) => `<label class="choice"><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>`;
const onRadio = (body, name, fn) => body.querySelectorAll(`input[name="${name}"]`).forEach(r => r.addEventListener('change', () => r.checked && fn(r.value)));
// Keeps time for a looping tune: calls onBeat(beat number, when) a little ahead of each beat.
function metronome(engine, bpm, onBeat) {
  let spb = 60 / bpm, startAt = 0, next = 0, timer = null;
  const tick = () => { const h = now(engine) + 0.25; while (startAt + next * spb < h) { onBeat(next, startAt + next * spb, spb); next++; } };
  const m = {
    running: false,
    start(delay = 0.1) { m.stop(); m.running = true; startAt = now(engine) + delay; next = 0; timer = setInterval(tick, 40); tick(); },
    stop() { m.running = false; clearInterval(timer); timer = null; },
    beat() { return (now(engine) - startAt) / spb; },
    get spb() { return spb; },
    // A new tempo keeps the beat going smoothly.
    setBpm(v) { if (m.running) { const b = m.beat(); spb = 60 / v; startAt = now(engine) - b * spb; next = Math.ceil(b); } else spb = 60 / v; },
  };
  return m;
}
const keyT = fn => { const k = e => { if (e.code === 'KeyT') { e.preventDefault(); fn(); } }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); };

// ---------- Carousel: tempo and dance ----------
function carousel(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('carousel');
  // A dance is a meter (beats in a bar) and a tune. Bass on beat 1, chords on the other beats.
  const DANCES = {
    waltz: { name: 'Waltz', meter: 3, tune: [76, 79, 77, 76, 74, 72, 74, 77, 76, 74, 72, 71] },
    march: { name: 'March', meter: 2, tune: [72, 76, 79, 76, 77, 74, 71, 67] },
    gallop: { name: 'Gallop', meter: 4, tune: [72, 74, 76, 77, 79, 77, 76, 74, 76, 74, 72, 74, 72, 67, 72, 72] },
  };
  const BASS = [48, 53, 43, 48], CH = [[60, 64, 67], [60, 65, 69], [59, 62, 67], [60, 64, 67]];
  body.innerHTML = `<p>${GAME_INFO.carousel.pitch}</p>
    <p class="field">Dance</p>${radios('cg-dance', Object.entries(DANCES).map(([k, d]) => [k, `${d.name} (${d.meter} beats)`]), 'waltz')}
    <label class="field" for="cg-tempo">Carousel speed, in beats per minute</label>
    <div class="level-row"><input id="cg-tempo" type="range" min="60" max="160" step="2" value="100" aria-valuetext="100 beats per minute"><output id="cg-out" for="cg-tempo">100 BPM</output></div>
    <div class="row"><button class="btn primary small-btn" id="cg-play">Play the music</button><button class="btn ghost small-btn" id="cg-challenge">Tap challenge</button></div>
    <div id="cg-game" hidden><p class="game-status" id="cg-status" role="status"></p><button class="btn primary tap-btn" id="cg-tap" aria-keyshortcuts="T">Tap (or press T)</button></div>`;
  let dance = DANCES.waltz, bpm = 100, taps = [], challenge = null;
  const inst = engine.buffers.xylophone ? 'xylophone' : 'piano'; engine.loadInstrument('xylophone').catch(() => {});
  const met = metronome(engine, bpm, (b, at, spb) => {
    const m = dance.meter, bar = Math.floor(b / m) % 4, inBar = b % m;
    if (inBar === 0) engine.playNote(BASS[bar], spb * 0.8, at, 'piano', 0.7);
    else for (const n of CH[bar]) engine.playNote(n, spb * 0.3, at, 'piano', 0.22);
    if (!challenge || challenge.phase === 'listen') engine.playNote(dance.tune[b % dance.tune.length], spb * 0.5, at, engine.buffers.xylophone ? 'xylophone' : inst, 0.35);
  });
  const frame = setInterval(() => { if (met.running) { ride.userData.beat = met.beat(); ride.userData.meter = dance.meter; ride.userData.rate = bpm / 50; } }, 30);
  const start = () => { met.start(); ctx.$('cg-play').textContent = 'Stop the music'; };
  const stop = () => { met.stop(); ride.userData.rate = 1; ride.userData.beat = null; ctx.$('cg-play').textContent = 'Play the music'; };
  const setBpm = v => { bpm = v; met.setBpm(v); ctx.$('cg-out').textContent = `${v} BPM`; ctx.$('cg-tempo').setAttribute('aria-valuetext', `${v} beats per minute`); };
  ctx.$('cg-tempo').addEventListener('input', e => setBpm(+e.target.value));
  onRadio(body, 'cg-dance', v => { dance = DANCES[v]; if (met.running) { met.stop(); start(); } });
  ctx.$('cg-play').addEventListener('click', () => (met.running ? stop() : start()));
  ctx.$('cg-challenge').addEventListener('click', () => {
    // The carousel picks a speed you cannot see. Listen for two bars, then tap along eight times.
    stop(); taps = []; challenge = { phase: 'listen', target: 70 + rnd(36) * 2 };
    ctx.$('cg-tempo').disabled = true; ctx.$('cg-game').hidden = false; setBpm(challenge.target); ctx.$('cg-out').textContent = '? BPM';
    status(ctx.$('cg-status'), 'Listen to the carousel for two bars. Watch the horses jump...', ctx); start();
    challenge.t = setTimeout(() => { if (!challenge) return; challenge.phase = 'tap'; status(ctx.$('cg-status'), 'Now tap along with the beat, 8 times.', ctx); ctx.$('cg-tap').focus(); }, met.spb * dance.meter * 2 * 1000);
  });
  const tap = () => {
    if (!challenge || challenge.phase !== 'tap') return;
    taps.push(clock()); ctx.$('cg-tap').textContent = `Tap (${taps.length} of 8)`;
    if (taps.length < 8) return;
    const gaps = taps.slice(1).map((t, i) => t - taps[i]), mine = Math.round(60 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)), off = Math.abs(mine - challenge.target) / challenge.target;
    const verdict = off <= 0.04 ? 'Spot on!' : off <= 0.1 ? 'Close!' : mine > challenge.target ? 'A bit too fast.' : 'A bit too slow.';
    status(ctx.$('cg-status'), `You tapped ${mine} BPM. The carousel was playing ${challenge.target} BPM. ${verdict}`, ctx);
    ctx.$('cg-out').textContent = `${challenge.target} BPM`; ctx.$('cg-tempo').value = challenge.target; ctx.$('cg-tempo').disabled = false;
    ctx.$('cg-tap').textContent = 'Tap (or press T)'; challenge = null;
  };
  ctx.$('cg-tap').addEventListener('click', tap);
  const offKey = keyT(tap);
  onClean(() => { clearTimeout(challenge?.t); stop(); clearInterval(frame); ride.userData.meter = 4; offKey(); });
}

// ---------- Ferris wheel: pitch is height ----------
function ferris(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('ferris'), TOTAL = 6;
  const NOTES = [60, 62, 64, 65, 67, 69, 71, 72];
  body.innerHTML = `<p>${GAME_INFO.ferris.pitch}</p>
    <p class="field">Play a note to send your cabin there</p>
    <div class="key-row" role="group" aria-label="Notes, low to high">${NOTES.map((m, i) => `<button class="key" data-n="${i}" style="--h:${i}">${noteName(m)}</button>`).join('')}</div>
    <h3 class="game-head">Challenge: up or down?</h3>
    <p class="game-status" id="fg-status" role="status">Your cabin plays a note, then another. Will it ride higher, lower or stay at the same height?</p>
    <div class="row" id="fg-answers"><button class="btn ghost small-btn" data-a="up">Higher</button><button class="btn ghost small-btn" data-a="same">The same</button><button class="btn ghost small-btn" data-a="down">Lower</button></div>
    <div class="row"><button class="btn ghost small-btn" id="fg-again">Hear them again</button><button class="btn primary small-btn" id="fg-next">Start</button></div>`;
  let round = 0, score = 0, q = null, at = 0;
  // Note i of 8: the bottom of the wheel is the lowest, the top the highest.
  const goTo = i => {
    at = i; const th = -Math.PI / 2 + i / 7 * Math.PI, cur = ride.userData.angle();
    ride.userData.target = th + Math.PI * 2 * Math.round((cur - th) / (Math.PI * 2));
  };
  goTo(0);
  body.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { const i = +b.dataset.n; engine.playNote(NOTES[i], 0.8, 0, 'piano', 0.8); goTo(i); }));
  const play = () => { const t = now(engine) + 0.05; engine.playNote(NOTES[q.a], 0.6, t); engine.playNote(NOTES[q.b], 0.6, t + 0.9); };
  const next = () => {
    if (round >= TOTAL) { round = 0; score = 0; }
    const a = rnd(8), r = Math.random(), step = 1 + rnd(4);
    const b = r < 0.2 ? a : Math.max(0, Math.min(7, a + (r < 0.6 ? step : -step)));
    q = { a, b, ans: b > a ? 'up' : b < a ? 'down' : 'same' }; round++; goTo(a);
    status(ctx.$('fg-status'), `Round ${round} of ${TOTAL}. Your cabin is at ${noteName(NOTES[a])}. Where does the second note take it?`, ctx);
    ctx.$('fg-next').hidden = true; setTimeout(play, 700);
  };
  ctx.$('fg-next').addEventListener('click', next);
  ctx.$('fg-again').addEventListener('click', () => q && play());
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (!q) return;
    const right = btn.dataset.a === q.ans; if (right) score++;
    goTo(q.b); engine.playNote(NOTES[q.b], 0.8, 0, 'piano', 0.7);
    const word = { up: 'up', down: 'down', same: 'nowhere: same height' }[q.ans];
    status(ctx.$('fg-status'), `${right ? 'Right!' : 'Not quite.'} ${noteName(NOTES[q.a])} to ${noteName(NOTES[q.b])}: your cabin goes ${word}. Score: ${score} of ${round}.${round >= TOTAL ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    q = null; ctx.$('fg-next').textContent = round >= TOTAL ? 'Play again' : 'Next'; ctx.$('fg-next').hidden = false; ctx.$('fg-next').focus();
  }));
  onClean(() => { ride.userData.target = null; });
}

// ---------- Drop tower: keep counting through the silence ----------
function drop(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('drop'), TOTAL = 3, REST = 4;
  const SCALE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];
  body.innerHTML = `<p>${GAME_INFO.drop.pitch}</p>
    <p class="field">How high</p>${radios('dg-h', [['5', 'Low (5 notes)'], ['8', 'Medium (8 notes)'], ['12', 'Tall (12 notes)']], '8')}
    <p class="field">How fast</p>${radios('dg-s', [['80', 'Slow'], ['100', 'Medium'], ['120', 'Fast']], '100')}
    <p class="game-status" id="dg-status" role="status">Four clicks count you in, then the seats climb. At the top there are ${REST} silent beats. Press Drop on the beat after them.</p>
    <div class="row"><button class="btn primary small-btn" id="dg-next">Start</button></div>
    <button class="btn primary tap-btn" id="dg-tap" aria-keyshortcuts="T" disabled>Drop! (or press T)</button>`;
  let height = 8, bpm = 100, round = 0, score = 0, run = null, timers = [];
  onRadio(body, 'dg-h', v => { height = +v; });
  onRadio(body, 'dg-s', v => { bpm = +v; });
  const later = (f, sec) => timers.push(setTimeout(f, Math.max(0, sec * 1000)));
  const next = () => {
    if (round >= TOTAL) { round = 0; score = 0; }
    round++; ctx.$('dg-next').hidden = true; body.querySelectorAll('input[type=radio]').forEach(r => { r.disabled = true; });
    const spb = 60 / bpm, t0 = now(engine) + 0.2, top = height / 12, wall = clock() - now(engine);
    run = { spb, dropAt: t0 + (4 + height + REST) * spb, wall, done: false };
    for (let b = 0; b < 4; b++) engine.playHit('hat', t0 + b * spb, 0.5);
    for (let i = 0; i < height; i++) {
      const at = t0 + (4 + i) * spb; engine.playNote(SCALE[i], spb * 0.9, at, 'piano', 0.75);
      later(() => { ride.userData.lift = (i + 1) / height * top; }, at - now(engine));
    }
    status(ctx.$('dg-status'), `Ride ${round} of ${TOTAL}. Here we go up...`, ctx);
    ctx.$('dg-tap').disabled = false; ctx.$('dg-tap').focus();
    later(() => { if (!run.done) status(ctx.$('dg-status'), 'Shh... keep counting.', ctx); }, t0 + (4 + height) * spb - now(engine));
    // Nobody pressed: drop anyway a beat after it was due, with a chord where the beat was.
    later(() => { if (!run.done) finish(null); }, run.dropAt + spb * 1.5 - now(engine));
  };
  const finish = pressAt => {
    run.done = true; ctx.$('dg-tap').disabled = true; ride.userData.lift = 0; engine.screams();
    const err = pressAt == null ? null : (pressAt - run.dropAt) / run.spb, ok = err != null && Math.abs(err) <= 0.35;
    if (ok) score++;
    [48, 55, 60, 64].forEach(m => engine.playNote(m, 1.2, pressAt == null ? run.dropAt : 0, 'piano', 0.6));
    const msg = err == null ? 'You missed the drop. Count 1, 2, 3, 4 in the silence and press on the next beat.'
      : Math.abs(err) <= 0.15 ? 'Right on the beat!' : ok ? (err < 0 ? 'Close, just a little early.' : 'Close, just a little late.')
      : err < 0 ? `Too early, by about ${Math.max(1, Math.round(-err))} beat${Math.round(-err) > 1 ? 's' : ''}. Keep counting all ${REST} silent beats.` : `Too late, by about ${Math.max(1, Math.round(err))} beat${Math.round(err) > 1 ? 's' : ''}.`;
    const last = round >= TOTAL;
    status(ctx.$('dg-status'), `${msg}${last ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    ctx.$('dg-next').textContent = last ? 'Play again' : 'Next ride'; ctx.$('dg-next').hidden = false; ctx.$('dg-next').focus();
    body.querySelectorAll('input[type=radio]').forEach(r => { r.disabled = false; });
  };
  const tap = () => { if (!run || run.done || ctx.$('dg-tap').disabled) return; finish(clock() - run.wall); };
  ctx.$('dg-next').addEventListener('click', next);
  ctx.$('dg-tap').addEventListener('click', tap);
  const offKey = keyT(tap);
  onClean(() => { timers.forEach(clearTimeout); ride.userData.lift = 0; offKey(); });
}

// ---------- Teacups: every cup is a chord ----------
function teacups(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('teacups'), TOTAL = 6;
  const CUPS = [
    { color: 'Red', chord: 'C major', notes: [48, 52, 55], bright: true },
    { color: 'Orange', chord: 'F major', notes: [53, 57, 60], bright: true },
    { color: 'Yellow', chord: 'G major', notes: [55, 59, 62], bright: true },
    { color: 'Green', chord: 'A minor', notes: [57, 60, 64], bright: false },
    { color: 'Blue', chord: 'D minor', notes: [50, 53, 57], bright: false },
  ];
  const label = c => `${c.color} cup: ${c.chord}, ${c.bright ? 'bright' : 'gentle'}`;
  let bars = [0, 3, 1, 2];
  body.innerHTML = `<p>${GAME_INFO.teacups.pitch}</p>
    <p class="field">Make a waltz: choose a cup for each bar</p>
    <div class="cup-bars">${bars.map((v, b) => `<label class="field small" for="tg-bar${b}">Bar ${b + 1}</label><select id="tg-bar${b}" data-bar="${b}">${CUPS.map((c, k) => `<option value="${k}" ${k === v ? 'selected' : ''}>${label(c)}</option>`).join('')}</select>`).join('')}</div>
    <div class="row"><button class="btn primary small-btn" id="tg-play">Play my waltz</button></div>
    <h3 class="game-head">Challenge: bright or gentle?</h3>
    <p class="game-status" id="tg-status" role="status">A cup plays its chord. Is it bright (major) or gentle (minor)?</p>
    <div class="row"><button class="btn ghost small-btn" data-a="major">Bright (major)</button><button class="btn ghost small-btn" data-a="minor">Gentle (minor)</button></div>
    <div class="row"><button class="btn ghost small-btn" id="tg-again">Hear it again</button><button class="btn primary small-btn" id="tg-next">Start</button></div>`;
  const spin = (k, sec) => { ride.userData.boost = CUPS.map((_, i) => (i === k ? 1 : 0)); clearTimeout(spin.t); if (sec) spin.t = setTimeout(() => { ride.userData.boost = [0, 0, 0, 0, 0]; }, sec * 1000); };
  body.querySelectorAll('select[data-bar]').forEach(s => s.addEventListener('change', () => { bars[+s.dataset.bar] = +s.value; }));
  // The waltz: bass on beat 1, the chord on beats 2 and 3, a bar for each cup you chose. The cup of the bar spins.
  const met = metronome(engine, 138, (b, at, spb) => {
    const k = bars[Math.floor(b / 3) % 4], c = CUPS[k].notes;
    if (b % 3 === 0) { engine.playNote(c[0] - 12, spb * 0.9, at, 'piano', 0.7); setTimeout(() => met.running && spin(k), Math.max(0, (at - now(engine)) * 1000)); }
    else c.forEach(m => engine.playNote(m + 12, spb * 0.5, at, 'piano', 0.32));
  });
  const stopWaltz = () => { met.stop(); spin(-1); ctx.$('tg-play').textContent = 'Play my waltz'; };
  ctx.$('tg-play').addEventListener('click', () => { if (met.running) stopWaltz(); else { met.start(); ctx.$('tg-play').textContent = 'Stop'; } });
  let round = 0, score = 0, q = null;
  const play = () => { const t = now(engine) + 0.05, n = CUPS[q].notes; n.forEach((m, i) => engine.playNote(m + 12, 0.5, t + i * 0.28, 'piano', 0.6)); n.forEach(m => engine.playNote(m + 12, 1.2, t + 1, 'piano', 0.45)); };
  const next = () => {
    stopWaltz();
    if (round >= TOTAL) { round = 0; score = 0; }
    q = rnd(CUPS.length); round++; ctx.$('tg-next').hidden = true;
    status(ctx.$('tg-status'), `Chord ${round} of ${TOTAL}. Bright or gentle?`, ctx); play();
  };
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (q == null) return;
    const c = CUPS[q], right = (btn.dataset.a === 'major') === c.bright; if (right) score++;
    spin(q, 2.5);
    status(ctx.$('tg-status'), `${right ? 'Right!' : 'Not quite.'} That was the ${c.color.toLowerCase()} cup: ${c.chord}, a ${c.bright ? 'bright' : 'gentle'} chord. Watch it spin!${round >= TOTAL ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    q = null; ctx.$('tg-next').textContent = round >= TOTAL ? 'Play again' : 'Next chord'; ctx.$('tg-next').hidden = false; ctx.$('tg-next').focus();
  }));
  ctx.$('tg-next').addEventListener('click', next);
  ctx.$('tg-again').addEventListener('click', () => q != null && play());
  onClean(() => { met.stop(); clearTimeout(spin.t); ride.userData.boost = [0, 0, 0, 0, 0]; });
}

// ---------- Swing ride: loud and soft ----------
function swing(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('swing'), TOTAL = 6;
  const LEVELS = ['Very soft', 'Soft', 'Loud', 'Very loud'], GAIN = [0.18, 0.38, 0.68, 1], INST = { piano: 'Piano', flute: 'Flute', xylophone: 'Xylophone', harp: 'Harp' };
  const TUNE = [67, 72, 76, 74, 72, 69, 67, 71, 74, 72, 71, 67];
  body.innerHTML = `<p>${GAME_INFO.swing.pitch}</p>
    <label class="field" for="sg-level">How loud</label>
    <div class="level-row"><input id="sg-level" type="range" min="0" max="3" step="1" value="1" aria-valuetext="Soft"><output id="sg-out" for="sg-level">Soft</output></div>
    <p class="field">Instrument</p>${radios('sg-inst', Object.entries(INST), 'piano')}
    <div class="row"><button class="btn primary small-btn" id="sg-play">Play the music</button></div>
    <h3 class="game-head">Challenge: louder or softer?</h3>
    <p class="game-status" id="sg-status" role="status">Hear a tune. Does it get louder, get softer, or stay the same?</p>
    <div class="row"><button class="btn ghost small-btn" data-a="louder">Louder</button><button class="btn ghost small-btn" data-a="same">The same</button><button class="btn ghost small-btn" data-a="softer">Softer</button></div>
    <div class="row"><button class="btn ghost small-btn" id="sg-again">Hear it again</button><button class="btn primary small-btn" id="sg-next">Start</button></div>`;
  let level = 1, inst = 'piano';
  const setOut = v => { ride.userData.out = v; };
  setOut(0.25);
  const met = metronome(engine, 120, (b, at, spb) => {
    const g = GAIN[level];
    engine.playNote(TUNE[b % TUNE.length], spb * 0.9, at, engine.buffers[inst] ? inst : 'piano', g);
    if (b % 3 === 0) engine.playNote(TUNE[b % TUNE.length] - 24, spb * 2, at, 'piano', g * 0.6);
    setOut(level / 3);
  });
  ctx.$('sg-level').addEventListener('input', e => { level = +e.target.value; ctx.$('sg-out').textContent = LEVELS[level]; e.target.setAttribute('aria-valuetext', LEVELS[level]); if (met.running) setOut(level / 3); });
  onRadio(body, 'sg-inst', v => { inst = v; engine.loadInstrument(v).catch(() => {}); });
  const stopMusic = () => { met.stop(); setOut(0.25); ctx.$('sg-play').textContent = 'Play the music'; };
  ctx.$('sg-play').addEventListener('click', () => { if (met.running) stopMusic(); else { met.start(); ctx.$('sg-play').textContent = 'Stop the music'; } });
  // The challenge: six notes that grow louder, fade, or stay level. The chairs only show it after you answer.
  let round = 0, score = 0, q = null, timers = [];
  const SHAPES = { louder: i => 0.12 + i / 5 * 0.88, softer: i => 1 - i / 5 * 0.88, same: () => 0.5 };
  const play = follow => {
    const t = now(engine) + 0.05, tune = q.tune;
    tune.forEach((m, i) => {
      const g = SHAPES[q.shape](i); engine.playNote(m, 0.42, t + i * 0.45, 'piano', g);
      if (follow) timers.push(setTimeout(() => setOut(g), i * 450 + 50));
    });
    if (follow) timers.push(setTimeout(() => setOut(0.25), 6 * 450 + 900));
  };
  const next = () => {
    stopMusic(); timers.forEach(clearTimeout);
    if (round >= TOTAL) { round = 0; score = 0; }
    const start = rnd(6); q = { shape: pick(Object.keys(SHAPES)), tune: TUNE.slice(start, start + 6) }; round++; ctx.$('sg-next').hidden = true;
    status(ctx.$('sg-status'), `Tune ${round} of ${TOTAL}. Louder, softer or the same?`, ctx); play(false);
  };
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (!q) return;
    const right = btn.dataset.a === q.shape; if (right) score++;
    const word = { louder: 'got louder (a crescendo)', softer: 'got softer (a diminuendo)', same: 'stayed at the same loudness' }[q.shape];
    status(ctx.$('sg-status'), `${right ? 'Right!' : 'Not quite.'} The tune ${word}. Watch the chairs while it plays again.${round >= TOTAL ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    play(true); q = null;
    ctx.$('sg-next').textContent = round >= TOTAL ? 'Play again' : 'Next tune'; ctx.$('sg-next').hidden = false; ctx.$('sg-next').focus();
  }));
  ctx.$('sg-next').addEventListener('click', next);
  ctx.$('sg-again').addEventListener('click', () => q && play(false));
  onClean(() => { met.stop(); timers.forEach(clearTimeout); ride.userData.out = null; });
}
