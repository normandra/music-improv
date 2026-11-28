/**
 * Synthesized jazz walking bass, swung ride cymbal, and optional guitar comping
 * lookahead scheduler built on top of GuitarSynth's Web Audio context.
 */

import { CHORD_QUALITIES } from '../theory/chords.js';
import { midiToFreq, normalizePc } from '../theory/music.js';

export class BackingTrack {
  constructor(synth) {
    this.synth = synth;
    this.playing = false;
    this.bpm = 104;
    this.beatsPerChord = 4;
    this.mixer = { bass: true, ride: true, comp: true };

    this.chords = [];
    this.getVoicingAt = null;
    this.onChordChange = null;
    this.onBeat = null;

    this._timerId = null;
    this._uiTimers = new Set();
    this._nextBeatTime = 0;
    this._globalBeat = 0;
    this._noiseBuffer = null;
  }

  isPlaying() {
    return this.playing;
  }

  setBpm(bpm) {
    this.bpm = Math.max(52, Math.min(200, Number(bpm) || 104));
  }

  setBeatsPerChord(beats) {
    this.beatsPerChord = beats === 2 ? 2 : 4;
  }

  setMixer(partial) {
    this.mixer = { ...this.mixer, ...partial };
  }

  start({
    chords,
    startChordIdx = 0,
    bpm = this.bpm,
    beatsPerChord = this.beatsPerChord,
    getVoicingAt = null,
    onChordChange = null,
    onBeat = null,
  }) {
    this.stop();
    if (!chords || chords.length === 0) return;

    this.chords = chords;
    this.bpm = Math.max(52, Math.min(200, Number(bpm) || 104));
    this.beatsPerChord = beatsPerChord === 2 ? 2 : 4;
    this.getVoicingAt = getVoicingAt;
    this.onChordChange = onChordChange;
    this.onBeat = onBeat;

    const ctx = this.synth._ensureContext();
    if (!ctx) return;

    this.playing = true;
    this._globalBeat = Math.max(0, startChordIdx) * this.beatsPerChord;
    this._nextBeatTime = ctx.currentTime + 0.05;

    this._timerId = setInterval(() => this._scheduler(), 40);
    this._scheduler();
  }

  stop() {
    this.playing = false;
    if (this._timerId !== null) {
      clearInterval(this._timerId);
      this._timerId = null;
    }
    for (const id of this._uiTimers) {
      clearTimeout(id);
    }
    this._uiTimers.clear();
  }

  _scheduler() {
    if (!this.playing || !this.synth.ctx) return;
    const ctx = this.synth.ctx;
    const lookahead = 0.14;
    const secPerBeat = 60 / this.bpm;

    while (this._nextBeatTime < ctx.currentTime + lookahead) {
      this._scheduleBeat(this._globalBeat, this._nextBeatTime, secPerBeat);
      this._nextBeatTime += secPerBeat;
      this._globalBeat++;
    }
  }

  _scheduleBeat(globalBeat, time, secPerBeat) {
    const chordIdx = Math.floor(globalBeat / this.beatsPerChord) % this.chords.length;
    const nextChordIdx = (chordIdx + 1) % this.chords.length;
    const beatInBar = globalBeat % this.beatsPerChord;
    const chord = this.chords[chordIdx];
    const nextChord = this.chords[nextChordIdx];

    if (this.mixer.bass) {
      const bassMidi = this._pickWalkingBassMidi(chord, nextChord, beatInBar);
      this._playBassNote(bassMidi, time, secPerBeat * 0.92);
    }

    if (this.mixer.ride) {
      this._playRide(time, beatInBar === 0 ? 0.15 : 0.1);
      // Jazz triplet swing skip beat on beat 2 & beat 4
      if (beatInBar === 1 || beatInBar === 3) {
        this._playRide(time + secPerBeat * (2 / 3), 0.075);
      }
    }

    if (this.mixer.comp && this.getVoicingAt && !this.synth.isMuted()) {
      if (beatInBar === 0 || (this.beatsPerChord >= 4 && beatInBar === 1)) {
        const voicing = this.getVoicingAt(chordIdx);
        if (voicing && voicing.notes) {
          const delaySec =
            beatInBar === 0
              ? Math.max(0, time - this.synth.ctx.currentTime)
              : Math.max(0, time + secPerBeat * (2 / 3) - this.synth.ctx.currentTime);
          const gain = beatInBar === 0 ? 0.25 : 0.17;
          const midis = voicing.notes.map((n) => n.midi).sort((a, b) => a - b);
          midis.forEach((m, idx) => {
            this.synth.playNote(m, {
              gain,
              duration: beatInBar === 0 ? secPerBeat * 1.4 : secPerBeat * 0.6,
              delay: delaySec + idx * 0.025,
            });
          });
        }
      }
    }

    // Schedule synchronized UI callback
    const msUntilBeat = Math.max(0, (time - this.synth.ctx.currentTime) * 1000);
    const tid = setTimeout(() => {
      this._uiTimers.delete(tid);
      if (!this.playing) return;
      if (beatInBar === 0 && this.onChordChange) {
        this.onChordChange(chordIdx);
      }
      if (this.onBeat) {
        this.onBeat(beatInBar, chordIdx);
      }
    }, msUntilBeat);
    this._uiTimers.add(tid);
  }

  _rootToBassMidi(pc) {
    // Keep upright bass cleanly between E1 (28) and Eb2 (39) / G2 (43)
    let midi = 28 + normalizePc(pc - 4);
    if (midi < 28) midi += 12;
    if (midi > 40) midi -= 12;
    return midi;
  }

  _pickWalkingBassMidi(chord, nextChord, beatInBar) {
    const q = CHORD_QUALITIES[chord.qualityId] || CHORD_QUALITIES.maj7;
    const rootMidi = this._rootToBassMidi(chord.rootPc);

    if (beatInBar === 0) return rootMidi;

    if (beatInBar === this.beatsPerChord - 1) {
      // Approach note a half-step above or below next chord's root
      const nextRoot = this._rootToBassMidi(nextChord.rootPc);
      if (nextRoot === rootMidi) return rootMidi + 7;
      return nextRoot > rootMidi ? nextRoot - 1 : nextRoot + 1;
    }

    if (beatInBar === 1) {
      const thirdSemi = q.intervals[1] ?? 4;
      return rootMidi + thirdSemi;
    }

    const fifthSemi = q.intervals[2] ?? 7;
    return rootMidi + fifthSemi;
  }

  _playBassNote(midi, time, dur) {
    if (this.synth.isMuted() || !this.synth.ctx || !this.synth.masterGain) return;
    const ctx = this.synth.ctx;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.frequency.exponentialRampToValueAtTime(190, time + Math.min(dur, 0.35));

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.32, time + 0.015);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.synth.masterGain);

    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  _getNoiseBuffer() {
    const ctx = this.synth.ctx;
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buf;
    return buf;
  }

  _playRide(time, gainAmount) {
    if (this.synth.isMuted() || !this.synth.ctx || !this.synth.masterGain) return;
    const ctx = this.synth.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer();

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(5800, time);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(8400, time);
    bp.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainAmount, time + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0005, time + 0.11);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(env);
    env.connect(this.synth.masterGain);

    src.start(time);
    src.stop(time + 0.12);
  }
}
