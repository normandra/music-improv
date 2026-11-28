/**
 * Real-guitar live pitch detection via YIN autocorrelation algorithm.
 * detectPitchYin() is pure and unit-testable without browser AudioContext.
 */

export function detectPitchYin(
  samples,
  sampleRate,
  { minFreq = 75, maxFreq = 1350, threshold = 0.14, minRms = 0.012 } = {}
) {
  if (!samples || samples.length < 64 || !sampleRate) return null;

  const n = samples.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / n);
  if (rms < minRms) return null;

  const halfLen = Math.floor(n / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfLen - 2, Math.floor(sampleRate / minFreq));
  if (maxTau <= minTau) return null;

  const diff = new Float32Array(maxTau + 2);
  const cmnd = new Float32Array(maxTau + 2);
  cmnd[0] = 1;

  let runningSum = 0;
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let acc = 0;
    for (let j = 0; j < halfLen; j++) {
      const d = samples[j] - samples[j + tau];
      acc += d * d;
    }
    diff[tau] = acc;
    runningSum += acc;
    cmnd[tau] = runningSum > 0 ? (acc * tau) / runningSum : 1;
  }

  let bestTau = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) {
        tau++;
      }
      bestTau = tau;
      break;
    }
  }

  if (bestTau === -1) {
    let minVal = Infinity;
    let minIdx = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmnd[tau] < minVal) {
        minVal = cmnd[tau];
        minIdx = tau;
      }
    }
    if (minIdx !== -1 && minVal < 0.24) {
      bestTau = minIdx;
    } else {
      return null;
    }
  }

  // Parabolic interpolation around bestTau
  let refinedTau = bestTau;
  if (bestTau > 1 && bestTau < maxTau) {
    const s0 = cmnd[bestTau - 1];
    const s1 = cmnd[bestTau];
    const s2 = cmnd[bestTau + 1];
    const denom = 2 * s1 - s2 - s0;
    if (Math.abs(denom) > 1e-6) {
      refinedTau = bestTau + (s2 - s0) / (2 * denom);
    }
  }

  const freq = sampleRate / refinedTau;
  if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) return null;

  const midiFloat = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const pc = ((midi % 12) + 12) % 12;
  const clarity = Math.max(0, Math.min(1, 1 - cmnd[bestTau]));

  return { freq, midi, pc, cents, clarity, rms };
}

export class MicPitchDetector {
  constructor({ onReading = null, onStableNote = null, onError = null, onStateChange = null } = {}) {
    this.onReading = onReading;
    this.onStableNote = onStableNote;
    this.onError = onError;
    this.onStateChange = onStateChange;

    this.active = false;
    this.stream = null;
    this.ctx = null;
    this.source = null;
    this.analyser = null;
    this.buffer = null;
    this.rafId = null;

    this._streakMidi = null;
    this._streakCount = 0;
    this._lastEmitMidi = null;
    this._lastEmitAt = 0;
    this._quietSinceEmit = true;
    this._prevRms = 0;
  }

  isActive() {
    return this.active;
  }

  async start() {
    if (this.active) return true;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      if (this.onError) this.onError('Microphone capture is not supported in this browser.');
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      this.source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.source.connect(this.analyser);
      this.buffer = new Float32Array(this.analyser.fftSize);

      this.active = true;
      this._streakMidi = null;
      this._streakCount = 0;
      this._quietSinceEmit = true;
      if (this.onStateChange) this.onStateChange(true);

      this._loop();
      return true;
    } catch (err) {
      this.stop();
      const msg =
        err && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access in your browser to play with a real guitar.'
          : `Unable to start microphone: ${err?.message || 'Permission or device error'}`;
      if (this.onError) this.onError(msg);
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.source = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.buffer = null;
    if (this.onReading) this.onReading(null);
    if (this.onStateChange) this.onStateChange(false);
  }

  _loop() {
    if (!this.active || !this.analyser || !this.buffer) return;

    this.analyser.getFloatTimeDomainData(this.buffer);
    const reading = detectPitchYin(this.buffer, this.ctx.sampleRate);

    if (this.onReading) {
      this.onReading(reading);
    }

    if (!reading) {
      this._streakMidi = null;
      this._streakCount = 0;
      this._quietSinceEmit = true;
      this._prevRms = 0;
    } else {
      const isReAttack = this._prevRms > 0 && reading.rms > this._prevRms * 1.75;
      this._prevRms = this._prevRms * 0.7 + reading.rms * 0.3;

      if (reading.midi === this._streakMidi) {
        this._streakCount++;
      } else {
        this._streakMidi = reading.midi;
        this._streakCount = 1;
      }

      if (this._streakCount >= 3 && reading.clarity >= 0.82) {
        const now = Date.now();
        const cooldownOk = now - this._lastEmitAt > 620;
        const pitchChanged = reading.midi !== this._lastEmitMidi;
        if (cooldownOk && (pitchChanged || this._quietSinceEmit || isReAttack)) {
          this._lastEmitMidi = reading.midi;
          this._lastEmitAt = now;
          this._quietSinceEmit = false;
          if (this.onStableNote) {
            this.onStableNote(reading);
          }
        }
      }
    }

    this.rafId = requestAnimationFrame(() => this._loop());
  }
}
