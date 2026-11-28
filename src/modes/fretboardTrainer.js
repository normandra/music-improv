/**
 * Mode 1: Fretboard Mastery Trainer
 * Sub-tabs: Identify, Find on Neck, Hands-Free Tempo Drill, Explore.
 */

import {
  FLAT_NAMES,
  NATURAL_PCS,
  SHARP_NAMES,
  STRINGS,
  formatNoteName,
  formatNoteWithOctave,
  getAllPositionsForPitchClass,
  getEnharmonicHint,
  getMidiAt,
  getPitchClassAt,
  getStringInfo,
  normalizePc,
} from '../theory/music.js';
import {
  cellKey,
  getSummaryStats,
  loadMastery,
  pickWeightedTarget,
  recordAttempt,
  resetMastery,
  saveSettings,
} from '../state/storage.js';
import { FretboardView } from '../components/fretboard.js';

const STRING_PRESETS = [
  { id: 'all', label: 'All 6', strings: [6, 5, 4, 3, 2, 1] },
  { id: 'middle', label: 'Middle (D-G-B)', strings: [4, 3, 2], recommended: true },
  { id: 'treble', label: 'Treble (G-B-e)', strings: [3, 2, 1] },
  { id: 'bass', label: 'Bass (E-A-D)', strings: [6, 5, 4] },
];

const FRET_PRESETS = [
  { id: '0-5', label: '0–5', min: 0, max: 5 },
  { id: '0-12', label: '0–12', min: 0, max: 12 },
  { id: '5-12', label: '5–12', min: 5, max: 12 },
  { id: '0-15', label: '0–15', min: 0, max: 15 },
];

// Piano-aligned 2-row note pad layout: top = accidentals, bottom = naturals
const ACCIDENTAL_ROW = [
  { pc: 1, slot: 1 },
  { pc: 3, slot: 2 },
  { pc: null, slot: 3 },
  { pc: 6, slot: 4 },
  { pc: 8, slot: 5 },
  { pc: 10, slot: 6 },
];
const NATURAL_ROW = [0, 2, 4, 5, 7, 9, 11];

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((v, i) => v === sb[i]);
}

export class FretboardTrainer {
  constructor(rootEl, { synth, settings, session, onSettingsChange }) {
    this.rootEl = rootEl;
    this.synth = synth;
    this.settings = settings;
    this.onSettingsChange = onSettingsChange;

    this.subTab = 'identify'; // 'identify' | 'find' | 'handsfree' | 'explore'
    this.filters = { ...settings.fretboardFilters };

    this.session = session || {
      attempts: 0,
      correct: 0,
      streak: 0,
      bestStreak: 0,
    };

    // Sub-tab states
    this.identifyState = {
      target: null,
      answeredPc: null,
      isCorrect: null,
      startMs: 0,
      pendingAccidental: 0, // -1 flat, 1 sharp, 0 none
      lastKey: null,
    };

    this.findState = {
      scope: 'single', // 'single' | 'all'
      targetPc: 0,
      targetStringNum: 3,
      targets: [],
      foundKeys: new Set(),
      wrongKeys: new Set(),
      hint: '',
      completed: false,
      startMs: 0,
      lastKey: null,
    };

    this.handsFreeState = {
      scope: 'single', // 'single' | 'all'
      intervalSec: 5, // 0 = manual
      metronome: true,
      running: false,
      revealed: false,
      secondsLeft: 5,
      targetPc: 0,
      targetStringNum: 3,
      targets: [],
      lastKey: null,
    };

    this.exploreState = {
      selected: null, // { stringNum, fret, midi, pc }
      ghostMode: 'natural', // 'none' | 'natural' | 'all'
    };

    this._timers = new Set();
    this._intervals = new Set();
    this.fretboard = null;

    this._renderShell();
    this._startCurrentSubTab();
  }

  destroy() {
    this._clearAllTimers();
    this.rootEl.replaceChildren();
  }

  _clearAllTimers() {
    for (const id of this._timers) clearTimeout(id);
    for (const id of this._intervals) clearInterval(id);
    this._timers.clear();
    this._intervals.clear();
  }

  _setTimeout(fn, ms) {
    const id = setTimeout(() => {
      this._timers.delete(id);
      fn();
    }, ms);
    this._timers.add(id);
    return id;
  }

  _setInterval(fn, ms) {
    const id = setInterval(fn, ms);
    this._intervals.add(id);
    return id;
  }

  setNotation(notation) {
    this.settings = { ...this.settings, notation };
    this._updateFretboard();
    this._renderPanel();
  }

  handleKeyDown(e) {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return false;

    const key = e.key.toLowerCase();

    if (this.subTab === 'identify') {
      if (key === '#' || key === '=') {
        this.identifyState.pendingAccidental = 1;
        this._renderPanel();
        return true;
      }
      if (key === '-' || key === '_') {
        this.identifyState.pendingAccidental = -1;
        this._renderPanel();
        return true;
      }
      if (key === 'escape' && this.identifyState.pendingAccidental !== 0) {
        this.identifyState.pendingAccidental = 0;
        this._renderPanel();
        return true;
      }
      const letterToPc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
      if (Object.prototype.hasOwnProperty.call(letterToPc, key)) {
        const mod = e.shiftKey ? 1 : this.identifyState.pendingAccidental;
        const pc = normalizePc(letterToPc[key] + mod);
        this.identifyState.pendingAccidental = 0;
        this._submitIdentifyAnswer(pc);
        return true;
      }
      if (key === 'r' && this.identifyState.target) {
        this.synth.playNote(this.identifyState.target.midi);
        return true;
      }
      if (key === ' ' || key === 'enter') {
        e.preventDefault();
        if (this.identifyState.answeredPc !== null) {
          this._nextIdentifyPrompt();
        } else if (this.identifyState.target) {
          this.synth.playNote(this.identifyState.target.midi);
        }
        return true;
      }
    }

    if (this.subTab === 'find') {
      if (key === 'r') {
        const sampleMidi = getMidiAt(this.findState.targets[0]?.stringNum || 3, this.findState.targets[0]?.fret || 0);
        this.synth.playNote(sampleMidi);
        return true;
      }
      if (key === ' ' || key === 'enter') {
        e.preventDefault();
        this._nextFindPrompt();
        return true;
      }
    }

    if (this.subTab === 'handsfree') {
      if (key === ' ') {
        e.preventDefault();
        if (this.handsFreeState.intervalSec === 0) {
          if (!this.handsFreeState.revealed) {
            this._revealHandsFree();
          } else {
            this._nextHandsFreePrompt();
          }
        } else {
          this._toggleHandsFreeRunning();
        }
        return true;
      }
      if (key === 'r') {
        this._revealHandsFree();
        return true;
      }
      if (key === 'enter' || key === 'arrowright') {
        this._nextHandsFreePrompt();
        return true;
      }
    }

    return false;
  }

  _getCandidateCells() {
    const cells = [];
    const pool = this.filters.notePool;
    for (const sNum of this.filters.strings) {
      for (let fret = this.filters.minFret; fret <= this.filters.maxFret; fret++) {
        const pc = getPitchClassAt(sNum, fret);
        if (pool === 'natural' && !NATURAL_PCS.includes(pc)) continue;
        cells.push({
          stringNum: sNum,
          fret,
          midi: getMidiAt(sNum, fret),
          pc,
        });
      }
    }
    return cells;
  }

  _persistFilters() {
    saveSettings({ fretboardFilters: this.filters });
    if (this.onSettingsChange) {
      this.onSettingsChange(this.filters);
    }
  }

  _renderShell() {
    this.rootEl.innerHTML = `
      <div class="trainer-layout">
        <div class="subtab-bar">
          <div class="underline-tabs" role="tablist" aria-label="Fretboard training modes">
            <button type="button" class="subtab-btn" data-subtab="identify" role="tab">1. Identify Note</button>
            <button type="button" class="subtab-btn" data-subtab="find" role="tab">2. Find on Neck</button>
            <button type="button" class="subtab-btn" data-subtab="handsfree" role="tab">3. Hands-Free Drill</button>
            <button type="button" class="subtab-btn" data-subtab="explore" role="tab">4. Explore &amp; Heatmap</button>
          </div>
          <div class="stats-strip" id="fb-stats-strip"></div>
        </div>

        <section class="stage-sheet" aria-label="Fretboard practice stage">
          <div class="stage-head" id="fb-stage-head"></div>
          <div class="fretboard-stage">
            <div id="fb-svg-mount" class="fretboard-mount"></div>
            <div class="fretboard-legend" id="fb-legend"></div>
          </div>
          <div class="stage-deck" id="fb-stage-deck"></div>
        </section>

        <section class="console-strip filter-bar" aria-label="Fretboard practice filters">
          <div class="filter-row">
            <div class="filter-group">
              <span class="filter-label">Strings</span>
              <div class="pill-group" id="fb-string-presets"></div>
              <div class="string-chips" id="fb-string-chips"></div>
            </div>
            <div class="filter-group">
              <span class="filter-label">Frets</span>
              <div class="pill-group" id="fb-fret-presets"></div>
              <div class="fret-select-pair">
                <select id="fb-min-fret" class="select-sm" aria-label="Minimum fret"></select>
                <span class="muted-sep">–</span>
                <select id="fb-max-fret" class="select-sm" aria-label="Maximum fret"></select>
              </div>
            </div>
          </div>
          <div class="filter-row filter-row-secondary">
            <div class="filter-group">
              <span class="filter-label">Note Pool</span>
              <div class="pill-group" id="fb-note-pool"></div>
            </div>
            <div class="filter-group filter-toggles" id="fb-toggles"></div>
          </div>
        </section>
      </div>
    `;

    this.fretboard = new FretboardView(this.rootEl.querySelector('#fb-svg-mount'), {
      onFretClick: (cell) => this._onFretClick(cell),
    });

    this.rootEl.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.subtab;
        if (next && next !== this.subTab) {
          this.subTab = next;
          this._startCurrentSubTab();
        }
      });
    });

    this._renderFilterControls();
    this._renderStatsStrip();
  }

  _renderFilterControls() {
    // String presets
    const strPresetsEl = this.rootEl.querySelector('#fb-string-presets');
    strPresetsEl.innerHTML = STRING_PRESETS.map((p) => {
      const active = arraysEqual(this.filters.strings, p.strings);
      return `<button type="button" class="pill-btn ${active ? 'is-active' : ''}" data-preset="${p.id}">
        ${p.label}${p.recommended ? ' <span class="badge-tip" title="Recommended to escape E/A anchor habits">★</span>' : ''}
      </button>`;
    }).join('');
    strPresetsEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = STRING_PRESETS.find((p) => p.id === btn.dataset.preset);
        if (!preset) return;
        this.filters.strings = [...preset.strings];
        this._onFiltersChanged();
      });
    });

    // Individual string chips (6 -> 1)
    const chipsEl = this.rootEl.querySelector('#fb-string-chips');
    chipsEl.innerHTML = [...STRINGS]
      .sort((a, b) => b.num - a.num)
      .map((s) => {
        const active = this.filters.strings.includes(s.num);
        return `<button type="button" class="chip-btn ${active ? 'is-active' : ''}" data-string="${s.num}" title="${s.fullName}">${s.num}${s.name}</button>`;
      })
      .join('');
    chipsEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sNum = Number(btn.dataset.string);
        const exists = this.filters.strings.includes(sNum);
        if (exists && this.filters.strings.length === 1) return; // keep at least 1 string
        this.filters.strings = exists
          ? this.filters.strings.filter((x) => x !== sNum)
          : [...this.filters.strings, sNum].sort((a, b) => b - a);
        this._onFiltersChanged();
      });
    });

    // Fret presets + Min/Max dropdowns
    const fretPresetsEl = this.rootEl.querySelector('#fb-fret-presets');
    fretPresetsEl.innerHTML = FRET_PRESETS.map((p) => {
      const active = this.filters.minFret === p.min && this.filters.maxFret === p.max;
      return `<button type="button" class="pill-btn ${active ? 'is-active' : ''}" data-fpreset="${p.id}">${p.label}</button>`;
    }).join('');
    fretPresetsEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = FRET_PRESETS.find((p) => p.id === btn.dataset.fpreset);
        if (!preset) return;
        this.filters.minFret = preset.min;
        this.filters.maxFret = preset.max;
        this._onFiltersChanged();
      });
    });

    const minSel = this.rootEl.querySelector('#fb-min-fret');
    const maxSel = this.rootEl.querySelector('#fb-max-fret');
    minSel.innerHTML = Array.from({ length: 16 }, (_, f) => `<option value="${f}" ${f === this.filters.minFret ? 'selected' : ''}>${f}</option>`).join('');
    maxSel.innerHTML = Array.from({ length: 16 }, (_, f) => `<option value="${f}" ${f === this.filters.maxFret ? 'selected' : ''}>${f}</option>`).join('');

    minSel.onchange = () => {
      const v = Number(minSel.value);
      this.filters.minFret = v;
      if (this.filters.maxFret < v) this.filters.maxFret = v;
      this._onFiltersChanged();
    };
    maxSel.onchange = () => {
      const v = Number(maxSel.value);
      this.filters.maxFret = v;
      if (this.filters.minFret > v) this.filters.minFret = v;
      this._onFiltersChanged();
    };

    // Note pool
    const poolEl = this.rootEl.querySelector('#fb-note-pool');
    poolEl.innerHTML = [
      { id: 'natural', label: 'Natural Notes' },
      { id: 'chromatic', label: 'All 12 Chromatic' },
    ]
      .map(
        (opt) =>
          `<button type="button" class="pill-btn ${this.filters.notePool === opt.id ? 'is-active' : ''}" data-pool="${opt.id}">${opt.label}</button>`
      )
      .join('');
    poolEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filters.notePool = btn.dataset.pool;
        this._onFiltersChanged();
      });
    });

    // Toggles
    const togglesEl = this.rootEl.querySelector('#fb-toggles');
    togglesEl.innerHTML = `
      <label class="toggle-chip" title="Prioritize unpracticed and slower/missed frets">
        <input type="checkbox" id="fb-focus-weak" ${this.filters.focusWeak ? 'checked' : ''} />
        <span>Focus Weak Spots</span>
      </label>
      <label class="toggle-chip" title="Color each fret by your saved accuracy and speed">
        <input type="checkbox" id="fb-show-heatmap" ${this.filters.showHeatmap ? 'checked' : ''} />
        <span>Heatmap</span>
      </label>
      <label class="toggle-chip" title="Flash same note on Low E & A strings after answering">
        <input type="checkbox" id="fb-show-anchors" ${this.filters.showOctaveAnchors ? 'checked' : ''} />
        <span>Octave Anchors</span>
      </label>
    `;
    togglesEl.querySelector('#fb-focus-weak').onchange = (e) => {
      this.filters.focusWeak = e.target.checked;
      this._persistFilters();
    };
    togglesEl.querySelector('#fb-show-heatmap').onchange = (e) => {
      this.filters.showHeatmap = e.target.checked;
      this._persistFilters();
      this._updateFretboard();
    };
    togglesEl.querySelector('#fb-show-anchors').onchange = (e) => {
      this.filters.showOctaveAnchors = e.target.checked;
      this._persistFilters();
      this._updateFretboard();
    };
  }

  _onFiltersChanged() {
    this._persistFilters();
    this._renderFilterControls();
    this._startCurrentSubTab();
  }

  _renderStatsStrip() {
    const strip = this.rootEl.querySelector('#fb-stats-strip');
    const summary = getSummaryStats(96);
    const sessionAcc =
      this.session.attempts > 0
        ? `${Math.round((this.session.correct / this.session.attempts) * 100)}%`
        : '—';

    strip.innerHTML = `
      <div class="stat-pill"><span class="stat-k">Session</span><span class="stat-v">${this.session.correct}/${this.session.attempts} (${sessionAcc})</span></div>
      <div class="stat-pill"><span class="stat-k">Streak</span><span class="stat-v">${this.session.streak}</span></div>
      <div class="stat-pill"><span class="stat-k">Mastered</span><span class="stat-v">${summary.masteredCells}/${summary.totalCells}</span></div>
      <button type="button" class="btn-ghost btn-xs" id="fb-reset-stats" title="Clear saved fretboard mastery">Reset</button>
    `;

    strip.querySelector('#fb-reset-stats').onclick = () => {
      resetMastery();
      this.session.attempts = 0;
      this.session.correct = 0;
      this.session.streak = 0;
      this.session.bestStreak = 0;
      this._renderStatsStrip();
      this._updateFretboard();
    };
  }

  _startCurrentSubTab() {
    this._clearAllTimers();
    this.handsFreeState.running = false;

    this.rootEl.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.subtab === this.subTab);
    });

    if (this.subTab === 'identify') {
      this._nextIdentifyPrompt();
    } else if (this.subTab === 'find') {
      this._nextFindPrompt();
    } else if (this.subTab === 'handsfree') {
      this._nextHandsFreePrompt();
    } else {
      this._updateFretboard();
      this._renderPanel();
    }
  }

  // ---------------- SUB-TAB 1: IDENTIFY ----------------

  _nextIdentifyPrompt() {
    this._clearAllTimers();
    const candidates = this._getCandidateCells();
    const target = pickWeightedTarget(candidates, this.filters.focusWeak, this.identifyState.lastKey);
    this.identifyState = {
      target,
      answeredPc: null,
      isCorrect: null,
      startMs: Date.now(),
      pendingAccidental: 0,
      lastKey: target ? cellKey(target.stringNum, target.fret) : null,
    };
    this._updateFretboard();
    this._renderPanel();
    if (target) {
      this.synth.playNote(target.midi);
    }
  }

  _submitIdentifyAnswer(pc) {
    const st = this.identifyState;
    if (!st.target || st.answeredPc !== null) return;

    const elapsedMs = Date.now() - st.startMs;
    const isCorrect = pc === st.target.pc;
    st.answeredPc = pc;
    st.isCorrect = isCorrect;

    recordAttempt(st.target.stringNum, st.target.fret, isCorrect, elapsedMs);
    this.session.attempts++;
    if (isCorrect) {
      this.session.correct++;
      this.session.streak++;
      this.session.bestStreak = Math.max(this.session.bestStreak, this.session.streak);
    } else {
      this.session.streak = 0;
    }

    this.synth.playFeedback(isCorrect ? 'correct' : 'wrong');
    this.synth.playNote(st.target.midi, { delay: 0.14 });

    this._renderStatsStrip();
    this._updateFretboard();
    this._renderPanel();

    this._setTimeout(() => {
      if (this.subTab === 'identify' && this.identifyState.answeredPc !== null) {
        this._nextIdentifyPrompt();
      }
    }, isCorrect ? 1150 : 1850);
  }

  // ---------------- SUB-TAB 2: FIND ON NECK ----------------

  _nextFindPrompt() {
    this._clearAllTimers();
    const candidates = this._getCandidateCells();
    const seed = pickWeightedTarget(candidates, this.filters.focusWeak, this.findState.lastKey);
    if (!seed) {
      this.findState.targets = [];
      this._updateFretboard();
      this._renderPanel();
      return;
    }

    const targets =
      this.findState.scope === 'single'
        ? candidates.filter((c) => c.stringNum === seed.stringNum && c.pc === seed.pc)
        : candidates.filter((c) => c.pc === seed.pc);

    this.findState = {
      ...this.findState,
      targetPc: seed.pc,
      targetStringNum: seed.stringNum,
      targets,
      foundKeys: new Set(),
      wrongKeys: new Set(),
      hint: '',
      completed: false,
      startMs: Date.now(),
      lastKey: cellKey(seed.stringNum, seed.fret),
    };

    this._updateFretboard();
    this._renderPanel();
  }

  _handleFindFretClick(cell) {
    const st = this.findState;
    if (st.completed || st.targets.length === 0) return;

    // If single-string mode, clicking another string shouldn't be confused as valid target unless user clicks it
    const activeStringOk =
      st.scope === 'all' ? this.filters.strings.includes(cell.stringNum) : cell.stringNum === st.targetStringNum;
    const fretOk = cell.fret >= this.filters.minFret && cell.fret <= this.filters.maxFret;

    this.synth.playNote(cell.midi);

    if (!activeStringOk || !fretOk) {
      st.hint =
        st.scope === 'single' && cell.stringNum !== st.targetStringNum
          ? `Look on String ${getStringInfo(st.targetStringNum).label} (frets ${this.filters.minFret}–${this.filters.maxFret}).`
          : `Click within highlighted frets ${this.filters.minFret}–${this.filters.maxFret}.`;
      this._renderPanel();
      return;
    }

    const key = cellKey(cell.stringNum, cell.fret);
    if (st.foundKeys.has(key)) return;

    const isHit = st.targets.some((t) => t.stringNum === cell.stringNum && t.fret === cell.fret);
    const elapsedMs = Date.now() - st.startMs;

    if (isHit) {
      st.foundKeys.add(key);
      st.wrongKeys.delete(key);
      recordAttempt(cell.stringNum, cell.fret, true, elapsedMs);
      this.session.attempts++;
      this.session.correct++;
      this.session.streak++;
      this.session.bestStreak = Math.max(this.session.bestStreak, this.session.streak);

      if (st.foundKeys.size >= st.targets.length) {
        st.completed = true;
        st.hint = `Found all ${st.targets.length} position${st.targets.length > 1 ? 's' : ''} of ${formatNoteName(st.targetPc, this.settings.notation)}!`;
        this.synth.playFeedback('correct');
        this._setTimeout(() => {
          if (this.subTab === 'find' && this.findState.completed) {
            this._nextFindPrompt();
          }
        }, 1250);
      } else {
        st.hint = `Nice! ${st.targets.length - st.foundKeys.size} more to go.`;
      }
    } else {
      st.wrongKeys.add(key);
      // Record miss against first unfound target on that string (or first target)
      const refTarget =
        st.targets.find((t) => t.stringNum === cell.stringNum && !st.foundKeys.has(cellKey(t.stringNum, t.fret))) ||
        st.targets[0];
      if (refTarget) {
        recordAttempt(refTarget.stringNum, refTarget.fret, false, elapsedMs);
      }
      this.session.attempts++;
      this.session.streak = 0;

      const clickedName = formatNoteName(cell.pc, this.settings.notation);
      const onSameString = st.targets.filter((t) => t.stringNum === cell.stringNum);
      if (onSameString.length > 0) {
        const nearest = onSameString.reduce((best, cur) =>
          Math.abs(cur.fret - cell.fret) < Math.abs(best.fret - cell.fret) ? cur : best
        );
        const diff = nearest.fret - cell.fret;
        const dir = diff > 0 ? `${diff} fret${diff > 1 ? 's' : ''} higher` : `${Math.abs(diff)} fret${Math.abs(diff) > 1 ? 's' : ''} lower`;
        st.hint = `That's ${clickedName} — try ${dir} on this string.`;
      } else {
        st.hint = `That's ${clickedName}.`;
      }
      this.synth.playFeedback('wrong');
    }

    this._renderStatsStrip();
    this._updateFretboard();
    this._renderPanel();
  }

  // ---------------- SUB-TAB 3: HANDS-FREE ----------------

  _nextHandsFreePrompt() {
    const wasRunning = this.handsFreeState.running;
    this._clearAllTimers();
    const candidates = this._getCandidateCells();
    const seed = pickWeightedTarget(candidates, this.filters.focusWeak, this.handsFreeState.lastKey);
    if (!seed) {
      this.handsFreeState.targets = [];
      this._updateFretboard();
      this._renderPanel();
      return;
    }

    const targets =
      this.handsFreeState.scope === 'single'
        ? candidates.filter((c) => c.stringNum === seed.stringNum && c.pc === seed.pc)
        : candidates.filter((c) => c.pc === seed.pc);

    this.handsFreeState = {
      ...this.handsFreeState,
      running: wasRunning,
      revealed: false,
      secondsLeft: this.handsFreeState.intervalSec,
      targetPc: seed.pc,
      targetStringNum: seed.stringNum,
      targets,
      lastKey: cellKey(seed.stringNum, seed.fret),
    };

    this._updateFretboard();
    this._renderPanel();

    if (wasRunning && this.handsFreeState.intervalSec > 0) {
      this._startHandsFreeCountdown();
    }
  }

  _toggleHandsFreeRunning() {
    if (this.handsFreeState.intervalSec === 0) return;
    this.handsFreeState.running = !this.handsFreeState.running;
    if (this.handsFreeState.running) {
      if (this.handsFreeState.revealed) {
        this._nextHandsFreePrompt();
      } else {
        if (this.handsFreeState.metronome) this.synth.playClick(true);
        this._startHandsFreeCountdown();
      }
    } else {
      this._clearAllTimers();
    }
    this._renderPanel();
  }

  _startHandsFreeCountdown() {
    this._clearAllTimers();
    this._setInterval(() => {
      if (!this.handsFreeState.running || this.handsFreeState.revealed) return;
      this.handsFreeState.secondsLeft--;
      if (this.handsFreeState.secondsLeft <= 0) {
        this._revealHandsFree();
      } else {
        if (this.handsFreeState.metronome) {
          this.synth.playClick(false);
        }
        this._renderPanel();
      }
    }, 1000);
  }

  _revealHandsFree() {
    if (this.handsFreeState.revealed) return;
    this.handsFreeState.revealed = true;
    this.handsFreeState.secondsLeft = 0;

    if (this.handsFreeState.targets.length > 0) {
      this.synth.playNote(this.handsFreeState.targets[0].midi);
    }

    this._updateFretboard();
    this._renderPanel();

    if (this.handsFreeState.running && this.handsFreeState.intervalSec > 0) {
      this._setTimeout(() => {
        if (this.subTab === 'handsfree' && this.handsFreeState.running) {
          this._nextHandsFreePrompt();
          if (this.handsFreeState.metronome) this.synth.playClick(true);
        }
      }, 1750);
    }
  }

  // ---------------- SUB-TAB 4: EXPLORE ----------------

  _onFretClick(cell) {
    if (this.subTab === 'find') {
      this._handleFindFretClick(cell);
      return;
    }

    if (this.subTab === 'explore') {
      this.exploreState.selected = cell;
      this.synth.playNote(cell.midi);
      this._updateFretboard();
      this._renderPanel();
      return;
    }

    if (this.subTab === 'identify' || this.subTab === 'handsfree') {
      this.synth.playNote(cell.midi);
    }
  }

  // ---------------- FRETBOARD & PANEL RENDER ----------------

  _getOctaveAnchorMarkers(pc, excludeList = []) {
    if (!this.filters.showOctaveAnchors) return [];
    const excluded = new Set(excludeList.map((m) => `${m.stringNum}-${m.fret}`));
    return getAllPositionsForPitchClass(pc, { strings: [6, 5], minFret: 0, maxFret: 12 })
      .filter((pos) => !excluded.has(`${pos.stringNum}-${pos.fret}`))
      .map((pos) => ({
        stringNum: pos.stringNum,
        fret: pos.fret,
        role: 'anchor',
        label: formatNoteName(pos.pc, this.settings.notation),
      }));
  }

  _updateFretboard() {
    if (!this.fretboard) return;

    const notation = this.settings.notation;
    const masteryData = loadMastery();
    let markers = [];
    let secondaryMarkers = [];
    let activeStrings = [...this.filters.strings];
    let activeFretRange = [this.filters.minFret, this.filters.maxFret];
    let ghostMode = 'none';

    if (this.subTab === 'identify') {
      const st = this.identifyState;
      if (st.target) {
        if (st.answeredPc === null) {
          markers = [
            {
              stringNum: st.target.stringNum,
              fret: st.target.fret,
              role: 'target',
              label: '?',
              pulse: true,
            },
          ];
        } else {
          const noteLabel = formatNoteName(st.target.pc, notation);
          markers = [
            {
              stringNum: st.target.stringNum,
              fret: st.target.fret,
              role: st.isCorrect ? 'correct' : 'wrong',
              label: noteLabel,
            },
          ];
          secondaryMarkers = this._getOctaveAnchorMarkers(st.target.pc, markers);
        }
      }
    } else if (this.subTab === 'find') {
      const st = this.findState;
      if (st.scope === 'single') {
        activeStrings = [st.targetStringNum];
      }
      const noteLabel = formatNoteName(st.targetPc, notation);
      for (const t of st.targets) {
        const key = cellKey(t.stringNum, t.fret);
        if (st.foundKeys.has(key)) {
          markers.push({
            stringNum: t.stringNum,
            fret: t.fret,
            role: 'correct',
            label: noteLabel,
          });
        }
      }
      for (const wKey of st.wrongKeys) {
        const [sStr, fStr] = wKey.split('-');
        const sNum = Number(sStr);
        const fret = Number(fStr);
        markers.push({
          stringNum: sNum,
          fret,
          role: 'wrong',
          label: formatNoteName(getPitchClassAt(sNum, fret), notation),
        });
      }
      if (st.completed) {
        secondaryMarkers = this._getOctaveAnchorMarkers(st.targetPc, markers);
      }
    } else if (this.subTab === 'handsfree') {
      const st = this.handsFreeState;
      if (st.scope === 'single') {
        activeStrings = [st.targetStringNum];
      }
      if (st.revealed) {
        const noteLabel = formatNoteName(st.targetPc, notation);
        markers = st.targets.map((t) => ({
          stringNum: t.stringNum,
          fret: t.fret,
          role: 'correct',
          label: noteLabel,
        }));
        secondaryMarkers = this._getOctaveAnchorMarkers(st.targetPc, markers);
      }
    } else if (this.subTab === 'explore') {
      ghostMode = this.exploreState.ghostMode;
      const sel = this.exploreState.selected;
      if (sel) {
        const noteLabel = formatNoteName(sel.pc, notation);
        const allSame = getAllPositionsForPitchClass(sel.pc, {
          strings: [1, 2, 3, 4, 5, 6],
          minFret: 0,
          maxFret: 15,
        });
        markers = allSame.map((pos) => ({
          stringNum: pos.stringNum,
          fret: pos.fret,
          role: pos.stringNum === sel.stringNum && pos.fret === sel.fret ? 'root' : 'third',
          label: noteLabel,
        }));
      }
    }

    this.fretboard.update({
      notation,
      activeStrings,
      activeFretRange,
      mutedStrings: [],
      markers,
      secondaryMarkers,
      ghostMode,
      showHeatmap: this.filters.showHeatmap,
      masteryData,
    });

    const legend = this.rootEl.querySelector('#fb-legend');
    if (legend) {
      legend.innerHTML = `
        <span class="legend-item"><span class="dot dot-root"></span>Active / Selected</span>
        <span class="legend-item"><span class="dot dot-correct"></span>Correct</span>
        <span class="legend-item"><span class="dot dot-anchor"></span>E / A Octave Anchor</span>
        ${
          this.filters.showHeatmap
            ? `<span class="legend-item legend-heat"><span class="heat-swatch heat-weak"></span>Weak <span class="heat-swatch heat-mid"></span>Learning <span class="heat-swatch heat-strong"></span>Mastered</span>`
            : ''
        }
      `;
    }
  }

  _renderPanel() {
    const headEl = this.rootEl.querySelector('#fb-stage-head');
    const deckEl = this.rootEl.querySelector('#fb-stage-deck');
    if (!headEl || !deckEl) return;

    if (this.subTab === 'identify') {
      this._renderIdentifyPanel(headEl, deckEl);
    } else if (this.subTab === 'find') {
      this._renderFindPanel(headEl, deckEl);
    } else if (this.subTab === 'handsfree') {
      this._renderHandsFreePanel(headEl, deckEl);
    } else {
      this._renderExplorePanel(headEl, deckEl);
    }
  }

  _renderIdentifyPanel(headEl, deckEl) {
    const st = this.identifyState;
    const notation = this.settings.notation;
    const names = notation === 'sharps' ? SHARP_NAMES : FLAT_NAMES;

    if (!st.target) {
      headEl.innerHTML = `<p class="empty-msg">No notes match your current filter combination. Try expanding the fret range or switching to All 12 Chromatic.</p>`;
      deckEl.innerHTML = '';
      return;
    }

    const stringLabel = getStringInfo(st.target.stringNum).fullName;
    const targetName = formatNoteName(st.target.pc, notation);
    const anchors = getAllPositionsForPitchClass(st.target.pc, {
      strings: [6, 5],
      minFret: 0,
      maxFret: 12,
    });
    const anchorSummary = anchors
      .map((a) => `Str ${a.stringNum} Fret ${a.fret}`)
      .join(' & ');

    let feedbackHtml = `<span class="prompt-sub">Identify the highlighted note on <strong>${stringLabel}, Fret ${st.target.fret}</strong>.</span>`;
    if (st.answeredPc !== null) {
      const answeredName = formatNoteName(st.answeredPc, notation);
      if (st.isCorrect) {
        feedbackHtml = `<span class="feedback-ok">Correct! <strong>${formatNoteWithOctave(st.target.midi, notation)}</strong> (${getEnharmonicHint(st.target.pc)}).</span>
          ${this.filters.showOctaveAnchors && anchorSummary ? `<span class="anchor-hint">Anchor: ${anchorSummary}</span>` : ''}`;
      } else {
        feedbackHtml = `<span class="feedback-err">You picked ${answeredName} — this fret is <strong>${targetName}</strong> (${formatNoteWithOctave(st.target.midi, notation)}).</span>
          ${this.filters.showOctaveAnchors && anchorSummary ? `<span class="anchor-hint">Anchor: ${anchorSummary}</span>` : ''}`;
      }
    } else if (st.pendingAccidental !== 0) {
      feedbackHtml = `<span class="accent-hint">Modifier active: <strong>${st.pendingAccidental === 1 ? '#' : 'b'}</strong> — press A–G (or Esc to cancel)</span>`;
    }

    const accCells = ACCIDENTAL_ROW.map((item) => {
      if (item.pc === null) return `<span class="note-pad-spacer" aria-hidden="true"></span>`;
      const isTarget = st.answeredPc !== null && item.pc === st.target.pc;
      const isWrongChoice = st.answeredPc === item.pc && !st.isCorrect;
      const cls = isTarget ? 'is-correct' : isWrongChoice ? 'is-wrong' : '';
      return `<button type="button" class="note-btn note-btn-acc ${cls}" data-pc="${item.pc}" ${st.answeredPc !== null ? 'disabled' : ''}>${names[item.pc]}</button>`;
    }).join('');

    const natCells = NATURAL_ROW.map((pc) => {
      const isTarget = st.answeredPc !== null && pc === st.target.pc;
      const isWrongChoice = st.answeredPc === pc && !st.isCorrect;
      const cls = isTarget ? 'is-correct' : isWrongChoice ? 'is-wrong' : '';
      return `<button type="button" class="note-btn note-btn-nat ${cls}" data-pc="${pc}" ${st.answeredPc !== null ? 'disabled' : ''}>${names[pc]}</button>`;
    }).join('');

    headEl.innerHTML = `
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Name That Note</h2>
          <p class="panel-desc">${feedbackHtml}</p>
        </div>
        <div class="panel-actions">
          <button type="button" class="btn-secondary" id="id-hear-btn" title="Shortcut: R">Hear Note (R)</button>
          <button type="button" class="btn-primary" id="id-next-btn" title="Shortcut: Space / Enter">Next →</button>
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="keybed-wrap">
        <div class="note-pad" aria-label="12-note answer pad">
          <div class="note-pad-row note-pad-acc">${accCells}</div>
          <div class="note-pad-row note-pad-nat">${natCells}</div>
        </div>
        <p class="kb-hint">Shortcuts: <code>A</code>–<code>G</code> (prefix <code>#</code> or <code>-</code>, or <code>Shift+Letter</code> for sharp) · <code>R</code> replay</p>
      </div>
    `;

    deckEl.querySelectorAll('.note-btn').forEach((btn) => {
      btn.addEventListener('click', () => this._submitIdentifyAnswer(Number(btn.dataset.pc)));
    });
    headEl.querySelector('#id-hear-btn').onclick = () => this.synth.playNote(st.target.midi);
    headEl.querySelector('#id-next-btn').onclick = () => this._nextIdentifyPrompt();
  }

  _renderFindPanel(headEl, deckEl) {
    const st = this.findState;
    const notation = this.settings.notation;
    const noteName = formatNoteName(st.targetPc, notation);
    const enharmonic = getEnharmonicHint(st.targetPc);
    const strInfo = getStringInfo(st.targetStringNum);

    const promptText =
      st.targets.length === 0
        ? 'No matching notes in current filter.'
        : st.scope === 'single'
          ? `Click <strong>${noteName}</strong> on <strong>${strInfo.fullName}</strong> (${st.foundKeys.size}/${st.targets.length})`
          : `Find all <strong>${noteName}</strong> positions across selected strings (${st.foundKeys.size}/${st.targets.length})`;

    headEl.innerHTML = `
      <div class="panel-header">
        <div class="find-prompt-wrap">
          <div class="big-target-chip">${noteName}</div>
          <div>
            <h2 class="panel-title">${promptText}</h2>
            <p class="panel-desc">
              ${enharmonic !== noteName ? `<span class="muted-pill">Enharmonic: ${enharmonic}</span> ` : ''}
              <span class="${st.completed ? 'feedback-ok' : ''}">${st.hint || 'Click frets directly on the neck below.'}</span>
            </p>
          </div>
        </div>
        <div class="panel-actions">
          <div class="pill-group" id="find-scope-group">
            <button type="button" class="pill-btn ${st.scope === 'single' ? 'is-active' : ''}" data-scope="single">Single String</button>
            <button type="button" class="pill-btn ${st.scope === 'all' ? 'is-active' : ''}" data-scope="all">All Selected Strings</button>
          </div>
          <button type="button" class="btn-secondary" id="find-hear-btn">Hear Pitch (R)</button>
          <button type="button" class="btn-primary" id="find-next-btn">Next →</button>
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="deck-quiet-note">
        <span>Tip: Green markers confirm hits; red markers show the note you clicked and how many frets higher or lower to reach the target.</span>
      </div>
    `;

    headEl.querySelectorAll('#find-scope-group button').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.findState.scope = btn.dataset.scope;
        this._nextFindPrompt();
      });
    });

    headEl.querySelector('#find-hear-btn').onclick = () => {
      if (st.targets[0]) this.synth.playNote(st.targets[0].midi);
    };
    headEl.querySelector('#find-next-btn').onclick = () => this._nextFindPrompt();
  }

  _renderHandsFreePanel(headEl, deckEl) {
    const st = this.handsFreeState;
    const notation = this.settings.notation;
    const noteName = formatNoteName(st.targetPc, notation);
    const strLabel =
      st.scope === 'single'
        ? getStringInfo(st.targetStringNum).fullName
        : 'All Selected Strings';

    const timerOptions = [
      { v: 2, label: '2s' },
      { v: 3, label: '3s' },
      { v: 5, label: '5s' },
      { v: 8, label: '8s' },
      { v: 10, label: '10s' },
      { v: 0, label: 'Manual (Space)' },
    ];

    headEl.innerHTML = `
      <div class="flashcard-strip ${st.revealed ? 'is-revealed' : ''}">
        <div class="flashcard-strip-left">
          <div class="flashcard-note">${noteName}</div>
          <div>
            <div class="flashcard-label">Play on your real guitar</div>
            <div class="flashcard-string">${strLabel} · Frets ${this.filters.minFret}–${this.filters.maxFret}</div>
          </div>
        </div>
        <div class="flashcard-strip-right">
          <div class="flashcard-timer">
            ${
              st.revealed
                ? `Revealed (${st.targets.map((t) => `Str ${t.stringNum}: Fr ${t.fret}`).join(' · ')})`
                : st.intervalSec === 0
                  ? 'Manual pace — press Space to reveal'
                  : st.running
                    ? `Revealing in ${st.secondsLeft}s…`
                    : `Paused (${st.intervalSec}s per card)`
            }
          </div>
          <div class="panel-actions">
            ${
              st.intervalSec > 0
                ? `<button type="button" class="btn-primary" id="hf-play-btn">${st.running ? 'Pause (Space)' : 'Start Drill (Space)'}</button>`
                : ''
            }
            <button type="button" class="btn-secondary" id="hf-reveal-btn">Reveal (R)</button>
            <button type="button" class="btn-secondary" id="hf-next-btn">Next →</button>
          </div>
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="handsfree-deck-row">
        <div class="filter-group">
          <span class="filter-label">Scope</span>
          <div class="pill-group" id="hf-scope">
            <button type="button" class="pill-btn ${st.scope === 'single' ? 'is-active' : ''}" data-scope="single">Single String</button>
            <button type="button" class="pill-btn ${st.scope === 'all' ? 'is-active' : ''}" data-scope="all">All Selected Strings</button>
          </div>
        </div>

        <div class="filter-group">
          <span class="filter-label">Timer</span>
          <div class="pill-group" id="hf-timers">
            ${timerOptions
              .map(
                (t) =>
                  `<button type="button" class="pill-btn ${st.intervalSec === t.v ? 'is-active' : ''}" data-sec="${t.v}">${t.label}</button>`
              )
              .join('')}
          </div>
        </div>

        <label class="toggle-chip">
          <input type="checkbox" id="hf-metronome" ${st.metronome ? 'checked' : ''} />
          <span>Metronome Click</span>
        </label>
      </div>
    `;

    deckEl.querySelectorAll('#hf-scope button').forEach((btn) => {
      btn.onclick = () => {
        this.handsFreeState.scope = btn.dataset.scope;
        this._nextHandsFreePrompt();
      };
    });

    deckEl.querySelectorAll('#hf-timers button').forEach((btn) => {
      btn.onclick = () => {
        this.handsFreeState.intervalSec = Number(btn.dataset.sec);
        this.handsFreeState.running = false;
        this.handsFreeState.secondsLeft = this.handsFreeState.intervalSec;
        this._clearAllTimers();
        this._renderPanel();
      };
    });

    deckEl.querySelector('#hf-metronome').onchange = (e) => {
      this.handsFreeState.metronome = e.target.checked;
    };

    const playBtn = headEl.querySelector('#hf-play-btn');
    if (playBtn) playBtn.onclick = () => this._toggleHandsFreeRunning();
    headEl.querySelector('#hf-reveal-btn').onclick = () => this._revealHandsFree();
    headEl.querySelector('#hf-next-btn').onclick = () => this._nextHandsFreePrompt();
  }

  _renderExplorePanel(headEl, deckEl) {
    const sel = this.exploreState.selected;
    const notation = this.settings.notation;
    const summary = getSummaryStats(96);

    let selectedHtml = `<span class="prompt-sub">Click any fret on the neck to hear its pitch and highlight every octave across all 6 strings.</span>`;
    if (sel) {
      const info = getStringInfo(sel.stringNum);
      const octaves = getAllPositionsForPitchClass(sel.pc, {
        strings: [1, 2, 3, 4, 5, 6],
        minFret: 0,
        maxFret: 15,
      });
      selectedHtml = `
        <div class="explore-readout">
          <span class="big-target-chip">${formatNoteName(sel.pc, notation)}</span>
          <div>
            <strong>${formatNoteWithOctave(sel.midi, notation)}</strong> · ${info.fullName} · Fret ${sel.fret}
            <div class="muted-line">Enharmonic: ${getEnharmonicHint(sel.pc)} · ${octaves.length} positions in frets 0–15</div>
          </div>
        </div>
      `;
    }

    headEl.innerHTML = `
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Fretboard Explorer &amp; Mastery Map</h2>
          <div class="panel-desc">${selectedHtml}</div>
        </div>
        <div class="panel-actions">
          <div class="pill-group" id="exp-ghost-group">
            <button type="button" class="pill-btn ${this.exploreState.ghostMode === 'none' ? 'is-active' : ''}" data-ghost="none">Clean Neck</button>
            <button type="button" class="pill-btn ${this.exploreState.ghostMode === 'natural' ? 'is-active' : ''}" data-ghost="natural">Show Natural Notes</button>
            <button type="button" class="pill-btn ${this.exploreState.ghostMode === 'all' ? 'is-active' : ''}" data-ghost="all">Show All Notes</button>
          </div>
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="explore-footer">
        <span>Practiced cells: <strong>${summary.practicedCells}/${summary.totalCells}</strong> · Mastered: <strong>${summary.masteredCells}</strong>${summary.accuracyPct !== null ? ` · Overall accuracy: <strong>${summary.accuracyPct}%</strong>` : ''}</span>
        <button type="button" class="btn-ghost btn-xs" id="exp-clear-selection">Clear Highlight</button>
      </div>
    `;

    headEl.querySelectorAll('#exp-ghost-group button').forEach((btn) => {
      btn.onclick = () => {
        this.exploreState.ghostMode = btn.dataset.ghost;
        this._updateFretboard();
        this._renderPanel();
      };
    });

    deckEl.querySelector('#exp-clear-selection').onclick = () => {
      this.exploreState.selected = null;
      this._updateFretboard();
      this._renderPanel();
    };
  }
}
