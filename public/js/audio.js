// Music engine: sampled instruments + a beat clock. The audio clock is the single source of time.
import { INSTRUMENTS, DYNAMICS, CHORDS, BEATS_PER_BAR } from './config.js';
import { totalBeats, voiceNotes, beatHits } from './song.js';

export class Engine {
  constructor() {
    this.ctx = null; this.buffers = {}; this.muted = false; this.volume = 0.8;
    this.song = null; this.playing = false; this.loop = true;
    this.anchorTime = 0; this.anchorBeat = 0; this.scheduledUntil = 0;
    this.voices = new Set(); this.timer = null; this.onEnd = null;
  }

  async unlock() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  async loadInstrument(name) {
    await this.unlock();
    if (this.buffers[name]) return this.buffers[name];
    const inst = INSTRUMENTS[name];
    const entries = await Promise.all(inst.samples.map(async m => {
      const res = await fetch(`audio/${inst.dir}/${m}.mp3`);
      if (!res.ok) throw new Error(`Could not load ${name} sample ${m}`);
      return [m, await this.ctx.decodeAudioData(await res.arrayBuffer())];
    }));
    this.buffers[name] = new Map(entries);
    return this.buffers[name];
  }
  async loadClap() {
    await this.unlock();
    if (!this.clap) { const r = await fetch('audio/perc/clap.mp3'); this.clap = await this.ctx.decodeAudioData(await r.arrayBuffer()); }
  }
  // Drum kit (unlocked by First Ride): a kick drum on beats 1 and 3, a snare on 2 and 4.
  async loadDrums() {
    await this.unlock();
    if (!this.kick) {
      const get = async f => this.ctx.decodeAudioData(await (await fetch(`audio/perc/${f}.mp3`)).arrayBuffer());
      [this.kick, this.snare] = await Promise.all([get('kick'), get('snare')]);
    }
  }
  // One beat-layer hit: clap, kick, snare, or a closed hi-hat (a short burst of filtered noise; the sample library has no hi-hat).
  playHit(kind, when = 0, gain = 0.6) {
    if (kind === 'clap') return this.playClap(when, gain);
    if (kind === 'kick') return this.playBuffer(this.kick, when, gain * 1.1);
    if (kind === 'snare') return this.playBuffer(this.snare, when, gain * 0.95);
    if (kind === 'hat' && this.ctx) {
      if (!this.noise) { const n = this.ctx.sampleRate * 0.2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; this.noise = b; }
      const t = Math.max(when, this.ctx.currentTime), src = this.ctx.createBufferSource(); src.buffer = this.noise;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 10000; bp.gain.value = 6;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(gain * 0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(this.master); src.start(t); src.stop(t + 0.08);
    }
  }
  playBeat(beat, when, gain, sound = 'clap') {
    if (sound === 'drums' && this.kick) return this.playBuffer(beat % 2 === 0 ? this.kick : this.snare, when, gain * 1.1);
    this.playClap(when, gain);
  }
  playBuffer(buf, when = 0, gain = 0.6) {
    if (!buf || !this.ctx) return;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = gain; src.connect(g); g.connect(this.master);
    src.start(Math.max(when, this.ctx.currentTime));
    const voice = { src, g }; this.voices.add(voice); src.onended = () => { this.voices.delete(voice); g.disconnect(); };
  }
  // Everything a song needs before it can play.
  async loadFor(song) {
    const jobs = [this.loadInstrument(song.instrument)];
    if (song.chords?.some(Boolean)) jobs.push(this.loadInstrument('piano'));
    if (song.voices?.bass) jobs.push(this.loadInstrument('bass'));
    if (song.voices?.chords) jobs.push(this.loadInstrument('harp'));
    if (song.claps?.length || (song.beatSound === 'drums' && song.drumMode === 'custom')) jobs.push(song.beatSound === 'drums' ? this.loadDrums() : this.loadClap());
    await Promise.all(jobs);
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03); }

  // Play one note now or at a context time. Duration in seconds controls when the sound is released.
  playNote(midi, durSec, when = 0, instrument = 'piano', gain = 0.9) {
    const bank = this.buffers[instrument]; if (!bank || !this.ctx) return;
    let best = null;
    for (const m of bank.keys()) if (best === null || Math.abs(m - midi) < Math.abs(best - midi)) best = m;
    const src = this.ctx.createBufferSource(); src.buffer = bank.get(best);
    src.playbackRate.value = Math.pow(2, (midi - best) / 12);
    const g = this.ctx.createGain();
    const t0 = Math.max(when, this.ctx.currentTime);
    const rel = INSTRUMENTS[instrument].release;
    const end = t0 + Math.max(0.08, durSec);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.005);
    g.gain.setValueAtTime(gain, end); g.gain.exponentialRampToValueAtTime(0.0005, end + rel);
    src.connect(g); g.connect(this.master);
    src.start(t0); src.stop(end + rel + 0.05);
    const voice = { src, g }; this.voices.add(voice);
    src.onended = () => { this.voices.delete(voice); g.disconnect(); };
  }
  playClap(when = 0, gain = 0.6) {
    if (!this.clap) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.clap; const g = this.ctx.createGain(); g.gain.value = gain;
    s.connect(g); g.connect(this.master); s.start(Math.max(when, this.ctx.currentTime));
  }

  silence() {
    for (const v of this.voices) { try { v.g.gain.cancelScheduledValues(0); v.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); v.src.stop(this.ctx.currentTime + 0.1); } catch { /* already stopped */ } }
    this.voices.clear();
  }

  // ---- transport ----
  setSong(song) { this.song = song; }
  beat() {
    if (!this.song) return 0;
    if (!this.playing || !this.ctx) return this.anchorBeat;
    const b = this.anchorBeat + (this.ctx.currentTime - this.anchorTime) * this.song.bpm / 60;
    const len = totalBeats(this.song);
    return this.loop ? ((b % len) + len) % len : Math.min(b, len);
  }
  rawBeat() { return this.playing ? this.anchorBeat + (this.ctx.currentTime - this.anchorTime) * this.song.bpm / 60 : this.anchorBeat; }

  // Render the whole song once, off screen, into a 16-bit stereo WAV file.
  async renderWav(song) {
    await this.loadFor(song);
    const spb = 60 / song.bpm, len = totalBeats(song), rate = 44100;
    const off = new OfflineAudioContext(2, Math.ceil((len * spb + 2.5) * rate), rate);
    const keep = { ctx: this.ctx, master: this.master, song: this.song, voices: this.voices, anchorTime: this.anchorTime, anchorBeat: this.anchorBeat, scheduledUntil: this.scheduledUntil, loop: this.loop };
    // Swap in the offline context just long enough to schedule every note (no await in between), then swap back.
    try {
      this.ctx = off; this.master = off.createGain(); this.master.gain.value = this.volume; this.master.connect(off.destination);
      this.voices = new Set(); this.song = song; this.anchorTime = 0.05; this.anchorBeat = 0; this.scheduledUntil = 0; this.loop = false;
      this.fill(len, true);
    } finally { Object.assign(this, keep); }
    return wavBlob(await off.startRendering());
  }

  async play(fromBeat = null) {
    await this.unlock(); await this.loadFor(this.song);
    if (fromBeat !== null) this.anchorBeat = fromBeat;
    this.anchorTime = this.ctx.currentTime + 0.05; this.scheduledUntil = this.anchorBeat; this.playing = true;
    clearInterval(this.timer); this.timer = setInterval(() => this.schedule(), 25); this.schedule();
  }
  pause() {
    if (!this.playing) return;
    this.anchorBeat = this.beat(); this.playing = false; clearInterval(this.timer); this.silence();
  }
  stop() { this.pause(); this.anchorBeat = 0; }
  seek(beat) {
    const was = this.playing; if (was) this.pause();
    this.anchorBeat = Math.max(0, Math.min(beat, totalBeats(this.song)));
    if (was) this.play();
  }
  // Tempo change keeps the car where it is; only the speed from now on changes.
  retime() { if (this.playing) { const b = this.rawBeat(); this.anchorBeat = b; this.anchorTime = this.ctx.currentTime; this.scheduledUntil = Math.max(this.scheduledUntil, b); } }

  schedule() {
    if (!this.playing) return;
    const song = this.song, spb = 60 / song.bpm, len = totalBeats(song);
    this.fill(this.rawBeat() + 0.15 / spb);
  }
  // Schedule every note up to a beat. Offline (for a download) the song simply stops at its end.
  fill(horizon, offline = false) {
    const song = this.song, spb = 60 / song.bpm, len = totalBeats(song);
    while (this.scheduledUntil < horizon) {
      const from = this.scheduledUntil, to = Math.min(horizon, Math.floor(from / len + 1) * len);
      const lap = Math.floor(from / len) * len;
      const at = s => this.anchorTime + (s - this.anchorBeat) * spb;
      const level = beat => DYNAMICS[song.dyn?.[Math.floor(beat / BEATS_PER_BAR)] || 2].gain;
      for (const n of song.melody) {
        const s = lap + n.start;
        if (s >= from && s < to) this.playNote(n.midi, n.dur * spb * 0.97, at(s), song.instrument, 0.95 * level(n.start));
      }
      // Beat layer: claps or drums, a little stronger on the first beat of each bar.
      for (const h of beatHits(song)) {
        const s = lap + h.beat;
        if (s >= from && s < to) this.playHit(h.kind, at(s), h.gain * Math.max(0.6, level(Math.floor(h.beat))));
      }
      // Voices: bass on double bass, accompaniment on harp (both from the chords),
      // harmony on the melody's own instrument, following the melody.
      for (const [voice, inst, gain] of [['bass', 'bass', 0.6], ['chords', 'harp', 0.34], ['harmony', song.instrument, 0.5]]) {
        for (const n of voiceNotes(song, voice)) {
          const s = lap + n.start;
          if (s >= from && s < to) for (const m of n.chord || [n.midi]) this.playNote(m, n.dur * spb * 0.95, at(s), inst, (n.chord ? gain * 0.62 : gain) * level(n.start));
        }
      }
      // Chords: held under the melody for the whole bar, unless the accompaniment is playing them in a rhythm.
      if (!song.voices?.chords) (song.chords || []).forEach((id, bar) => {
        const ch = CHORDS[id]; if (!ch) return;
        const s = lap + bar * BEATS_PER_BAR;
        if (s >= from && s < to) for (const midi of ch.notes) this.playNote(midi, BEATS_PER_BAR * spb * 0.98, at(s), 'piano', 0.26 * level(bar * BEATS_PER_BAR));
      });
      this.scheduledUntil = to;
      if (!this.loop && to >= len) {
        if (offline) break;
        const endIn = (len - this.rawBeat()) * spb;
        clearInterval(this.timer);
        setTimeout(() => { if (this.playing) { this.anchorBeat = len; this.playing = false; this.onEnd && this.onEnd(); } }, Math.max(0, endIn * 1000 + 600));
        break;
      }
    }
  }
}

function wavBlob(buf) {
  const ch = buf.numberOfChannels, n = buf.length, data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, t) => { for (let i = 0; i < t.length; i++) data.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); data.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, buf.sampleRate, true);
  data.setUint32(28, buf.sampleRate * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  str(36, 'data'); data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) { const v = Math.max(-1, Math.min(1, chans[c][i])); data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([data], { type: 'audio/wav' });
}

// Park music: a light, bouncy original loop for the park and the setup screens, plus now and then the far-off
// screams and cheers of other visitors on the rides. It all stops while your own song plays (stations and rides),
// so it never mixes with the music you are building. Made from the piano and xylophone samples and a little synthesis.
const BGM = {
  bpm: 124,
  // Eight bars: C, G, Am, F, C, G, F, G.
  chords: [[48, 60, 64, 67], [43, 59, 62, 67], [45, 60, 64, 69], [41, 60, 65, 69], [48, 60, 64, 67], [43, 59, 62, 67], [41, 60, 65, 69], [43, 59, 62, 67]],
  // A skipping tune in eighth notes ([midi, eighths], 0 = rest), 64 eighths long.
  tune: [[76, 1], [79, 1], [84, 2], [83, 1], [81, 1], [79, 2], [74, 1], [76, 1], [79, 2], [0, 2], [76, 2],
    [72, 1], [76, 1], [81, 2], [79, 1], [77, 1], [76, 2], [77, 1], [76, 1], [74, 2], [0, 2], [72, 2],
    [76, 1], [79, 1], [84, 2], [83, 1], [81, 1], [79, 2], [81, 1], [79, 1], [77, 2], [76, 2], [74, 2],
    [72, 1], [74, 1], [76, 2], [77, 1], [76, 1], [74, 2], [71, 1], [72, 1], [74, 2], [0, 2], [67, 2]],
};
// Levels from the menu, 0 to 1: the music loop and the crowd sounds are set apart.
Engine.prototype.setParkLevels = function (music, crowd) {
  this.musicVol = music; this.crowdVol = crowd;
  if (this.musicWanted !== undefined) this.setMusic(this.musicWanted);
};
// fade: seconds to fade out over (boarding the coaster); otherwise the music stops quickly.
Engine.prototype.setMusic = function (on, fade = 0) {
  this.musicWanted = on;
  if (!this.ctx || !this.buffers.piano) return;
  if (!this.buffers.xylophone && !this.loadingXylo) { this.loadingXylo = true; this.loadInstrument('xylophone').catch(() => {}); }
  if (!this.bgmGain) { this.bgmGain = this.ctx.createGain(); this.bgmGain.gain.value = 0; this.bgmGain.connect(this.master); }
  if (!this.crowdGain) { this.crowdGain = this.ctx.createGain(); this.crowdGain.gain.value = 0; this.crowdGain.connect(this.master); }
  const music = this.musicVol ?? 0.7, crowd = this.crowdVol ?? 1, t = this.ctx.currentTime;
  on = on && (music > 0 || crowd > 0);
  // Music tops out at 0.5 (the default, 70 %, is 0.35); the crowd keeps its earlier level, 0.5, at 100 %.
  const fadeTo = (param, v, tc) => { param.cancelScheduledValues(t); if (!on && fade) { param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(0, t + fade); } else param.setTargetAtTime(v, t, tc); };
  fadeTo(this.bgmGain.gain, on ? 0.5 * music : 0, on ? 0.5 : 0.2);
  fadeTo(this.crowdGain.gain, on ? 0.5 * crowd : 0, 0.2);
  if (on && !this.bgmTimer) {
    this.bgmStart = t + 0.1; this.bgmUntil = 0; this.nextCrowd = t + 6 + Math.random() * 6;
    this.bgmTimer = setInterval(() => this.scheduleMusic(), 120); this.scheduleMusic();
  }
  if (!on && this.bgmTimer && fade) { clearTimeout(this.fadeT); this.fadeT = setTimeout(() => { if (!this.musicWanted && this.bgmTimer) { clearInterval(this.bgmTimer); this.bgmTimer = null; } }, fade * 1000); }
  else if (!on && this.bgmTimer) { clearInterval(this.bgmTimer); this.bgmTimer = null; } // notes already queued fade out with the gain
};
Engine.prototype.scheduleMusic = function () {
  if (!this.bgmTimer) return;
  const spb = 60 / BGM.bpm, len = BGM.chords.length * 4, now = (this.ctx.currentTime - this.bgmStart) / spb, horizon = now + 1.0 / spb;
  if (!this.tuneAt) { this.tuneAt = new Map(); let e = 0; for (const [m, d] of BGM.tune) { if (m) this.tuneAt.set(e, [m, d]); e += d; } }
  while (this.bgmUntil < horizon) {
    const beat = this.bgmUntil, inLap = beat - Math.floor(beat / len) * len, bar = Math.floor(inLap / 4), ch = BGM.chords[bar], at = this.bgmStart + beat * spb;
    const step = Math.round((inLap % 4) * 2), eighth = Math.round(inLap * 2); // eighth-note step in the bar, and in the loop
    // Bouncy bass: root, octave, fifth.
    const bass = { 0: ch[0], 3: ch[0] + 12, 4: ch[0] + 7, 6: ch[0] }[step];
    if (bass) this.bgmNote('piano', bass, spb * 0.45, at, 0.32);
    // Off-beat chord stabs.
    if (step % 2 === 1) for (const m of ch.slice(1)) this.bgmNote('piano', m, spb * 0.22, at, 0.075);
    // The tune on xylophone (piano until the xylophone has loaded).
    const n = this.tuneAt.get(eighth); if (n) this.bgmNote(this.buffers.xylophone ? 'xylophone' : 'piano', n[0], n[1] * spb * 0.45, at, 0.24);
    // A soft shaker on every eighth, a touch louder on the off-beats.
    this.bgmShaker(at, step % 2 ? 0.05 : 0.025);
    this.bgmUntil += 0.5;
  }
  // Now and then: other visitors screaming on the coaster, or a cheer from the crowd.
  if (this.ctx.currentTime > this.nextCrowd) { Math.random() < 0.65 ? this.screams() : this.cheer(); this.nextCrowd = this.ctx.currentTime + 9 + Math.random() * 12; }
};
Engine.prototype.bgmNote = function (inst, midi, durSec, when, gain) {
  const bank = this.buffers[inst]; if (!bank) return;
  let best = null; for (const m of bank.keys()) if (best === null || Math.abs(m - midi) < Math.abs(best - midi)) best = m;
  const src = this.ctx.createBufferSource(); src.buffer = bank.get(best); src.playbackRate.value = Math.pow(2, (midi - best) / 12);
  const g = this.ctx.createGain(), t0 = Math.max(when, this.ctx.currentTime), end = t0 + durSec;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.006); g.gain.setValueAtTime(gain, end); g.gain.exponentialRampToValueAtTime(0.0005, end + 0.35);
  src.connect(g); g.connect(this.bgmGain); src.start(t0); src.stop(end + 0.4); src.onended = () => g.disconnect();
};
Engine.prototype.noiseBuf = function () {
  if (!this.noise) { const n = this.ctx.sampleRate * 0.2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; this.noise = b; }
  if (!this.longNoise) { const n = this.ctx.sampleRate * 2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; this.longNoise = b; }
};
Engine.prototype.bgmShaker = function (when, gain) {
  this.noiseBuf();
  const t = Math.max(when, this.ctx.currentTime), src = this.ctx.createBufferSource(); src.buffer = this.noise;
  const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6000;
  const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.07);
  src.connect(hp); hp.connect(g); g.connect(this.bgmGain); src.start(t); src.stop(t + 0.09);
};
// One far-off voice: a sung vowel (two formants) that sweeps up and falls, like "wheee!" or "woo-hoo!".
Engine.prototype.voice = function (t, { f0, peak, dur, vowel = 'ee', gain = 0.12, pan = 0 }) {
  const c = this.ctx, osc = c.createOscillator(); osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(f0, t); osc.frequency.exponentialRampToValueAtTime(peak, t + dur * 0.3); osc.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + dur);
  const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 6 + Math.random() * 2; lg.gain.value = peak * 0.025; lfo.connect(lg); lg.connect(osc.frequency);
  const F = vowel === 'oo' ? [380, 900] : vowel === 'ah' ? [800, 1300] : [320, 2400];
  const out = c.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(gain, t + 0.06); out.gain.setValueAtTime(gain, t + dur * 0.7); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [f, q, k] of [[F[0], 6, 1], [F[1], 9, 0.55]]) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const kg = c.createGain(); kg.gain.value = k; osc.connect(bp); bp.connect(kg); kg.connect(out); }
  // Far away: softened and placed to one side.
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
  const panner = c.createStereoPanner ? c.createStereoPanner() : null; if (panner) panner.pan.value = pan;
  out.connect(lp); if (panner) { lp.connect(panner); panner.connect(this.crowdGain); } else lp.connect(this.crowdGain);
  osc.start(t); lfo.start(t); osc.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
};
// A coaster full of riders going over a drop: a few "wheee!"s, one after another.
Engine.prototype.screams = function () {
  const t = this.ctx.currentTime + 0.05, pan = Math.random() * 1.4 - 0.7, n = 2 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const f0 = 230 + Math.random() * 220;
    this.voice(t + k * (0.08 + Math.random() * 0.15), { f0, peak: f0 * (1.8 + Math.random() * 0.6), dur: 1.0 + Math.random() * 0.6, vowel: Math.random() < 0.5 ? 'ee' : 'ah', gain: 0.1, pan: pan + (Math.random() - 0.5) * 0.3 });
  }
};
// A cheer from a crowd: a swell of noise shaped like voices, with a couple of "woo-hoo!"s on top.
Engine.prototype.cheer = function () {
  this.noiseBuf();
  const c = this.ctx, t = c.currentTime + 0.05, pan = Math.random() * 1.4 - 0.7;
  const src = c.createBufferSource(); src.buffer = this.longNoise;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.8;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
  const panner = c.createStereoPanner ? c.createStereoPanner() : null; if (panner) panner.pan.value = pan;
  src.connect(bp); bp.connect(g); if (panner) { g.connect(panner); panner.connect(this.crowdGain); } else g.connect(this.crowdGain);
  src.start(t); src.stop(t + 1.9);
  for (let k = 0; k < 3; k++) { const f0 = 260 + Math.random() * 180; this.voice(t + 0.1 + k * 0.22, { f0, peak: f0 * 1.5, dur: 0.45, vowel: 'oo', gain: 0.08, pan }); this.voice(t + 0.32 + k * 0.22, { f0: f0 * 1.2, peak: f0 * 1.9, dur: 0.5, vowel: 'oo', gain: 0.08, pan }); }
};

export const engine = new Engine();
