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
    const horizon = this.rawBeat() + 0.15 / spb;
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
        const endIn = (len - this.rawBeat()) * spb;
        clearInterval(this.timer);
        setTimeout(() => { if (this.playing) { this.anchorBeat = len; this.playing = false; this.onEnd && this.onEnd(); } }, Math.max(0, endIn * 1000 + 600));
        break;
      }
    }
  }
}

export const engine = new Engine();
