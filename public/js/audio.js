// Music engine: sampled instruments + a beat clock. The audio clock is the single source of time.
import { INSTRUMENTS } from './config.js';
import { totalBeats } from './song.js';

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
  playClap(when = 0) {
    if (!this.clap) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.clap; const g = this.ctx.createGain(); g.gain.value = 0.6;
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
    await this.unlock(); await this.loadInstrument(this.song.instrument);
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
      for (const n of song.melody) {
        const s = lap + n.start;
        if (s >= from && s < to) this.playNote(n.midi, n.dur * spb * 0.97, this.anchorTime + (s - this.anchorBeat) * spb, song.instrument);
      }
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
