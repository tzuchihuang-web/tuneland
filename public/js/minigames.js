// Mini games on the park rides. Each one is about one thing in music, played by ear, in a dialog:
// Carousel: tempo (set the speed, then tap along). Ferris wheel: pitch (higher or lower).
// Drop tower: rhythm (hear it, tap it back). Teacups: chord mood (bright major or gentle minor).
// Swing ride: timbre (which instrument). The ride in the park reacts while you play.
import { SCALE_FULL, noteName } from './config.js';

export const GAME_INFO = {
  carousel: { title: 'Carousel: tempo', pitch: 'Set how fast the carousel turns, then tap along with its beat.' },
  ferris: { title: 'Ferris wheel: high or low', pitch: 'Hear two notes and say if the second is higher, lower or the same. Every right answer turns the wheel.' },
  drop: { title: 'Drop tower: echo the rhythm', pitch: 'Hear a rhythm, then tap it back. Every rhythm you get right lifts the tower higher.' },
  teacups: { title: 'Teacups: bright or gentle', pitch: 'Hear a chord and say if it sounds bright (major) or gentle (minor). Right answers spin the cups faster.' },
  swing: { title: 'Swing ride: which instrument?', pitch: 'Hear a short tune and pick the instrument playing it. Right answers swing the chairs out.' },
};

// ctx: { engine, world, dialog, announce, $ }. Returns nothing; the game lives in the dialog and cleans up when it closes.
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

// ---------- Carousel: tempo ----------
function carousel(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('carousel');
  body.innerHTML = `<p>${GAME_INFO.carousel.pitch}</p>
    <label class="field" for="cg-tempo">Carousel speed, in beats per minute</label>
    <div class="level-row"><input id="cg-tempo" type="range" min="60" max="160" step="2" value="100" aria-valuetext="100 beats per minute"><output id="cg-out" for="cg-tempo">100 BPM</output></div>
    <div class="row"><button class="btn primary small-btn" id="cg-play">Play the music</button><button class="btn ghost small-btn" id="cg-challenge">Tap challenge</button></div>
    <div id="cg-game" hidden><p class="game-status" id="cg-status" role="status"></p><button class="btn primary tap-btn" id="cg-tap" aria-keyshortcuts="T">Tap</button></div>`;
  let bpm = 100, playing = false, startAt = 0, until = 0, timer = null, taps = [], challenge = null;
  const spb = () => 60 / bpm;
  const beatNow = () => (now(engine) - startAt) / spb();
  // An oom-pah-pah carousel tune: bass on the beat, chords after it, a little tune on top.
  const BASS = [48, 43, 45, 41], CH = [[60, 64, 67], [59, 62, 67], [60, 64, 69], [60, 65, 69]], TUNE = [76, 79, 77, 76, 74, 76, 72, 74];
  const tick = () => {
    const horizon = now(engine) + 0.25;
    while (startAt + until * spb() < horizon) {
      const b = until, at = startAt + b * spb(), bar = Math.floor(b / 4) % 4, inBar = b % 4;
      if (inBar === 0) engine.playNote(BASS[bar], spb() * 0.8, at, 'piano', 0.7);
      else for (const m of CH[bar]) engine.playNote(m, spb() * 0.3, at, 'piano', 0.22);
      if (!challenge || challenge.phase === 'listen') engine.playNote(TUNE[(b * 1) % TUNE.length] + (bar === 3 ? -2 : 0), spb() * 0.5, at, engine.buffers.xylophone ? 'xylophone' : 'piano', 0.35);
      until += 1;
    }
    ride.userData.rate = bpm / 50; ride.userData.beat = beatNow();
  };
  const start = () => { if (playing) return; playing = true; startAt = now(engine) + 0.1; until = 0; timer = setInterval(tick, 40); tick(); ctx.$('cg-play').textContent = 'Stop the music'; };
  const stop = () => { playing = false; clearInterval(timer); timer = null; ride.userData.rate = 1; ride.userData.beat = null; ctx.$('cg-play').textContent = 'Play the music'; };
  const setBpm = v => {
    // Keep the beat continuous when the tempo changes.
    if (playing) { const b = beatNow(); bpm = v; startAt = now(engine) - b * spb(); until = Math.ceil(b); } else bpm = v;
    ctx.$('cg-out').textContent = `${v} BPM`; ctx.$('cg-tempo').setAttribute('aria-valuetext', `${v} beats per minute`);
  };
  ctx.$('cg-tempo').addEventListener('input', e => setBpm(+e.target.value));
  ctx.$('cg-play').addEventListener('click', () => (playing ? stop() : start()));
  ctx.$('cg-challenge').addEventListener('click', () => {
    // The carousel picks a speed you cannot see. Listen for two bars, then tap along eight times.
    stop(); taps = []; challenge = { phase: 'listen', target: 70 + rnd(36) * 2 };
    ctx.$('cg-tempo').disabled = true; ctx.$('cg-game').hidden = false; setBpm(challenge.target); ctx.$('cg-out').textContent = '? BPM';
    status(ctx.$('cg-status'), 'Listen to the carousel for two bars...', ctx); start();
    setTimeout(() => { if (!challenge) return; challenge.phase = 'tap'; status(ctx.$('cg-status'), 'Now tap along with the beat, 8 times.', ctx); ctx.$('cg-tap').focus(); }, spb() * 8 * 1000);
  });
  const tap = () => {
    if (!challenge || challenge.phase !== 'tap') return;
    taps.push(clock()); ctx.$('cg-tap').textContent = `Tap (${taps.length} of 8)`;
    if (taps.length < 8) return;
    const gaps = taps.slice(1).map((t, i) => t - taps[i]), mine = Math.round(60 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)), off = Math.abs(mine - challenge.target) / challenge.target;
    const verdict = off <= 0.04 ? 'Spot on!' : off <= 0.1 ? 'Close!' : mine > challenge.target ? 'A bit too fast.' : 'A bit too slow.';
    status(ctx.$('cg-status'), `You tapped ${mine} BPM. The carousel was playing ${challenge.target} BPM. ${verdict}`, ctx);
    ctx.$('cg-out').textContent = `${challenge.target} BPM`; ctx.$('cg-tempo').value = challenge.target; ctx.$('cg-tempo').disabled = false;
    ctx.$('cg-tap').textContent = 'Tap'; challenge = null;
  };
  ctx.$('cg-tap').addEventListener('click', tap);
  const key = e => { if (e.code === 'KeyT') { e.preventDefault(); tap(); } };
  document.addEventListener('keydown', key);
  onClean(() => { stop(); document.removeEventListener('keydown', key); });
}

// ---------- Ferris wheel: high or low ----------
function ferris(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('ferris'), TOTAL = 6;
  body.innerHTML = `<p>${GAME_INFO.ferris.pitch}</p><p class="game-status" id="fg-status" role="status"></p>
    <div class="row" id="fg-answers"><button class="btn ghost small-btn" data-a="up">Higher</button><button class="btn ghost small-btn" data-a="same">The same</button><button class="btn ghost small-btn" data-a="down">Lower</button></div>
    <div class="row"><button class="btn ghost small-btn" id="fg-again">Hear them again</button><button class="btn primary small-btn" id="fg-next">Start</button></div>`;
  let round = 0, score = 0, q = null, spinT = null;
  const play = () => { const t = now(engine) + 0.05; engine.playNote(q.a, 0.6, t); engine.playNote(q.b, 0.6, t + 0.8); };
  const next = () => {
    if (round >= TOTAL) { status(ctx.$('fg-status'), `Done: ${scoreLine(score, TOTAL)}`, ctx); ctx.$('fg-next').textContent = 'Play again'; ctx.$('fg-next').hidden = false; round = 0; score = 0; q = null; return; }
    const a = pick(SCALE_FULL.slice(2, 12)), r = Math.random(), step = 1 + rnd(5);
    const b = r < 0.2 ? a : SCALE_FULL[Math.max(0, Math.min(SCALE_FULL.length - 1, SCALE_FULL.indexOf(a) + (r < 0.6 ? step : -step)))];
    q = { a, b, ans: b > a ? 'up' : b < a ? 'down' : 'same' }; round++;
    status(ctx.$('fg-status'), `Round ${round} of ${TOTAL}. Is the second note higher, lower or the same?`, ctx);
    ctx.$('fg-next').hidden = true; play();
  };
  ctx.$('fg-next').addEventListener('click', next);
  ctx.$('fg-again').addEventListener('click', () => q && play());
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (!q) return;
    const right = btn.dataset.a === q.ans;
    if (right) { score++; ride.userData.rate = 14; clearTimeout(spinT); spinT = setTimeout(() => { ride.userData.rate = 1; }, 900); }
    const word = { up: 'higher', down: 'lower', same: 'the same' }[q.ans];
    status(ctx.$('fg-status'), `${right ? 'Right!' : 'Not quite.'} ${q.ans === 'same' ? `Both notes were ${noteName(q.a)}.` : `${noteName(q.b)} is ${word} than ${noteName(q.a)}.`} Score: ${score} of ${round}.`, ctx);
    q = null; ctx.$('fg-next').textContent = round >= TOTAL ? 'See your score' : 'Next'; ctx.$('fg-next').hidden = false; ctx.$('fg-next').focus();
  }));
  onClean(() => { clearTimeout(spinT); ride.userData.rate = 1; });
}

// ---------- Drop tower: echo the rhythm ----------
function drop(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('drop'), BPM = 96, E = 30 / BPM, TOTAL = 3;
  // Rhythms in eighth notes (0 to 7 in one bar of 4/4), each starting on beat 1.
  const PATTERNS = [[0, 2, 4, 6], [0, 2, 3, 4, 6], [0, 1, 2, 4, 6], [0, 3, 4, 6], [0, 2, 4, 5, 6], [0, 1, 2, 3, 4, 6], [0, 3, 6], [0, 2, 3, 6, 7]];
  body.innerHTML = `<p>${GAME_INFO.drop.pitch}</p><p class="game-status" id="dg-status" role="status"></p>
    <div class="rhythm-dots" id="dg-dots" aria-hidden="true"></div>
    <div class="row"><button class="btn primary small-btn" id="dg-next">Start</button><button class="btn ghost small-btn" id="dg-again" disabled>Hear it again</button></div>
    <button class="btn primary tap-btn" id="dg-tap" aria-keyshortcuts="T" disabled>Tap</button>`;
  let round = 0, score = 0, pat = null, taps = [], listening = false, timers = [];
  ctx.engine.loadClap?.().catch?.(() => {});
  const dots = (p, lit = -1) => { ctx.$('dg-dots').innerHTML = Array.from({ length: 8 }, (_, i) => `<span class="${p.includes(i) ? 'on' : ''} ${i === lit ? 'lit' : ''} ${i % 2 ? '' : 'beat'}"></span>`).join(''); };
  const play = () => {
    const t0 = now(engine) + 0.1;
    for (let b = 0; b < 4; b++) engine.playHit('hat', t0 + b * 2 * E, 0.5); // count-in: one bar of clicks
    for (const i of pat) { engine.playHit('clap', t0 + 8 * E + i * E, 0.7); timers.push(setTimeout(() => dots(pat, i), (8 + i) * E * 1000 + 100)); }
    timers.push(setTimeout(() => { dots(pat); listening = true; taps = []; ctx.$('dg-tap').disabled = false; status(ctx.$('dg-status'), 'Your turn: tap it back.', ctx); ctx.$('dg-tap').focus(); }, (16 * E) * 1000 + 100));
  };
  const next = () => {
    if (round >= TOTAL) { round = 0; score = 0; ride.userData.lift = 0; }
    pat = pick(PATTERNS); round++; listening = false; ctx.$('dg-tap').disabled = true; ctx.$('dg-next').hidden = true; ctx.$('dg-again').disabled = false;
    status(ctx.$('dg-status'), `Rhythm ${round} of ${TOTAL}. Listen: four clicks, then the rhythm.`, ctx); dots(pat); play();
  };
  const judge = () => {
    listening = false; ctx.$('dg-tap').disabled = true;
    // Compare the shape of the rhythm, not the exact speed: your taps are stretched so first and last line up with the pattern.
    const span = taps.at(-1) - taps[0], want = pat.at(-1) - pat[0];
    const rel = taps.map(t => span > 0 && taps.length === pat.length ? (t - taps[0]) / span * want : (t - taps[0]) / E);
    const ok = rel.length === pat.length && Math.abs(span / E - want) < want * 0.35 + 0.5 && rel.every((v, i) => Math.abs(v - pat[i]) < 0.5);
    if (ok) { score++; ride.userData.lift = score / TOTAL; }
    const last = round >= TOTAL;
    if (last && score === TOTAL) { engine.screams(); timers.push(setTimeout(() => { ride.userData.lift = 0; }, 1600)); }
    status(ctx.$('dg-status'), `${ok ? 'You got it!' : rel.length !== pat.length ? `Not quite: that rhythm has ${pat.length} claps, you tapped ${rel.length}.` : 'Right number of claps, but the timing was a little off. Listen again for the long and short gaps.'}${last ? ` Done: ${scoreLine(score, TOTAL)}${score === TOTAL ? ' Hold on... drop!' : ''}` : ''}`, ctx);
    ctx.$('dg-next').textContent = last ? 'Play again' : 'Next rhythm'; ctx.$('dg-next').hidden = false; ctx.$('dg-next').focus();
    if (last && score < TOTAL) timers.push(setTimeout(() => { ride.userData.lift = 0; }, 1200));
  };
  const tap = () => {
    if (!listening) return; taps.push(clock()); engine.playHit('clap', 0, 0.5);
    clearTimeout(tap.t); tap.t = setTimeout(judge, 2000); // judged once you stop tapping
    if (taps.length >= pat.length + 2) { clearTimeout(tap.t); judge(); }
  };
  ctx.$('dg-next').addEventListener('click', next);
  ctx.$('dg-again').addEventListener('click', () => { if (pat) { listening = false; ctx.$('dg-tap').disabled = true; play(); } });
  ctx.$('dg-tap').addEventListener('click', tap);
  const key = e => { if (e.code === 'KeyT') { e.preventDefault(); tap(); } };
  document.addEventListener('keydown', key);
  onClean(() => { timers.forEach(clearTimeout); clearTimeout(tap.t); ride.userData.lift = 0; document.removeEventListener('keydown', key); });
}

// ---------- Teacups: bright or gentle ----------
function teacups(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('teacups'), TOTAL = 6;
  const CHORDS = { C: [48, 52, 55], F: [53, 57, 60], G: [55, 59, 62], D: [50, 54, 57], Am: [57, 60, 64], Dm: [50, 53, 57], Em: [52, 55, 59], Cm: [48, 51, 55] };
  body.innerHTML = `<p>${GAME_INFO.teacups.pitch}</p><p class="game-status" id="tg-status" role="status"></p>
    <div class="row"><button class="btn ghost small-btn" data-a="major">Bright (major)</button><button class="btn ghost small-btn" data-a="minor">Gentle (minor)</button></div>
    <div class="row"><button class="btn ghost small-btn" id="tg-again">Hear it again</button><button class="btn primary small-btn" id="tg-next">Start</button></div>`;
  let round = 0, score = 0, streak = 0, q = null;
  const play = () => { const t = now(engine) + 0.05, n = CHORDS[q]; n.forEach((m, i) => engine.playNote(m + 12, 0.5, t + i * 0.28, 'piano', 0.6)); n.forEach(m => engine.playNote(m + 12, 1.2, t + 1, 'piano', 0.45)); };
  const next = () => {
    if (round >= TOTAL) { round = 0; score = 0; streak = 0; ride.userData.rate = 1; }
    q = pick(Object.keys(CHORDS)); round++; ctx.$('tg-next').hidden = true;
    status(ctx.$('tg-status'), `Chord ${round} of ${TOTAL}. Bright or gentle?`, ctx); play();
  };
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (!q) return;
    const minor = q.endsWith('m'), right = (btn.dataset.a === 'minor') === minor;
    if (right) { score++; streak++; } else streak = 0;
    ride.userData.rate = 1 + streak * 1.2;
    status(ctx.$('tg-status'), `${right ? 'Right!' : 'Not quite.'} That was ${q.replace('m', ' minor')}${minor ? '' : ' major'}, ${minor ? 'a gentle' : 'a bright'} chord.${round >= TOTAL ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    q = null; ctx.$('tg-next').textContent = round >= TOTAL ? 'Play again' : 'Next chord'; ctx.$('tg-next').hidden = false; ctx.$('tg-next').focus();
  }));
  ctx.$('tg-next').addEventListener('click', next);
  ctx.$('tg-again').addEventListener('click', () => q && play());
  onClean(() => { ride.userData.rate = 1; });
}

// ---------- Swing ride: which instrument ----------
function swing(body, ctx, onClean) {
  const { engine, world } = ctx, ride = world.ride('swing'), TOTAL = 6, INST = { piano: 'Piano', xylophone: 'Xylophone', harp: 'Harp', flute: 'Flute' };
  body.innerHTML = `<p>${GAME_INFO.swing.pitch}</p><p class="game-status" id="sg-status" role="status">Getting the instruments ready...</p>
    <div class="row">${Object.entries(INST).map(([k, v]) => `<button class="btn ghost small-btn" data-a="${k}">${v}</button>`).join('')}</div>
    <div class="row"><button class="btn ghost small-btn" id="sg-again">Hear it again</button><button class="btn primary small-btn" id="sg-next" disabled>Start</button></div>`;
  let round = 0, score = 0, q = null, t1 = null;
  const TUNES = [[72, 74, 76, 79, 76], [67, 72, 76, 74, 72], [76, 74, 72, 74, 76], [79, 77, 76, 74, 72], [72, 76, 79, 84, 79]];
  Promise.all(Object.keys(INST).map(k => engine.loadInstrument(k))).then(() => { status(ctx.$('sg-status'), 'Ready. Press Start.', ctx); ctx.$('sg-next').disabled = false; }).catch(() => status(ctx.$('sg-status'), 'The instruments could not load. Try again later.', ctx));
  const play = () => { const t = now(engine) + 0.05; q.tune.forEach((m, i) => engine.playNote(m, 0.32, t + i * 0.34, q.inst, 0.8)); };
  const next = () => {
    if (round >= TOTAL) { round = 0; score = 0; }
    q = { inst: pick(Object.keys(INST)), tune: pick(TUNES) }; round++; ctx.$('sg-next').hidden = true;
    status(ctx.$('sg-status'), `Tune ${round} of ${TOTAL}. Which instrument is it?`, ctx); play();
  };
  body.querySelectorAll('[data-a]').forEach(btn => btn.addEventListener('click', () => {
    if (!q) return;
    const right = btn.dataset.a === q.inst; if (right) { score++; ride.userData.rate = 3.2; clearTimeout(t1); t1 = setTimeout(() => { ride.userData.rate = 1; }, 2500); }
    status(ctx.$('sg-status'), `${right ? 'Right!' : 'Not quite.'} That was the ${INST[q.inst].toLowerCase()}.${round >= TOTAL ? ` Done: ${scoreLine(score, TOTAL)}` : ''}`, ctx);
    q = null; ctx.$('sg-next').textContent = round >= TOTAL ? 'Play again' : 'Next tune'; ctx.$('sg-next').hidden = false; ctx.$('sg-next').focus();
  }));
  ctx.$('sg-next').addEventListener('click', next);
  ctx.$('sg-again').addEventListener('click', () => q && play());
  onClean(() => { clearTimeout(t1); ride.userData.rate = 1; });
}
