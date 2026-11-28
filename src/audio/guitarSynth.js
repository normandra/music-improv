/**
 * Web Audio Karplus-Strong guitar synthesizer with jazz/acoustic tone profiles,
 * chord strumming, arpeggiation, and subtle metronome/feedback sounds.
 */

import { midiToFreq } from '../theory/music.js';

export class GuitarSynth {
  constructor({ muted = false, tone = 'jazz' } = {}) {
    this.ctx = null;
    this.masterGain = null;
    this.toneFilter = null;
    this.bufferCache = new Map();
    this.muted = Boolean(muted);
    this.tone = tone === 'acoustic' ? 'acoustic' : 'jazz';
  }

  _ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      this.toneFilter = this.ctx.createBiquadFilter();
      this.toneFilter.type = 'lowpass';
      this.toneFilter.Q.value = 0.7;
      this.toneFilter.frequency.value = this.tone === 'jazz' ? 2100 : 4800;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;

      this.toneFilter.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.015);
    }
  }

  isMuted() {
    return this.muted;
  }

  setTone(tone) {
    this.tone = tone === 'acoustic' ? 'acoustic' : 'jazz';
    if (this.toneFilter && this.ctx) {
      this.toneFilter.frequency.setTargetAtTime(
        this.tone === 'jazz' ? 2100 : 4800,
        this.ctx.currentTime,
        0.02
      );
    }
  }

  getTone() {
    return this.tone;
  }

  _getPluckBuffer(midi) {
    const key = `${midi}:${this.tone}`;
    if (this.bufferCache.has(key)) {
      return this.bufferCache.get(key);
    }

    const ctx = this.ctx;
    const sampleRate = ctx.sampleRate;
    const freq = midiToFreq(midi);
    const period = Math.max(8, Math.round(sampleRate / freq));
    const duration = 2.4;
    const totalSamples = Math.floor(sampleRate * duration);

    const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
    const data = buffer.getChannelData(0);

    // Seed noise burst, softened for warm jazz tone
    const seed = new Float32Array(period);
    let prevSeed = 0;
    const smoothing = this.tone === 'jazz' ? 0.58 : 0.25;
    for (let i = 0; i < period; i++) {
      const white = Math.random() * 2 - 1;
      prevSeed = prevSeed * smoothing + white * (1 - smoothing);
      seed[i] = prevSeed;
    }

    // Slightly faster damping on upper strings for natural acoustic decay
    const decay = Math.max(0.986, Math.min(0.9965, 0.9968 - (midi - 40) * 0.00018));
    let ptr = 0;
    let lastSample = seed[period - 1];

    for (let i = 0; i < totalSamples; i++) {
      if (i < period) {
        data[i] = seed[i];
      } else {
        const curr = seed[ptr];
        const nextVal = 0.5 * (curr + lastSample) * decay;
        seed[ptr] = nextVal;
        lastSample = curr;
        data[i] = nextVal;
        ptr = (ptr + 1) % period;
      }
    }

    // Gentle fade-out at tail to prevent click
    const fadeSamples = Math.min(2048, totalSamples);
    for (let i = 0; i < fadeSamples; i++) {
      data[totalSamples - 1 - i] *= i / fadeSamples;
    }

    this.bufferCache.set(key, buffer);
    return buffer;
  }

  playNote(midi, { gain = 0.55, duration = 2.1, delay = 0 } = {}) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const startTime = ctx.currentTime + Math.max(0, delay);
    const src = ctx.createBufferSource();
    src.buffer = this._getPluckBuffer(midi);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(gain, startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    src.connect(env);
    env.connect(this.toneFilter);

    src.start(startTime);
    src.stop(startTime + duration + 0.05);
  }

  strumChord(notes, { direction = 'down', strumMs = 40 } = {}) {
    if (this.muted || !notes || notes.length === 0) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const midis = notes
      .map((n) => (typeof n === 'number' ? n : n.midi))
      .filter((m) => Number.isFinite(m))
      .sort((a, b) => (direction === 'up' ? b - a : a - b));

    const perNoteGain = Math.min(0.45, 1.3 / Math.max(1, midis.length));
    midis.forEach((midi, idx) => {
      this.playNote(midi, {
        gain: perNoteGain,
        duration: 2.3,
        delay: (idx * strumMs) / 1000,
      });
    });
  }

  arpeggiateChord(notes, { stepMs = 190 } = {}) {
    if (this.muted || !notes || notes.length === 0) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const midis = notes
      .map((n) => (typeof n === 'number' ? n : n.midi))
      .filter((m) => Number.isFinite(m))
      .sort((a, b) => a - b);

    midis.forEach((midi, idx) => {
      this.playNote(midi, {
        gain: 0.45,
        duration: 1.9,
        delay: (idx * stepMs) / 1000,
      });
    });
  }

  playClick(accent = false) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1120 : 820, now);
    osc.frequency.exponentialRampToValueAtTime(accent ? 540 : 410, now + 0.035);

    env.gain.setValueAtTime(accent ? 0.24 : 0.14, now);
    env.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playFeedback(type = 'correct') {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (type === 'correct') {
      [880, 1108.73].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        env.gain.setValueAtTime(0.001, now + i * 0.055);
        env.gain.linearRampToValueAtTime(0.09, now + i * 0.055 + 0.01);
        env.gain.exponentialRampToValueAtTime(0.0005, now + i * 0.055 + 0.16);
        osc.connect(env);
        env.connect(this.masterGain);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.18);
      });
    } else {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.linearRampToValueAtTime(145, now + 0.14);
      env.gain.setValueAtTime(0.12, now);
      env.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);
      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  }
}
