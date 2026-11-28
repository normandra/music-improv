/**
 * Mode 3: Improv & Standards Studio
 * Sub-tabs:
 *  1. Pentatonic + Targets (overlay pentatonic box + outside 3rd/7th chord targets)
 *  2. Guide-Tone Lines (2-note 3rd & 7th voice-leading on strings 4-3 or 3-2)
 *  3. Chart & Backing Loop (custom jazz chart parser + walking bass/ride/comp track)
 */

import {
  JAZZ_KEYS,
  formatNoteName,
  formatNoteWithOctave,
  getStringInfo,
  normalizePc,
} from '../theory/music.js';
import {
  CHORD_QUALITIES,
  findNearestVoicing,
  mapQualityForFamily,
} from '../theory/chords.js';
import {
  PENTATONIC_BOXES,
  analyzePentatonicChordOverlay,
  solveGuideToneLines,
} from '../theory/scales.js';
import { CHART_PRESETS, parseChordChart } from '../theory/chartParser.js';
import { BackingTrack } from '../audio/backingTrack.js';
import { saveSettings } from '../state/storage.js';
import { FretboardView } from '../components/fretboard.js';

export class ImprovStudio {
  constructor(rootEl, { synth, settings, session, micActive = false, onSettingsUpdate }) {
    this.rootEl = rootEl;
    this.synth = synth;
    this.settings = settings;
    this.session = session || { attempts: 0, correct: 0 };
    this.micActive = micActive;
    this.onSettingsUpdate = onSettingsUpdate;

    this.backing = new BackingTrack(synth);
    this.subTab = 'pentatonic'; // 'pentatonic' | 'guidetones' | 'chart'
    this.mixerOpen = false;
    this.editorOpen = false;

    const initialPreset = CHART_PRESETS[1]; // Autumn Leaves (Gm)
    const parsedInit = parseChordChart(initialPreset.chart);

    this.state = {
      presetId: initialPreset.id,
      chartText: initialPreset.chart,
      chords: parsedInit.chords,
      parseErrors: [],
      stepIndex: 0,
      beatInBar: 0,
      bpm: 104,
      beatsPerChord: 4,

      // Pentatonic + Targets
      pentKeyPc: initialPreset.pentKeyPc,
      pentMode: initialPreset.pentMode,
      pentBoxIdx: 1,
      showExtensions: false,
      micHitBanner: '',

      // Guide-Tone Lines
      guidePair: '4-3',
      guideStartOpt: 0,
      guideQuizHide: false,
      guideRevealed: true,
      guideLines: [],
      guideMicMatchedPcs: new Set(),

      // Chart & Backing overlay
      chartOverlay: 'drop2', // 'drop2' | 'triads' | 'shell' | 'guidetones' | 'pentatonic'
      voiceLedChords: [],
      customName: '',
    };

    this._docClickHandler = () => {
      if (this.mixerOpen) {
        this.mixerOpen = false;
        const pop = this.rootEl.querySelector('#imp-mixer-popover');
        if (pop) pop.classList.add('hidden');
      }
    };
    document.addEventListener('click', this._docClickHandler);

    this._recomputeDerived();
    this.fretboard = null;
    this._renderShell();
    this._refreshAll();
  }

  destroy() {
    this.backing.stop();
    document.removeEventListener('click', this._docClickHandler);
    this.rootEl.replaceChildren();
  }

  setNotation(notation) {
    this.settings = { ...this.settings, notation };
    this._recomputeDerived();
    this._refreshAll();
  }

  setMicActive(active) {
    this.micActive = Boolean(active);
    this._renderStage();
  }

  onMicNote(reading) {
    if (!reading) return;
    const notation = this.settings.notation;

    if (this.subTab === 'pentatonic') {
      const chord = this.state.chords[this.state.stepIndex];
      if (!chord) return;
      const analysis = analyzePentatonicChordOverlay({
        keyPc: this.state.pentKeyPc,
        mode: this.state.pentMode,
        boxIdx: this.state.pentBoxIdx,
        chordRootPc: chord.rootPc,
        chordQualityId: chord.qualityId,
        showExtensions: this.state.showExtensions,
        notation,
      });
      const hitTone = analysis.chordTones.find((t) => t.pc === reading.pc);
      if (hitTone) {
        this.state.micHitBanner = `Mic matched ${hitTone.noteName} (${hitTone.degree} of ${analysis.chordSymbol})${!hitTone.inPentatonic ? ' ★ Outside target!' : ''}`;
      } else {
        this.state.micHitBanner = `Mic heard ${formatNoteWithOctave(reading.midi, notation)}`;
      }
      this._renderStageHead();
      return;
    }

    if (this.subTab === 'guidetones') {
      const line = this.state.guideLines[this.state.stepIndex];
      if (!line) return;
      const match = line.notes.find((n) => n.pc === reading.pc || n.midi === reading.midi);
      if (match) {
        this.state.guideMicMatchedPcs.add(match.pc);
        if (this.state.guideMicMatchedPcs.size >= line.notes.length) {
          this.state.guideRevealed = true;
          this.session.attempts++;
          this.session.correct++;
          this.synth.playFeedback('correct');
          this._renderStage();
          if (!this.backing.isPlaying()) {
            setTimeout(() => {
              if (this.subTab === 'guidetones') {
                this._stepIndex(1);
              }
            }, 900);
          }
        } else {
          this._renderStage();
        }
      }
    }
  }

  handleKeyDown(e) {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return false;
    const key = e.key.toLowerCase();

    if (key === ' ') {
      e.preventDefault();
      this._toggleLoop();
      return true;
    }
    if (key === 'arrowright') {
      this._stepIndex(1);
      return true;
    }
    if (key === 'arrowleft') {
      this._stepIndex(-1);
      return true;
    }
    if (key === 'r' && this.subTab === 'guidetones') {
      this.state.guideRevealed = true;
      const line = this.state.guideLines[this.state.stepIndex];
      if (line) this.synth.strumChord(line.notes);
      this._renderStage();
      return true;
    }
    return false;
  }

  _allChartEntries() {
    const saved = (this.settings.savedCharts || []).map((c) => ({ ...c, isCustom: true }));
    return [...CHART_PRESETS, ...saved];
  }

  _recomputeDerived() {
    const chords = this.state.chords;
    const notation = this.settings.notation;

    // Guide-tone lines
    this.state.guideLines = solveGuideToneLines({
      chords,
      stringPair: this.state.guidePair,
      startOption: this.state.guideStartOpt,
      notation,
    });

    // Voice-led chords for Chart overlay
    const familyId =
      this.state.chartOverlay === 'triads'
        ? 'triads'
        : this.state.chartOverlay === 'shell'
          ? 'shell'
          : 'drop2';
    const ssId =
      familyId === 'triads' ? '4-3-2' : familyId === 'shell' ? 'a-r37' : '4-3-2-1';

    const voiceLed = [];
    let prev = null;
    for (const c of chords) {
      const mappedQ = mapQualityForFamily(c.qualityId, familyId);
      const res = findNearestVoicing(prev, {
        familyId,
        qualityId: mappedQ,
        rootPc: c.rootPc,
        stringSetId: ssId,
        notation,
      });
      if (res.voicing) {
        voiceLed.push(res.voicing);
        prev = res.voicing;
      } else {
        voiceLed.push(null);
      }
    }
    this.state.voiceLedChords = voiceLed;

    if (this.state.stepIndex >= chords.length) {
      this.state.stepIndex = 0;
    }
  }

  _getCurrentVoicingForComp(idx) {
    if (this.subTab === 'guidetones') {
      return this.state.guideLines[idx] || null;
    }
    const v = this.state.voiceLedChords[idx];
    if (v) return v;
    return null;
  }

  _toggleLoop() {
    if (this.backing.isPlaying()) {
      this.backing.stop();
      this._renderSubtabRight();
      this._renderStageHead();
      return;
    }

    if (this.state.chords.length === 0) return;

    this.backing.start({
      chords: this.state.chords,
      startChordIdx: this.state.stepIndex,
      bpm: this.state.bpm,
      beatsPerChord: this.state.beatsPerChord,
      getVoicingAt: (idx) => this._getCurrentVoicingForComp(idx),
      onChordChange: (idx) => {
        this.state.stepIndex = idx;
        this.state.micHitBanner = '';
        this.state.guideMicMatchedPcs.clear();
        this.state.guideRevealed = !this.state.guideQuizHide;
        this._renderStage();
      },
      onBeat: (beatIdx) => {
        this.state.beatInBar = beatIdx;
        this._renderSubtabRight();
        const dots = this.rootEl.querySelector('#imp-beat-dots');
        if (dots) {
          dots.innerHTML = this._buildBeatDotsHtml();
        }
      },
    });

    this._renderSubtabRight();
    this._renderStageHead();
  }

  _stepIndex(delta) {
    if (this.state.chords.length === 0) return;
    this.state.stepIndex =
      (this.state.stepIndex + delta + this.state.chords.length) % this.state.chords.length;
    this.state.micHitBanner = '';
    this.state.guideMicMatchedPcs.clear();
    this.state.guideRevealed = !this.state.guideQuizHide;

    if (!this.backing.isPlaying()) {
      const v = this._getCurrentVoicingForComp(this.state.stepIndex);
      if (v && v.notes && (this.subTab !== 'guidetones' || this.state.guideRevealed)) {
        this.synth.strumChord(v.notes);
      }
    }
    this._renderStage();
  }

  _loadPreset(presetId) {
    const found = this._allChartEntries().find((p) => p.id === presetId);
    if (!found) return;
    const wasPlaying = this.backing.isPlaying();
    if (wasPlaying) this.backing.stop();

    const parsed = parseChordChart(found.chart);
    this.state.presetId = found.id;
    this.state.chartText = found.chart;
    this.state.chords = parsed.chords;
    this.state.parseErrors = parsed.errors;
    this.state.stepIndex = 0;
    this.state.micHitBanner = '';
    this.state.guideMicMatchedPcs.clear();

    if (typeof found.pentKeyPc === 'number') {
      this.state.pentKeyPc = found.pentKeyPc;
      this.state.pentMode = found.pentMode || 'minor';
    }

    this._recomputeDerived();
    this._refreshAll();
    if (wasPlaying) this._toggleLoop();
  }

  _renderShell() {
    this.rootEl.innerHTML = `
      <div class="improv-layout">
        <div class="subtab-bar">
          <div class="underline-tabs" role="tablist" aria-label="Improv studio modes">
            <button type="button" class="subtab-btn" data-subtab="pentatonic" role="tab">Pentatonic + Targets</button>
            <button type="button" class="subtab-btn" data-subtab="guidetones" role="tab">Guide-Tone Lines</button>
            <button type="button" class="subtab-btn" data-subtab="chart" role="tab">Chart &amp; Backing Loop</button>
          </div>
          <div class="chordlab-right-tools" id="imp-right-tools"></div>
        </div>

        <section class="stage-sheet" aria-label="Improv practice stage">
          <div class="stage-head" id="imp-stage-head"></div>
          <div class="fretboard-stage">
            <div id="imp-svg-mount" class="fretboard-mount"></div>
            <div class="fretboard-legend" id="imp-legend"></div>
          </div>
          <div class="stage-deck" id="imp-stage-deck"></div>
        </section>
      </div>
    `;

    this.fretboard = new FretboardView(this.rootEl.querySelector('#imp-svg-mount'), {
      onFretClick: (cell) => this.synth.playNote(cell.midi),
    });

    this.rootEl.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.subtab;
        if (next && next !== this.subTab) {
          this.subTab = next;
          this._refreshAll();
        }
      });
    });
  }

  _refreshAll() {
    this.rootEl.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.subtab === this.subTab);
    });
    this._renderSubtabRight();
    this._renderStage();
    this._renderDeck();
  }

  _renderSubtabRight() {
    const el = this.rootEl.querySelector('#imp-right-tools');
    if (!el) return;
    const m = this.backing.mixer;
    const playing = this.backing.isPlaying();

    el.innerHTML = `
      <span class="quiet-tag">${playing ? `Playing · ${this.state.bpm} BPM` : `${this.state.bpm} BPM · ${this.state.beatsPerChord}/bar`}</span>
      <div class="popover-anchor">
        <button type="button" class="btn-secondary btn-sm" id="imp-mixer-btn">Mixer ▾</button>
        <div class="popover-menu ${this.mixerOpen ? '' : 'hidden'}" id="imp-mixer-popover">
          <div class="popover-row popover-row-col">
            <div class="popover-row">
              <span class="popover-label">Tempo</span>
              <span class="mono-cell" id="imp-bpm-val">${this.state.bpm} BPM</span>
            </div>
            <input type="range" min="56" max="180" step="2" value="${this.state.bpm}" id="imp-bpm-range" class="range-input" />
          </div>
          <div class="popover-row">
            <span class="popover-label">Beats / Chord</span>
            <div class="pill-group" id="imp-beats-group">
              <button type="button" class="pill-btn btn-xs ${this.state.beatsPerChord === 4 ? 'is-active' : ''}" data-beats="4">4</button>
              <button type="button" class="pill-btn btn-xs ${this.state.beatsPerChord === 2 ? 'is-active' : ''}" data-beats="2">2</button>
            </div>
          </div>
          <div class="popover-divider"></div>
          <label class="popover-check">
            <input type="checkbox" id="mix-bass" ${m.bass ? 'checked' : ''} />
            <span>Walking Bass</span>
          </label>
          <label class="popover-check">
            <input type="checkbox" id="mix-ride" ${m.ride ? 'checked' : ''} />
            <span>Swing Ride Cymbal</span>
          </label>
          <label class="popover-check">
            <input type="checkbox" id="mix-comp" ${m.comp ? 'checked' : ''} />
            <span>Guitar Comp</span>
          </label>
        </div>
      </div>
    `;

    const btn = el.querySelector('#imp-mixer-btn');
    const pop = el.querySelector('#imp-mixer-popover');
    btn.onclick = (e) => {
      e.stopPropagation();
      this.mixerOpen = !this.mixerOpen;
      pop.classList.toggle('hidden', !this.mixerOpen);
    };
    pop.onclick = (e) => e.stopPropagation();

    el.querySelector('#imp-bpm-range').oninput = (e) => {
      this.state.bpm = Number(e.target.value);
      this.backing.setBpm(this.state.bpm);
      el.querySelector('#imp-bpm-val').textContent = `${this.state.bpm} BPM`;
    };

    el.querySelectorAll('#imp-beats-group button').forEach((b) => {
      b.onclick = () => {
        this.state.beatsPerChord = Number(b.dataset.beats);
        this.backing.setBeatsPerChord(this.state.beatsPerChord);
        this._renderSubtabRight();
      };
    });

    el.querySelector('#mix-bass').onchange = (e) => this.backing.setMixer({ bass: e.target.checked });
    el.querySelector('#mix-ride').onchange = (e) => this.backing.setMixer({ ride: e.target.checked });
    el.querySelector('#mix-comp').onchange = (e) => this.backing.setMixer({ comp: e.target.checked });
  }

  _buildBeatDotsHtml() {
    const total = this.state.beatsPerChord;
    const playing = this.backing.isPlaying();
    return Array.from({ length: total }, (_, i) => {
      const active = playing && i === this.state.beatInBar;
      return `<span class="beat-dot ${active ? 'is-active' : ''}"></span>`;
    }).join('');
  }

  _renderStage() {
    this._renderStageHead();
    this._updateFretboard();
  }

  _renderStageHead() {
    const headEl = this.rootEl.querySelector('#imp-stage-head');
    if (!headEl) return;

    const chords = this.state.chords;
    const chord = chords[this.state.stepIndex];
    const playing = this.backing.isPlaying();

    const stripHtml = chords
      .map((c, idx) => {
        const active = idx === this.state.stepIndex;
        return `<button type="button" class="prog-chip ${active ? 'is-active' : ''}" data-idx="${idx}">
          <span class="prog-sym">${c.displaySymbol}</span>
        </button>`;
      })
      .join('');

    let heroLeftHtml = '';
    let extraActionsHtml = '';

    if (this.subTab === 'pentatonic') {
      if (chord) {
        const analysis = analyzePentatonicChordOverlay({
          keyPc: this.state.pentKeyPc,
          mode: this.state.pentMode,
          boxIdx: this.state.pentBoxIdx,
          chordRootPc: chord.rootPc,
          chordQualityId: chord.qualityId,
          showExtensions: this.state.showExtensions,
          notation: this.settings.notation,
        });
        heroLeftHtml = `
          <div class="voicing-title-row">
            <h2 class="chord-symbol-lg">${chord.displaySymbol}</h2>
            <span class="inv-badge">${analysis.scaleLabel}</span>
            <span class="hero-meta">${this.state.micHitBanner || analysis.tip}</span>
          </div>
        `;
      }
      extraActionsHtml = `<button type="button" class="btn-secondary btn-sm" id="imp-hear-btn">Hear Chord</button>`;
    } else if (this.subTab === 'guidetones') {
      const line = this.state.guideLines[this.state.stepIndex];
      const nextLine =
        this.state.guideLines.length > 1
          ? this.state.guideLines[(this.state.stepIndex + 1) % this.state.guideLines.length]
          : null;
      if (line) {
        const nextMovements = nextLine
          ? line.notes.map((n, idx) => {
              const targetNote = nextLine.notes[idx];
              const delta = targetNote ? targetNote.fret - n.fret : 0;
              return {
                stringNum: n.stringNum,
                delta,
                label: delta === 0 ? 'common' : delta > 0 ? `+${delta}` : `${delta}`,
              };
            })
          : [];
        const motionBadges = nextMovements
          .map(
            (m) =>
              `<span class="motion-chip ${m.delta === 0 ? 'is-common' : ''}">Str ${m.stringNum}: ${m.label}</span>`
          )
          .join('');
        heroLeftHtml = `
          <div>
            <div class="voicing-title-row">
              <h2 class="chord-symbol-lg">${chord.displaySymbol}</h2>
              <span class="inv-badge">Str ${this.state.guidePair}</span>
              <span class="hero-meta">3rd &amp; 7th: <strong>${line.notes.map((n) => `${n.noteName} (${n.degree})`).join(' · ')}</strong>${nextLine ? ` · Next: ${nextLine.chordSymbol}` : ''}</span>
            </div>
            ${motionBadges ? `<div class="motion-row"><span class="quiet-tag">To ${nextLine.chordSymbol}:</span> ${motionBadges}</div>` : ''}
          </div>
        `;
      }
      extraActionsHtml = `
        <button type="button" class="btn-secondary btn-sm" id="imp-hear-btn">Hear Dyad</button>
        ${
          this.state.guideQuizHide && !this.state.guideRevealed
            ? `<button type="button" class="btn-secondary btn-sm" id="imp-rev-btn">Reveal (R)</button>`
            : ''
        }
      `;
    } else {
      const activeV = this.state.voiceLedChords[this.state.stepIndex];
      heroLeftHtml = `
        <div class="voicing-title-row">
          <h2 class="chord-symbol-lg">${chord ? chord.displaySymbol : 'Empty Chart'}</h2>
          ${
            this.state.chartOverlay !== 'guidetones' &&
            this.state.chartOverlay !== 'pentatonic' &&
            activeV
              ? `<span class="inv-badge">${activeV.inversionLabel} · Fr ${activeV.minFret}–${activeV.maxFret}</span>`
              : ''
          }
          <span class="beat-dots" id="imp-beat-dots">${this._buildBeatDotsHtml()}</span>
        </div>
      `;
      extraActionsHtml = `<button type="button" class="btn-secondary btn-sm" id="imp-hear-btn">Strum</button>`;
    }

    const prevStripScroll = headEl.querySelector('.prog-strip')?.scrollLeft || 0;
    headEl.innerHTML = `
      <div class="prog-strip" aria-label="Chart progression">${stripHtml}</div>
      <div class="explore-hero-rail">
        ${heroLeftHtml}
        <div class="panel-actions">
          <button type="button" class="btn-secondary btn-sm" id="imp-prev-btn">←</button>
          ${extraActionsHtml}
          <button type="button" class="btn-secondary btn-sm" id="imp-next-btn">→</button>
          <button type="button" class="btn-primary btn-sm ${playing ? 'is-active-danger' : ''}" id="imp-play-btn">
            ${playing ? 'Stop (Space)' : 'Play Loop (Space)'}
          </button>
        </div>
      </div>
    `;

    headEl.querySelectorAll('.prog-chip').forEach((btn) => {
      btn.onclick = () => {
        this.state.stepIndex = Number(btn.dataset.idx);
        this.state.micHitBanner = '';
        this.state.guideMicMatchedPcs.clear();
        this.state.guideRevealed = !this.state.guideQuizHide;
        const v = this._getCurrentVoicingForComp(this.state.stepIndex);
        if (v && v.notes && !this.backing.isPlaying()) this.synth.strumChord(v.notes);
        this._renderStage();
      };
    });

    headEl.querySelector('#imp-prev-btn').onclick = () => this._stepIndex(-1);
    headEl.querySelector('#imp-next-btn').onclick = () => this._stepIndex(1);
    headEl.querySelector('#imp-play-btn').onclick = () => this._toggleLoop();

    const hearBtn = headEl.querySelector('#imp-hear-btn');
    if (hearBtn) {
      hearBtn.onclick = () => {
        const v = this._getCurrentVoicingForComp(this.state.stepIndex);
        if (v && v.notes) this.synth.strumChord(v.notes);
      };
    }

    const revBtn = headEl.querySelector('#imp-rev-btn');
    if (revBtn) {
      revBtn.onclick = () => {
        this.state.guideRevealed = true;
        const line = this.state.guideLines[this.state.stepIndex];
        if (line) this.synth.strumChord(line.notes);
        this._renderStage();
      };
    }

    const strip = headEl.querySelector('.prog-strip');
    const activeChip = strip?.querySelector('.prog-chip.is-active');
    if (strip && activeChip) {
      strip.scrollLeft = prevStripScroll;
      const run = () => {
        if (strip.scrollWidth <= strip.clientWidth + 4) return;
        const targetLeft = Math.max(
          0,
          Math.min(
            strip.scrollWidth - strip.clientWidth,
            activeChip.offsetLeft - (strip.clientWidth - activeChip.offsetWidth) / 2
          )
        );
        if (typeof strip.scrollTo === 'function') {
          strip.scrollTo({ left: targetLeft, behavior: 'smooth' });
        } else {
          strip.scrollLeft = targetLeft;
        }
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else run();
    }
  }

  _updateFretboard() {
    if (!this.fretboard) return;
    const notation = this.settings.notation;
    const chord = this.state.chords[this.state.stepIndex];

    let activeStrings = [1, 2, 3, 4, 5, 6];
    let markers = [];
    let outlineMarkers = [];
    let secondaryMarkers = [];
    let windowRange = null;
    let mutedStrings = [];
    let legendHtml = '';

    const modeForFretboard =
      this.subTab === 'chart' ? this.state.chartOverlay : this.subTab;

    if (modeForFretboard === 'pentatonic' && chord) {
      const analysis = analyzePentatonicChordOverlay({
        keyPc: this.state.pentKeyPc,
        mode: this.state.pentMode,
        boxIdx: this.state.pentBoxIdx,
        chordRootPc: chord.rootPc,
        chordQualityId: chord.qualityId,
        showExtensions: this.state.showExtensions,
        notation,
      });
      windowRange = analysis.windowRange;

      const chordCellMap = new Map(
        analysis.chordTones.map((t) => [`${t.stringNum}-${t.fret}`, t])
      );

      // Show pentatonic scale tones as clean outline rings where not covered by chord targets
      outlineMarkers = analysis.pentatonicPositions
        .filter((p) => !chordCellMap.has(`${p.stringNum}-${p.fret}`))
        .map((p) => ({
          stringNum: p.stringNum,
          fret: p.fret,
          label: p.noteName,
          isRoot: p.isRoot,
        }));

      markers = analysis.chordTones.map((t) => ({
        stringNum: t.stringNum,
        fret: t.fret,
        role: t.role,
        label: t.noteName,
        subLabel: t.degree,
        highlightRing: !t.inPentatonic,
      }));

      legendHtml = `
        <span class="legend-item"><span class="dot dot-root"></span>Chord Root</span>
        <span class="legend-item"><span class="dot dot-third"></span>3rd</span>
        <span class="legend-item"><span class="dot dot-fifth"></span>5th / 9th</span>
        <span class="legend-item"><span class="dot dot-seventh"></span>7th / 13th</span>
        <span class="legend-note">Gold outer halo = target note outside your pentatonic box</span>
      `;
    } else if (modeForFretboard === 'guidetones') {
      activeStrings = this.state.guidePair === '3-2' ? [3, 2] : [4, 3];
      mutedStrings = [6, 5, 4, 3, 2, 1].filter((s) => !activeStrings.includes(s));
      const line = this.state.guideLines[this.state.stepIndex];
      const nextLine =
        this.state.guideLines[(this.state.stepIndex + 1) % Math.max(1, this.state.guideLines.length)];

      if (line && (this.subTab !== 'guidetones' || this.state.guideRevealed)) {
        markers = line.notes.map((n) => ({
          stringNum: n.stringNum,
          fret: n.fret,
          role: this.state.guideMicMatchedPcs.has(n.pc) ? 'correct' : n.role,
          label: n.noteName,
          subLabel: n.degree,
        }));

        if (nextLine) {
          const occupied = new Set(markers.map((m) => `${m.stringNum}-${m.fret}`));
          outlineMarkers = nextLine.notes
            .filter((n) => !occupied.has(`${n.stringNum}-${n.fret}`))
            .map((n) => ({
              stringNum: n.stringNum,
              fret: n.fret,
              label: n.degree,
              dashed: true,
            }));
        }
      }

      legendHtml = `
        <span class="legend-item"><span class="dot dot-third"></span>3rd</span>
        <span class="legend-item"><span class="dot dot-seventh"></span>7th</span>
        <span class="legend-note">Dashed rings preview the next chord's 3rd &amp; 7th resolution</span>
      `;
    } else {
      const voicing = this.state.voiceLedChords[this.state.stepIndex];
      if (voicing) {
        const famId = voicing.familyId;
        activeStrings =
          famId === 'triads'
            ? [4, 3, 2]
            : famId === 'shell'
              ? [5, 4, 3]
              : [4, 3, 2, 1];
        mutedStrings = voicing.mutedStrings;
        markers = voicing.notes.map((n) => ({
          stringNum: n.stringNum,
          fret: n.fret,
          role: n.role,
          label: n.noteName,
          subLabel: n.degree,
        }));
      }
      legendHtml = `
        <span class="legend-item"><span class="dot dot-root"></span>Root</span>
        <span class="legend-item"><span class="dot dot-third"></span>3rd</span>
        <span class="legend-item"><span class="dot dot-fifth"></span>5th</span>
        <span class="legend-item"><span class="dot dot-seventh"></span>7th</span>
        <span class="legend-note">Auto voice-led across the progression</span>
      `;
    }

    this.fretboard.update({
      notation,
      activeStrings,
      activeFretRange: [0, 15],
      mutedStrings,
      markers,
      secondaryMarkers,
      outlineMarkers,
      windowRange,
      ghostMode: 'none',
      showHeatmap: false,
    });

    const legendEl = this.rootEl.querySelector('#imp-legend');
    if (legendEl) legendEl.innerHTML = legendHtml;
  }

  _renderDeck() {
    const deckEl = this.rootEl.querySelector('#imp-stage-deck');
    if (!deckEl) return;
    const notation = this.settings.notation;
    const allEntries = this._allChartEntries();

    const chartSelectHtml = `
      <label class="field-select">
        <span class="filter-label">Standard / Chart</span>
        <select id="imp-chart-sel" class="select-field">
          ${
            this.state.presetId === '__unsaved__'
              ? `<option value="__unsaved__" selected>Custom Chart (Unsaved)</option>`
              : ''
          }
          ${allEntries
            .map(
              (c) =>
                `<option value="${c.id}" ${this.state.presetId === c.id ? 'selected' : ''}>${c.name}</option>`
            )
            .join('')}
        </select>
      </label>
    `;

    if (this.subTab === 'pentatonic') {
      deckEl.innerHTML = `
        <div class="dropdown-console-row">
          ${chartSelectHtml}

          <label class="field-select">
            <span class="filter-label">Pentatonic Key</span>
            <select id="imp-pent-key" class="select-field">
              ${JAZZ_KEYS.map(
                (k) =>
                  `<option value="${k.pc}" ${this.state.pentKeyPc === k.pc ? 'selected' : ''}>${formatNoteName(k.pc, notation)}</option>`
              ).join('')}
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">Scale</span>
            <select id="imp-pent-mode" class="select-field">
              <option value="minor" ${this.state.pentMode === 'minor' ? 'selected' : ''}>Minor Pentatonic</option>
              <option value="major" ${this.state.pentMode === 'major' ? 'selected' : ''}>Major Pentatonic</option>
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">Box Position</span>
            <select id="imp-pent-box" class="select-field">
              ${PENTATONIC_BOXES.map(
                (b) =>
                  `<option value="${b.id}" ${this.state.pentBoxIdx === b.id ? 'selected' : ''}>${b.label}</option>`
              ).join('')}
            </select>
          </label>

          <label class="toggle-chip">
            <input type="checkbox" id="imp-pent-ext" ${this.state.showExtensions ? 'checked' : ''} />
            <span>9 &amp; 13 Color Tones</span>
          </label>
        </div>
      `;

      deckEl.querySelector('#imp-chart-sel').onchange = (e) => this._loadPreset(e.target.value);
      deckEl.querySelector('#imp-pent-key').onchange = (e) => {
        this.state.pentKeyPc = Number(e.target.value);
        this._renderStage();
      };
      deckEl.querySelector('#imp-pent-mode').onchange = (e) => {
        this.state.pentMode = e.target.value;
        this._renderStage();
      };
      deckEl.querySelector('#imp-pent-box').onchange = (e) => {
        this.state.pentBoxIdx = Number(e.target.value);
        this._renderStage();
      };
      deckEl.querySelector('#imp-pent-ext').onchange = (e) => {
        this.state.showExtensions = e.target.checked;
        this._renderStage();
      };
    } else if (this.subTab === 'guidetones') {
      deckEl.innerHTML = `
        <div class="dropdown-console-row">
          ${chartSelectHtml}

          <label class="field-select">
            <span class="filter-label">String Pair</span>
            <select id="imp-gt-pair" class="select-field">
              <option value="4-3" ${this.state.guidePair === '4-3' ? 'selected' : ''}>Strings 4–3 (D &amp; G)</option>
              <option value="3-2" ${this.state.guidePair === '3-2' ? 'selected' : ''}>Strings 3–2 (G &amp; B)</option>
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">Starting Inversion</span>
            <select id="imp-gt-start" class="select-field">
              <option value="0" ${this.state.guideStartOpt === 0 ? 'selected' : ''}>Position A (Lower)</option>
              <option value="1" ${this.state.guideStartOpt === 1 ? 'selected' : ''}>Position B (Alternate)</option>
            </select>
          </label>

          <label class="toggle-chip">
            <input type="checkbox" id="imp-gt-quiz" ${this.state.guideQuizHide ? 'checked' : ''} />
            <span>Self-Quiz (Hide Dots)</span>
          </label>
        </div>
      `;

      deckEl.querySelector('#imp-chart-sel').onchange = (e) => this._loadPreset(e.target.value);
      deckEl.querySelector('#imp-gt-pair').onchange = (e) => {
        this.state.guidePair = e.target.value;
        this._recomputeDerived();
        this._renderStage();
      };
      deckEl.querySelector('#imp-gt-start').onchange = (e) => {
        this.state.guideStartOpt = Number(e.target.value);
        this._recomputeDerived();
        this._renderStage();
      };
      deckEl.querySelector('#imp-gt-quiz').onchange = (e) => {
        this.state.guideQuizHide = e.target.checked;
        this.state.guideRevealed = !this.state.guideQuizHide;
        this._renderStage();
      };
    } else {
      const errHtml =
        this.state.parseErrors.length > 0
          ? `<span class="feedback-err">Ignored unrecognized: ${this.state.parseErrors.join(', ')}</span>`
          : `<span class="muted-line">${this.state.chords.length} chords loaded — separate bars with <code>|</code> or spaces; use <code>%</code> to repeat a bar.</span>`;

      deckEl.innerHTML = `
        <div class="dropdown-console-row">
          ${chartSelectHtml}

          <label class="field-select">
            <span class="filter-label">Neck Overlay</span>
            <select id="imp-overlay-sel" class="select-field">
              <option value="drop2" ${this.state.chartOverlay === 'drop2' ? 'selected' : ''}>Voice-Led Drop 2 (4-3-2-1)</option>
              <option value="triads" ${this.state.chartOverlay === 'triads' ? 'selected' : ''}>Voice-Led Triads (4-3-2)</option>
              <option value="shell" ${this.state.chartOverlay === 'shell' ? 'selected' : ''}>Shell Voicings (5-4-3)</option>
              <option value="guidetones" ${this.state.chartOverlay === 'guidetones' ? 'selected' : ''}>Guide Tones (3 &amp; 7)</option>
              <option value="pentatonic" ${this.state.chartOverlay === 'pentatonic' ? 'selected' : ''}>Pentatonic + Targets</option>
            </select>
          </label>

          <button type="button" class="btn-secondary btn-sm" id="imp-toggle-editor">
            ${this.editorOpen ? 'Hide Chart Editor ▴' : 'Write Custom Chart ▾'}
          </button>
        </div>

        <div class="chart-editor-drawer ${this.editorOpen ? '' : 'hidden'}" id="imp-chart-editor">
          <textarea id="imp-chart-input" class="chart-textarea" rows="2" placeholder="| Dm7 | G7b9 | Cmaj7 | A7 |">${this.state.chartText}</textarea>
          <div class="chart-editor-actions">
            <div>${errHtml}</div>
            <div class="panel-actions">
              <input type="text" id="imp-chart-name" class="input-sm" placeholder="Custom chart name…" value="${this.state.customName}" />
              <button type="button" class="btn-secondary btn-sm" id="imp-save-chart">Save Preset</button>
              <button type="button" class="btn-primary btn-sm" id="imp-apply-chart">Apply Chart</button>
            </div>
          </div>
        </div>
      `;

      deckEl.querySelector('#imp-chart-sel').onchange = (e) => this._loadPreset(e.target.value);
      deckEl.querySelector('#imp-overlay-sel').onchange = (e) => {
        this.state.chartOverlay = e.target.value;
        this._recomputeDerived();
        this._renderStage();
      };
      deckEl.querySelector('#imp-toggle-editor').onclick = () => {
        this.editorOpen = !this.editorOpen;
        this._renderDeck();
      };

      const applyChart = (preservePresetId = false) => {
        const text = deckEl.querySelector('#imp-chart-input').value;
        const parsed = parseChordChart(text);
        this.state.chartText = text;
        this.state.parseErrors = parsed.errors;
        if (parsed.chords.length > 0) {
          this.state.chords = parsed.chords;
          this.state.stepIndex = 0;
          if (!preservePresetId) {
            this.state.presetId = '__unsaved__';
          }
          this._recomputeDerived();
        }
        this._refreshAll();
      };

      deckEl.querySelector('#imp-apply-chart').onclick = () => applyChart(false);
      deckEl.querySelector('#imp-save-chart').onclick = () => {
        const text = deckEl.querySelector('#imp-chart-input').value;
        const nameInput = deckEl.querySelector('#imp-chart-name').value.trim();
        const parsed = parseChordChart(text);
        if (parsed.chords.length === 0) {
          this.state.parseErrors = parsed.errors.length ? parsed.errors : ['No valid chords'];
          this._renderDeck();
          return;
        }
        const label = nameInput || `Custom (${parsed.chords.slice(0, 3).map((c) => c.displaySymbol).join(' ')})`;
        const id = `custom-${Date.now()}`;
        const nextSaved = [...(this.settings.savedCharts || []), { id, name: label, chart: text }];
        this.settings = saveSettings({ savedCharts: nextSaved });
        if (this.onSettingsUpdate) this.onSettingsUpdate(this.settings);
        this.state.presetId = id;
        this.state.customName = '';
        applyChart(true);
      };
    }
  }
}
