/**
 * Mode 2: Chord Shapes & Inversions Lab
 * Sub-tabs: Explore (decluttered dropdowns + Options popover), Practice (Build/Identify/Changes + Customize drawer),
 * and Position Lock (stay inside one 4-fret box over a progression).
 */

import {
  JAZZ_KEYS,
  formatNoteName,
  formatNoteWithOctave,
  getMidiAt,
  getPitchClassAt,
  getStringInfo,
} from '../theory/music.js';
import {
  CHORD_QUALITIES,
  PROGRESSIONS,
  VOICING_FAMILIES,
  findNearestVoicing,
  getFamily,
  getStringSet,
  mapQualityForFamily,
  solveAllInversions,
  solveProgressionInWindow,
  solveVoicingPositions,
} from '../theory/chords.js';
import { FretboardView } from '../components/fretboard.js';

const FAMILY_ORDER = ['triads', 'drop2', 'drop3', 'shell', 'caged'];
const DRILL_FAMILIES = ['triads', 'drop2', 'drop3', 'shell'];
const WINDOW_PRESETS = [
  { id: '1-4', label: 'Frets 1–4', min: 1, max: 4 },
  { id: '4-7', label: 'Frets 4–7', min: 4, max: 7 },
  { id: '5-8', label: 'Frets 5–8', min: 5, max: 8 },
  { id: '7-10', label: 'Frets 7–10', min: 7, max: 10 },
  { id: '9-12', label: 'Frets 9–12', min: 9, max: 12 },
];

export class ChordLab {
  constructor(rootEl, { synth, settings, session }) {
    this.rootEl = rootEl;
    this.synth = synth;
    this.settings = settings;
    this.drillSession = session || { sessionCorrect: 0, sessionAttempts: 0 };

    this.subMode = 'explore'; // 'explore' | 'drill' | 'position'

    this.explore = {
      rootPc: 0,
      familyId: 'drop2',
      qualityId: 'maj7',
      stringSetId: '4-3-2-1',
      inversionIdx: 0,
      positionIdx: 0,
      labelMode: 'both', // 'both' | 'degrees' | 'notes'
      neckMap: false,
      cycling: false,
      optionsOpen: false,
    };

    this.drill = {
      kind: 'build', // 'build' | 'identify' | 'changes'
      customizeOpen: false,
      families: ['triads', 'drop2'],
      buildState: {
        prompt: null,
        placements: new Map(),
        checked: false,
        isCorrect: false,
        revealed: false,
        feedback: '',
        matchedVoicing: null,
      },
      identifyState: {
        voicing: null,
        showNotes: false,
        guessRootPc: null,
        guessQualityId: null,
        guessInvIdx: null,
        checked: false,
        isCorrect: false,
        feedback: '',
      },
      changesState: {
        progressionId: 'ii-V-I-maj',
        keyPc: 0,
        cycleQuality: 'dom7',
        familyId: 'drop2',
        stringSetId: '4-3-2-1',
        autoVoiceLead: true,
        hideUntilReveal: false,
        intervalSec: 5,
        metronome: true,
        running: false,
        revealed: true,
        secondsLeft: 5,
        stepIndex: 0,
        sequence: [],
      },
    };

    this.positionState = {
      windowId: '5-8',
      progressionId: 'ii-V-I-maj',
      keyPc: 0,
      familyId: 'triads',
      hideUntilReveal: false,
      revealed: true,
      stepIndex: 0,
      sequence: [],
    };

    this._timers = new Set();
    this._intervals = new Set();
    this._docClickHandler = () => {
      if (this.explore.optionsOpen) {
        this.explore.optionsOpen = false;
        const pop = this.rootEl.querySelector('#cl-options-popover');
        if (pop) pop.classList.add('hidden');
      }
    };
    document.addEventListener('click', this._docClickHandler);

    this.fretboard = null;
    this._renderShell();
    this._refreshAll();
  }

  destroy() {
    this._clearAllTimers();
    document.removeEventListener('click', this._docClickHandler);
    this.rootEl.replaceChildren();
  }

  _clearAllTimers() {
    for (const id of this._timers) clearTimeout(id);
    for (const id of this._intervals) clearInterval(id);
    this._timers.clear();
    this._intervals.clear();
    this.explore.cycling = false;
    this.drill.changesState.running = false;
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
    if (this.subMode === 'drill' && this.drill.kind === 'changes') {
      this._rebuildChangesSequence(true);
    } else if (this.subMode === 'position') {
      this._rebuildPositionSequence(true);
    }
    this._refreshAll();
  }

  handleKeyDown(e) {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return false;
    const key = e.key.toLowerCase();

    if (this.subMode === 'explore') {
      const voicing = this._getCurrentExploreVoicing();
      if (key === ' ') {
        e.preventDefault();
        if (voicing) this.synth.strumChord(voicing.notes);
        return true;
      }
      if (key === 'a') {
        if (voicing) this.synth.arpeggiateChord(voicing.notes);
        return true;
      }
      if (key === 'arrowright') {
        const fam = getFamily(this.explore.familyId);
        this.explore.inversionIdx = (this.explore.inversionIdx + 1) % fam.inversions.length;
        this.explore.positionIdx = 0;
        this._refreshAll();
        const nextV = this._getCurrentExploreVoicing();
        if (nextV) this.synth.strumChord(nextV.notes);
        return true;
      }
      if (key === 'arrowleft') {
        const fam = getFamily(this.explore.familyId);
        this.explore.inversionIdx =
          (this.explore.inversionIdx - 1 + fam.inversions.length) % fam.inversions.length;
        this.explore.positionIdx = 0;
        this._refreshAll();
        const nextV = this._getCurrentExploreVoicing();
        if (nextV) this.synth.strumChord(nextV.notes);
        return true;
      }
    }

    if (this.subMode === 'position') {
      const ps = this.positionState;
      const item = ps.sequence[ps.stepIndex];
      if (key === ' ') {
        e.preventDefault();
        if (item) this.synth.strumChord(item.voicing.notes);
        return true;
      }
      if (key === 'r') {
        ps.revealed = true;
        if (item) this.synth.strumChord(item.voicing.notes);
        this._refreshAll();
        return true;
      }
      if (key === 'arrowright' || key === 'enter') {
        this._stepPositionLock(1);
        return true;
      }
      if (key === 'arrowleft') {
        this._stepPositionLock(-1);
        return true;
      }
    }

    if (this.subMode === 'drill') {
      if (this.drill.kind === 'build') {
        if (key === ' ') {
          e.preventDefault();
          this._previewBuildPlacement();
          return true;
        }
        if (key === 'enter') {
          e.preventDefault();
          if (this.drill.buildState.checked || this.drill.buildState.revealed) {
            this._nextBuildPrompt();
          } else {
            this._checkBuildAnswer();
          }
          return true;
        }
        if (key === 'r') {
          this._revealBuildAnswer();
          return true;
        }
      } else if (this.drill.kind === 'identify') {
        if (key === ' ') {
          e.preventDefault();
          if (this.drill.identifyState.voicing) {
            this.synth.strumChord(this.drill.identifyState.voicing.notes);
          }
          return true;
        }
        if (key === 'enter') {
          e.preventDefault();
          if (this.drill.identifyState.checked) {
            this._nextIdentifyShapePrompt();
          } else {
            this._checkIdentifyShapeAnswer();
          }
          return true;
        }
      } else if (this.drill.kind === 'changes') {
        const cs = this.drill.changesState;
        if (key === ' ') {
          e.preventDefault();
          if (cs.intervalSec === 0) {
            if (!cs.revealed) {
              this._revealCurrentChange();
            } else {
              this._advanceChange(1);
            }
          } else {
            this._toggleChangesRunning();
          }
          return true;
        }
        if (key === 'r') {
          this._revealCurrentChange();
          return true;
        }
        if (key === 'arrowright' || key === 'enter') {
          this._advanceChange(1);
          return true;
        }
        if (key === 'arrowleft') {
          this._advanceChange(-1);
          return true;
        }
      }
    }

    return false;
  }

  _renderShell() {
    this.rootEl.innerHTML = `
      <div class="chordlab-layout">
        <div class="subtab-bar chord-submode-bar">
          <div class="underline-tabs" id="cl-submode-tabs" role="tablist" aria-label="Chord Lab modes">
            <button type="button" class="subtab-btn" data-submode="explore" role="tab">Explore</button>
            <button type="button" class="subtab-btn" data-submode="drill" role="tab">Practice</button>
            <button type="button" class="subtab-btn" data-submode="position" role="tab">Position Lock</button>
          </div>
          <div class="chordlab-right-tools" id="cl-top-tools"></div>
        </div>

        <div id="cl-drill-nav" class="drill-nav-strip hidden"></div>

        <section class="stage-sheet" aria-label="Chord Lab stage">
          <div class="stage-head" id="cl-stage-head"></div>
          <div class="fretboard-stage">
            <div id="cl-svg-mount" class="fretboard-mount"></div>
            <div class="fretboard-legend" id="cl-legend"></div>
          </div>
          <div class="stage-deck" id="cl-stage-deck"></div>
        </section>

        <div class="customize-bar hidden" id="cl-customize-bar">
          <span class="scope-summary" id="cl-scope-summary"></span>
          <button type="button" class="btn-secondary btn-sm" id="cl-toggle-customize" aria-expanded="false">
            Customize ▾
          </button>
        </div>

        <section class="console-strip filter-bar hidden" id="cl-controls-card"></section>
      </div>
    `;

    this.fretboard = new FretboardView(this.rootEl.querySelector('#cl-svg-mount'), {
      onFretClick: (cell) => this._onFretClick(cell),
    });

    this.rootEl.querySelectorAll('#cl-submode-tabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.submode;
        if (next && next !== this.subMode) {
          this._clearAllTimers();
          this.subMode = next;
          if (this.subMode === 'drill') {
            this._ensureDrillInitialized();
          } else if (this.subMode === 'position' && this.positionState.sequence.length === 0) {
            this._rebuildPositionSequence(false);
          }
          this._refreshAll();
        }
      });
    });

    this.rootEl.querySelector('#cl-toggle-customize').addEventListener('click', () => {
      this.drill.customizeOpen = !this.drill.customizeOpen;
      this._syncDrillCustomize();
    });
  }

  _syncDrillCustomize() {
    const bar = this.rootEl.querySelector('#cl-customize-bar');
    const card = this.rootEl.querySelector('#cl-controls-card');
    const btn = this.rootEl.querySelector('#cl-toggle-customize');
    const sum = this.rootEl.querySelector('#cl-scope-summary');

    if (this.subMode !== 'drill') {
      bar.classList.add('hidden');
      card.classList.add('hidden');
      return;
    }

    bar.classList.remove('hidden');
    card.classList.toggle('hidden', !this.drill.customizeOpen);
    btn.textContent = this.drill.customizeOpen ? 'Customize ▴' : 'Customize ▾';
    btn.setAttribute('aria-expanded', String(this.drill.customizeOpen));

    if (this.drill.kind === 'changes') {
      const cs = this.drill.changesState;
      const progName =
        cs.progressionId === 'random'
          ? 'Random Chords'
          : PROGRESSIONS[cs.progressionId]?.name || cs.progressionId;
      sum.textContent = `${progName} · ${getFamily(cs.familyId).shortName} (${cs.stringSetId})${cs.autoVoiceLead ? ' · Voice-Led' : ''}`;
    } else {
      const fams = this.drill.families.map((id) => VOICING_FAMILIES[id].shortName).join(' · ');
      sum.textContent = `Families: ${fams}`;
    }
  }

  _ensureDrillInitialized() {
    if (this.drill.kind === 'build' && !this.drill.buildState.prompt) {
      this._nextBuildPrompt(false);
    } else if (this.drill.kind === 'identify' && !this.drill.identifyState.voicing) {
      this._nextIdentifyShapePrompt(false);
    } else if (this.drill.kind === 'changes' && this.drill.changesState.sequence.length === 0) {
      this._rebuildChangesSequence(false);
    }
  }

  _refreshAll() {
    this.rootEl.querySelectorAll('#cl-submode-tabs button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.submode === this.subMode);
    });

    if (this.subMode === 'explore') {
      this._renderExploreControls();
      this._updateExploreFretboard();
      this._renderExploreBottom();
    } else if (this.subMode === 'position') {
      if (this.positionState.sequence.length === 0) {
        this._rebuildPositionSequence(false);
      }
      this._renderPositionView();
    } else {
      this._ensureDrillInitialized();
      this._renderDrillControls();
      this._updateDrillFretboard();
      this._renderDrillBottom();
    }
    this._syncDrillCustomize();
    this._renderTopTools();
  }

  _renderTopTools() {
    const toolsEl = this.rootEl.querySelector('#cl-top-tools');
    if (this.subMode === 'explore') {
      toolsEl.innerHTML = `<span class="quiet-tag">Chord Voicings &amp; Inversions</span>`;
    } else if (this.subMode === 'position') {
      const win = WINDOW_PRESETS.find((w) => w.id === this.positionState.windowId) || WINDOW_PRESETS[2];
      toolsEl.innerHTML = `<span class="quiet-tag">Locked Window: ${win.label}</span>`;
    } else {
      const acc =
        this.drillSession.sessionAttempts > 0
          ? `${Math.round((this.drillSession.sessionCorrect / this.drillSession.sessionAttempts) * 100)}%`
          : '—';
      toolsEl.innerHTML = `
        <div class="stat-pill"><span class="stat-k">Drill Score</span><span class="stat-v">${this.drillSession.sessionCorrect}/${this.drillSession.sessionAttempts} (${acc})</span></div>
      `;
    }
  }

  // =====================================================================
  // SUB-MODE A: EXPLORE (Calm dropdowns + Inversion pills + Options popover)
  // =====================================================================

  _getCurrentExplorePositions() {
    return solveVoicingPositions({
      familyId: this.explore.familyId,
      qualityId: this.explore.qualityId,
      rootPc: this.explore.rootPc,
      stringSetId: this.explore.stringSetId,
      inversionIdx: this.explore.inversionIdx,
      notation: this.settings.notation,
      maxFret: 15,
    });
  }

  _getCurrentExploreVoicing() {
    const list = this._getCurrentExplorePositions();
    if (list.length === 0) return null;
    const idx = Math.max(0, Math.min(list.length - 1, this.explore.positionIdx));
    return list[idx];
  }

  _formatMarkerLabels(note, labelMode) {
    if (labelMode === 'degrees') return { label: note.degree, subLabel: null };
    if (labelMode === 'notes') return { label: note.noteName, subLabel: null };
    return { label: note.noteName, subLabel: note.degree };
  }

  _renderExploreControls() {
    const headEl = this.rootEl.querySelector('#cl-stage-head');
    const drillNav = this.rootEl.querySelector('#cl-drill-nav');
    drillNav.classList.add('hidden');
    drillNav.innerHTML = '';

    const fam = getFamily(this.explore.familyId);
    const voicing = this._getCurrentExploreVoicing();
    const positions = this._getCurrentExplorePositions();

    const invButtons = fam.inversions
      .map(
        (inv) =>
          `<button type="button" class="pill-btn ${this.explore.inversionIdx === inv.idx ? 'is-active' : ''}" data-inv="${inv.idx}">${inv.label}</button>`
      )
      .join('');

    const posButtons =
      positions.length > 1
        ? `<div class="pill-group" id="ex-pos-group">${positions
            .map(
              (p, i) =>
                `<button type="button" class="pill-btn ${this.explore.positionIdx === i ? 'is-active' : ''}" data-pos="${i}">Pos ${i + 1} (fr ${p.minFret})</button>`
            )
            .join('')}</div>`
        : '';

    headEl.innerHTML = `
      <div class="explore-hero-rail">
        <div class="voicing-title-row">
          <h2 class="chord-symbol-lg">${voicing ? voicing.chordSymbol : '—'}</h2>
          <span class="inv-badge">${voicing ? voicing.inversionLabel : ''}</span>
          <span class="muted-pill">${fam.shortName}</span>
          ${
            voicing
              ? `<span class="hero-meta">Bass <strong>${voicing.bassNote.noteName}</strong> (${voicing.bassNote.degree}) · Top <strong>${voicing.topNote.noteName}</strong> (${voicing.topNote.degree}) · Span ${voicing.span}</span>`
              : ''
          }
        </div>
        <div class="panel-actions">
          <button type="button" class="btn-primary btn-sm" id="ex-strum-btn">Strum (Space)</button>
          <div class="popover-anchor">
            <button type="button" class="btn-secondary btn-sm" id="cl-options-btn">Options ▾</button>
            <div class="popover-menu ${this.explore.optionsOpen ? '' : 'hidden'}" id="cl-options-popover">
              <button type="button" class="popover-action-btn" id="ex-arp-btn">
                <span>Arpeggiate</span><kbd>A</kbd>
              </button>
              <button type="button" class="popover-action-btn" id="ex-cycle-btn">
                <span>${this.explore.cycling ? 'Stop Cycle' : 'Cycle Up Neck ↻'}</span>
              </button>
              <div class="popover-divider"></div>
              <label class="popover-check">
                <input type="checkbox" id="ex-neck-map" ${this.explore.neckMap ? 'checked' : ''} />
                <span>Neck Map (Sibling Inversions)</span>
              </label>
              <div class="popover-divider"></div>
              <div class="popover-row popover-row-col">
                <span class="popover-label">Marker Labels</span>
                <div class="pill-group" id="cl-label-mode">
                  <button type="button" class="pill-btn btn-xs ${this.explore.labelMode === 'both' ? 'is-active' : ''}" data-lbl="both">Notes + Deg</button>
                  <button type="button" class="pill-btn btn-xs ${this.explore.labelMode === 'degrees' ? 'is-active' : ''}" data-lbl="degrees">Degrees</button>
                  <button type="button" class="pill-btn btn-xs ${this.explore.labelMode === 'notes' ? 'is-active' : ''}" data-lbl="notes">Notes</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="inversion-rail">
        <span class="filter-label">${this.explore.familyId === 'caged' ? 'Shape' : 'Inversion'}</span>
        <div class="pill-group" id="ex-inv-group">${invButtons}</div>
        ${posButtons}
      </div>
    `;

    headEl.querySelectorAll('#ex-inv-group button').forEach((btn) => {
      btn.onclick = () => {
        this._stopCycle();
        this.explore.inversionIdx = Number(btn.dataset.inv);
        this.explore.positionIdx = 0;
        this._refreshAll();
        const v = this._getCurrentExploreVoicing();
        if (v) this.synth.strumChord(v.notes);
      };
    });

    headEl.querySelectorAll('#ex-pos-group button').forEach((btn) => {
      btn.onclick = () => {
        this._stopCycle();
        this.explore.positionIdx = Number(btn.dataset.pos);
        this._refreshAll();
        const v = this._getCurrentExploreVoicing();
        if (v) this.synth.strumChord(v.notes);
      };
    });

    headEl.querySelector('#ex-strum-btn').onclick = () => {
      if (voicing) this.synth.strumChord(voicing.notes);
    };

    const optBtn = headEl.querySelector('#cl-options-btn');
    const optPop = headEl.querySelector('#cl-options-popover');
    optBtn.onclick = (e) => {
      e.stopPropagation();
      this.explore.optionsOpen = !this.explore.optionsOpen;
      optPop.classList.toggle('hidden', !this.explore.optionsOpen);
    };
    optPop.onclick = (e) => e.stopPropagation();

    headEl.querySelector('#ex-arp-btn').onclick = () => {
      if (voicing) this.synth.arpeggiateChord(voicing.notes);
    };

    headEl.querySelector('#ex-neck-map').onchange = (e) => {
      this.explore.neckMap = e.target.checked;
      this._updateExploreFretboard();
    };

    headEl.querySelector('#ex-cycle-btn').onclick = () => {
      if (this.explore.cycling) {
        this._stopCycle();
        this._refreshAll();
      } else {
        this.explore.optionsOpen = false;
        this._startCycleUpNeck();
      }
    };

    headEl.querySelectorAll('#cl-label-mode button').forEach((btn) => {
      btn.onclick = () => {
        this.explore.labelMode = btn.dataset.lbl;
        this._refreshAll();
      };
    });
  }

  _stopCycle() {
    this._clearAllTimers();
    this.explore.cycling = false;
  }

  _startCycleUpNeck() {
    this._clearAllTimers();
    const allInvs = solveAllInversions({
      familyId: this.explore.familyId,
      qualityId: this.explore.qualityId,
      rootPc: this.explore.rootPc,
      stringSetId: this.explore.stringSetId,
      notation: this.settings.notation,
      maxFret: 15,
    });
    if (allInvs.length === 0) return;

    this.explore.cycling = true;
    let step = 0;

    const playStep = () => {
      if (!this.explore.cycling || this.subMode !== 'explore') return;
      const target = allInvs[step % allInvs.length];
      this.explore.inversionIdx = target.inversionIdx;
      const positions = this._getCurrentExplorePositions();
      const matchIdx = positions.findIndex((p) => p.id === target.id);
      this.explore.positionIdx = matchIdx >= 0 ? matchIdx : 0;

      this._refreshAll();
      this.synth.strumChord(target.notes);
      step++;
    };

    playStep();
    this._setInterval(playStep, 1200);
  }

  _updateExploreFretboard() {
    const voicing = this._getCurrentExploreVoicing();
    const fam = getFamily(this.explore.familyId);
    const ss = getStringSet(this.explore.familyId, this.explore.stringSetId);

    const markers = voicing
      ? voicing.notes.map((n) => {
          const { label, subLabel } = this._formatMarkerLabels(n, this.explore.labelMode);
          return {
            stringNum: n.stringNum,
            fret: n.fret,
            role: n.role,
            label,
            subLabel,
          };
        })
      : [];

    let secondaryMarkers = [];
    if (this.explore.neckMap) {
      const occupied = new Set(markers.map((m) => `${m.stringNum}-${m.fret}`));
      const all = solveAllInversions({
        familyId: this.explore.familyId,
        qualityId: this.explore.qualityId,
        rootPc: this.explore.rootPc,
        stringSetId: this.explore.stringSetId,
        notation: this.settings.notation,
        maxFret: 15,
      });
      for (const v of all) {
        for (const n of v.notes) {
          const k = `${n.stringNum}-${n.fret}`;
          if (occupied.has(k)) continue;
          occupied.add(k);
          secondaryMarkers.push({
            stringNum: n.stringNum,
            fret: n.fret,
            role: 'secondary',
            label: n.degree,
          });
        }
      }
    }

    this.fretboard.update({
      notation: this.settings.notation,
      activeStrings: this.explore.familyId === 'caged' ? [1, 2, 3, 4, 5, 6] : ss.strings,
      activeFretRange: [0, 15],
      mutedStrings: voicing ? voicing.mutedStrings : [],
      markers,
      secondaryMarkers,
      outlineMarkers: [],
      windowRange: null,
      ghostMode: 'none',
      showHeatmap: false,
    });

    this._renderChordLegend(this.rootEl.querySelector('#cl-legend'), fam.description);
  }

  _renderChordLegend(el, extraNote = '') {
    if (!el) return;
    el.innerHTML = `
      <span class="legend-item"><span class="dot dot-root"></span>Root (R)</span>
      <span class="legend-item"><span class="dot dot-third"></span>3rd</span>
      <span class="legend-item"><span class="dot dot-fifth"></span>5th</span>
      <span class="legend-item"><span class="dot dot-seventh"></span>7th</span>
      ${extraNote ? `<span class="legend-note">${extraNote}</span>` : ''}
    `;
  }

  _renderExploreBottom() {
    const deck = this.rootEl.querySelector('#cl-stage-deck');
    const voicing = this._getCurrentExploreVoicing();
    const notation = this.settings.notation;
    const fam = getFamily(this.explore.familyId);

    const rowsHtml = voicing
      ? [...voicing.notes]
          .sort((a, b) => a.stringNum - b.stringNum)
          .map((n) => {
            const s = getStringInfo(n.stringNum);
            return `
              <tr>
                <td>Str ${s.label}</td>
                <td class="mono-cell">Fret ${n.fret}</td>
                <td><strong>${formatNoteWithOctave(n.midi, notation)}</strong></td>
                <td><span class="role-badge role-${n.role}">${n.degree}</span></td>
              </tr>
            `;
          })
          .join('')
      : '';

    deck.innerHTML = `
      <div class="explore-split-deck">
        <div class="dropdown-console-grid">
          <label class="field-select">
            <span class="filter-label">Root Key</span>
            <select id="ex-root-sel" class="select-field">
              ${JAZZ_KEYS.map(
                (k) =>
                  `<option value="${k.pc}" ${this.explore.rootPc === k.pc ? 'selected' : ''}>${formatNoteName(k.pc, notation)}</option>`
              ).join('')}
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">Voicing Family</span>
            <select id="ex-family-sel" class="select-field">
              ${FAMILY_ORDER.map(
                (fId) =>
                  `<option value="${fId}" ${this.explore.familyId === fId ? 'selected' : ''}>${VOICING_FAMILIES[fId].name}</option>`
              ).join('')}
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">Quality</span>
            <select id="ex-quality-sel" class="select-field">
              ${fam.qualities
                .map(
                  (qId) =>
                    `<option value="${qId}" ${this.explore.qualityId === qId ? 'selected' : ''}>${CHORD_QUALITIES[qId].name}</option>`
                )
                .join('')}
            </select>
          </label>

          <label class="field-select">
            <span class="filter-label">String Set</span>
            <select id="ex-ss-sel" class="select-field">
              ${fam.stringSets
                .map(
                  (ss) =>
                    `<option value="${ss.id}" ${this.explore.stringSetId === ss.id ? 'selected' : ''}>${ss.label}</option>`
                )
                .join('')}
            </select>
          </label>
        </div>

        <div class="voicing-table-wrap">
          <div class="spec-heading">
            <span class="filter-label">Voicing Breakdown</span>
            ${voicing ? `<span class="mono-cell spec-frets">Frets ${voicing.minFret}–${voicing.maxFret}</span>` : ''}
          </div>
          ${
            voicing
              ? `<table class="voicing-table">
                  <thead>
                    <tr><th>String</th><th>Fret</th><th>Pitch</th><th>Degree</th></tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>`
              : `<p class="empty-msg">No voicing found in frets 0–15 for this combination.</p>`
          }
        </div>
      </div>
    `;

    deck.querySelector('#ex-root-sel').onchange = (e) => {
      this._stopCycle();
      this.explore.rootPc = Number(e.target.value);
      this.explore.positionIdx = 0;
      this._refreshAll();
      const v = this._getCurrentExploreVoicing();
      if (v) this.synth.strumChord(v.notes);
    };

    deck.querySelector('#ex-family-sel').onchange = (e) => {
      this._stopCycle();
      const nextFamId = e.target.value;
      const nextFam = getFamily(nextFamId);
      this.explore.familyId = nextFamId;
      this.explore.qualityId = mapQualityForFamily(this.explore.qualityId, nextFamId);
      this.explore.stringSetId = nextFam.stringSets[0].id;
      this.explore.inversionIdx = 0;
      this.explore.positionIdx = 0;
      this._refreshAll();
      const v = this._getCurrentExploreVoicing();
      if (v) this.synth.strumChord(v.notes);
    };

    deck.querySelector('#ex-quality-sel').onchange = (e) => {
      this._stopCycle();
      this.explore.qualityId = e.target.value;
      this.explore.positionIdx = 0;
      this._refreshAll();
      const v = this._getCurrentExploreVoicing();
      if (v) this.synth.strumChord(v.notes);
    };

    deck.querySelector('#ex-ss-sel').onchange = (e) => {
      this._stopCycle();
      this.explore.stringSetId = e.target.value;
      this.explore.positionIdx = 0;
      this._refreshAll();
      const v = this._getCurrentExploreVoicing();
      if (v) this.synth.strumChord(v.notes);
    };
  }

  // =====================================================================
  // SUB-MODE B: PRACTICE & DRILL (Build, Identify, Changes + Customize drawer)
  // =====================================================================

  _renderDrillControls() {
    const drillNav = this.rootEl.querySelector('#cl-drill-nav');
    const card = this.rootEl.querySelector('#cl-controls-card');
    const kind = this.drill.kind;

    drillNav.classList.remove('hidden');
    drillNav.innerHTML = `
      <div class="pill-group" id="dr-kind-group">
        <button type="button" class="pill-btn ${kind === 'build' ? 'is-active' : ''}" data-kind="build">Build Voicing</button>
        <button type="button" class="pill-btn ${kind === 'identify' ? 'is-active' : ''}" data-kind="identify">Identify Shape</button>
        <button type="button" class="pill-btn ${kind === 'changes' ? 'is-active' : ''}" data-kind="changes">Changes Flow</button>
      </div>
    `;

    let consoleHtml = '';
    if (kind !== 'changes') {
      consoleHtml = `
        <div class="filter-row">
          <div class="filter-group">
            <span class="filter-label">Include Families</span>
            <div class="pill-group" id="dr-fam-scope">
              ${DRILL_FAMILIES.map((fId) => {
                const active = this.drill.families.includes(fId);
                return `<button type="button" class="pill-btn ${active ? 'is-active' : ''}" data-fam="${fId}">${VOICING_FAMILIES[fId].shortName}</button>`;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    } else {
      const cs = this.drill.changesState;
      const progOptions = [
        { id: 'random', name: 'Random Chords & Inversions' },
        ...Object.values(PROGRESSIONS).map((p) => ({ id: p.id, name: p.name })),
      ];
      const showKeySelect = cs.progressionId === 'ii-V-I-maj' || cs.progressionId === 'ii-V-i-min';
      const showCycleQ = cs.progressionId === 'cycle-4ths';
      const fam = getFamily(cs.familyId);

      consoleHtml = `
        <div class="filter-row">
          <div class="filter-group">
            <span class="filter-label">Progression</span>
            <select id="chg-prog-sel" class="select-md">
              ${progOptions
                .map(
                  (p) =>
                    `<option value="${p.id}" ${cs.progressionId === p.id ? 'selected' : ''}>${p.name}</option>`
                )
                .join('')}
            </select>
          </div>
          ${
            showKeySelect
              ? `<div class="filter-group">
                  <span class="filter-label">Key</span>
                  <select id="chg-key-sel" class="select-sm">
                    ${JAZZ_KEYS.map(
                      (k) =>
                        `<option value="${k.pc}" ${cs.keyPc === k.pc ? 'selected' : ''}>${formatNoteName(k.pc, this.settings.notation)}</option>`
                    ).join('')}
                  </select>
                </div>`
              : ''
          }
          ${
            showCycleQ
              ? `<div class="filter-group">
                  <span class="filter-label">Chord Type</span>
                  <select id="chg-cycle-q" class="select-sm">
                    ${['maj7', 'dom7', 'min7', 'min7b5', 'maj', 'min']
                      .map(
                        (q) =>
                          `<option value="${q}" ${cs.cycleQuality === q ? 'selected' : ''}>${CHORD_QUALITIES[q].name}</option>`
                      )
                      .join('')}
                  </select>
                </div>`
              : ''
          }
          <div class="filter-group">
            <span class="filter-label">Family</span>
            <div class="pill-group" id="chg-fam-group">
              ${DRILL_FAMILIES.map(
                (fId) =>
                  `<button type="button" class="pill-btn ${cs.familyId === fId ? 'is-active' : ''}" data-fam="${fId}">${VOICING_FAMILIES[fId].shortName}</button>`
              ).join('')}
            </div>
          </div>
          <div class="filter-group">
            <span class="filter-label">String Set</span>
            <div class="pill-group" id="chg-ss-group">
              ${fam.stringSets
                .map(
                  (ss) =>
                    `<button type="button" class="pill-btn ${cs.stringSetId === ss.id ? 'is-active' : ''}" data-ss="${ss.id}">${ss.shortLabel}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>
        <div class="filter-row filter-row-secondary">
          <div class="filter-group">
            <label class="toggle-chip">
              <input type="checkbox" id="chg-voice-lead" ${cs.autoVoiceLead ? 'checked' : ''} />
              <span>Auto Voice-Leading</span>
            </label>
            <label class="toggle-chip">
              <input type="checkbox" id="chg-hide-diagram" ${cs.hideUntilReveal ? 'checked' : ''} />
              <span>Hide Diagram Until Reveal</span>
            </label>
            <label class="toggle-chip">
              <input type="checkbox" id="chg-metronome" ${cs.metronome ? 'checked' : ''} />
              <span>Metronome</span>
            </label>
          </div>
        </div>
      `;
    }

    card.innerHTML = consoleHtml;

    drillNav.querySelectorAll('#dr-kind-group button').forEach((btn) => {
      btn.onclick = () => {
        this._clearAllTimers();
        this.drill.kind = btn.dataset.kind;
        this._ensureDrillInitialized();
        this._refreshAll();
      };
    });

    card.querySelectorAll('#dr-fam-scope button').forEach((btn) => {
      btn.onclick = () => {
        const fId = btn.dataset.fam;
        const exists = this.drill.families.includes(fId);
        if (exists && this.drill.families.length === 1) return;
        this.drill.families = exists
          ? this.drill.families.filter((x) => x !== fId)
          : [...this.drill.families, fId];
        if (this.drill.kind === 'build') {
          this._nextBuildPrompt(false);
        } else if (this.drill.kind === 'identify') {
          this._nextIdentifyShapePrompt(false);
        }
        this._refreshAll();
      };
    });

    if (kind === 'changes') {
      const cs = this.drill.changesState;
      card.querySelector('#chg-prog-sel').onchange = (e) => {
        cs.progressionId = e.target.value;
        this._rebuildChangesSequence(false);
        this._refreshAll();
      };
      const keySel = card.querySelector('#chg-key-sel');
      if (keySel) {
        keySel.onchange = (e) => {
          cs.keyPc = Number(e.target.value);
          this._rebuildChangesSequence(false);
          this._refreshAll();
        };
      }
      const cycleQ = card.querySelector('#chg-cycle-q');
      if (cycleQ) {
        cycleQ.onchange = (e) => {
          cs.cycleQuality = e.target.value;
          this._rebuildChangesSequence(false);
          this._refreshAll();
        };
      }
      card.querySelectorAll('#chg-fam-group button').forEach((btn) => {
        btn.onclick = () => {
          cs.familyId = btn.dataset.fam;
          cs.stringSetId = getFamily(cs.familyId).stringSets[0].id;
          this._rebuildChangesSequence(false);
          this._refreshAll();
        };
      });
      card.querySelectorAll('#chg-ss-group button').forEach((btn) => {
        btn.onclick = () => {
          cs.stringSetId = btn.dataset.ss;
          this._rebuildChangesSequence(false);
          this._refreshAll();
        };
      });
      card.querySelector('#chg-voice-lead').onchange = (e) => {
        cs.autoVoiceLead = e.target.checked;
        this._rebuildChangesSequence(false);
        this._refreshAll();
      };
      card.querySelector('#chg-hide-diagram').onchange = (e) => {
        cs.hideUntilReveal = e.target.checked;
        cs.revealed = !cs.hideUntilReveal;
        this._refreshAll();
      };
      card.querySelector('#chg-metronome').onchange = (e) => {
        cs.metronome = e.target.checked;
      };
    }
  }

  _pickRandomPromptSpec() {
    const familyId =
      this.drill.families[Math.floor(Math.random() * this.drill.families.length)];
    const fam = getFamily(familyId);
    const qualityId = fam.qualities[Math.floor(Math.random() * fam.qualities.length)];
    const stringSet = fam.stringSets[Math.floor(Math.random() * fam.stringSets.length)];
    const inv = fam.inversions[Math.floor(Math.random() * fam.inversions.length)];
    const rootPc = Math.floor(Math.random() * 12);
    return { familyId, qualityId, stringSet, inv, rootPc };
  }

  _nextBuildPrompt(shouldRefresh = true) {
    const { familyId, qualityId, stringSet, inv, rootPc } = this._pickRandomPromptSpec();
    const validPositions = solveVoicingPositions({
      familyId,
      qualityId,
      rootPc,
      stringSetId: stringSet.id,
      inversionIdx: inv.idx,
      notation: this.settings.notation,
      maxFret: 15,
    });

    this.drill.buildState = {
      prompt: {
        familyId,
        qualityId,
        rootPc,
        stringSetId: stringSet.id,
        stringSetLabel: stringSet.shortLabel,
        targetStrings: [...stringSet.strings],
        inversionIdx: inv.idx,
        inversionLabel: inv.label,
        validPositions,
      },
      placements: new Map(),
      checked: false,
      isCorrect: false,
      revealed: false,
      feedback: '',
      matchedVoicing: null,
    };

    if (shouldRefresh) this._refreshAll();
  }

  _onFretClick(cell) {
    if (this.subMode !== 'drill' || this.drill.kind !== 'build') {
      this.synth.playNote(cell.midi);
      return;
    }

    const st = this.drill.buildState;
    if (!st.prompt || st.checked || st.revealed) {
      this.synth.playNote(cell.midi);
      return;
    }

    if (!st.prompt.targetStrings.includes(cell.stringNum)) {
      st.feedback = `Place notes only on the highlighted strings (${st.prompt.stringSetLabel}).`;
      this._renderDrillBottom();
      return;
    }

    this.synth.playNote(cell.midi);
    const existing = st.placements.get(cell.stringNum);
    if (existing === cell.fret) {
      st.placements.delete(cell.stringNum);
    } else {
      st.placements.set(cell.stringNum, cell.fret);
    }
    st.feedback = '';
    this._updateDrillFretboard();
    this._renderDrillBottom();
  }

  _previewBuildPlacement() {
    const st = this.drill.buildState;
    if (!st.placements || st.placements.size === 0) return;
    const midis = [...st.placements.entries()].map(([sNum, fret]) => getMidiAt(sNum, fret));
    this.synth.strumChord(midis);
  }

  _checkBuildAnswer() {
    const st = this.drill.buildState;
    if (!st.prompt || st.checked || st.revealed) return;

    if (st.placements.size < st.prompt.targetStrings.length) {
      st.feedback = `Place a note on every target string (${st.placements.size}/${st.prompt.targetStrings.length}).`;
      this._renderDrillBottom();
      return;
    }

    let exactMatch = null;
    let closestRef = st.prompt.validPositions[0];
    let bestOverlap = -1;

    for (const candidate of st.prompt.validPositions) {
      let overlap = 0;
      for (const n of candidate.notes) {
        if (st.placements.get(n.stringNum) === n.fret) {
          overlap++;
        }
      }
      if (overlap === candidate.notes.length) {
        exactMatch = candidate;
        break;
      }
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        closestRef = candidate;
      }
    }

    st.checked = true;
    st.isCorrect = Boolean(exactMatch);
    st.matchedVoicing = exactMatch || closestRef;

    this.drillSession.sessionAttempts++;
    if (st.isCorrect) {
      this.drillSession.sessionCorrect++;
      st.feedback = `Nailed it! ${st.matchedVoicing.chordSymbol} (${st.matchedVoicing.inversionLabel}) — frets ${st.matchedVoicing.notes.map((n) => n.fret).join('-')}.`;
      this.synth.playFeedback('correct');
      this.synth.strumChord(st.matchedVoicing.notes);
    } else {
      const mistakes = closestRef.notes
        .filter((n) => st.placements.get(n.stringNum) !== n.fret)
        .map((n) => {
          const userFret = st.placements.get(n.stringNum);
          const userNote = formatNoteName(getPitchClassAt(n.stringNum, userFret), this.settings.notation);
          return `Str ${n.stringNum}: played ${userNote} (fr ${userFret}), expected ${n.noteName} (${n.degree}, fr ${n.fret})`;
        });
      st.feedback = `Not quite — ${mistakes.join(' · ')}`;
      this.synth.playFeedback('wrong');
    }

    this._refreshAll();
  }

  _revealBuildAnswer() {
    const st = this.drill.buildState;
    if (!st.prompt) return;
    const ref = st.prompt.validPositions[0];
    st.revealed = true;
    st.checked = true;
    st.isCorrect = false;
    st.matchedVoicing = ref;
    st.feedback = `Solution shown: ${ref.chordSymbol} (${ref.inversionLabel}) — frets ${ref.notes.map((n) => n.fret).join('-')}.`;
    this.synth.strumChord(ref.notes);
    this._refreshAll();
  }

  _nextIdentifyShapePrompt(shouldRefresh = true) {
    const { familyId, qualityId, stringSet, inv, rootPc } = this._pickRandomPromptSpec();
    const positions = solveVoicingPositions({
      familyId,
      qualityId,
      rootPc,
      stringSetId: stringSet.id,
      inversionIdx: inv.idx,
      notation: this.settings.notation,
      maxFret: 15,
    });
    const preferred = positions.find((v) => v.maxFret <= 12) || positions[0];

    this.drill.identifyState = {
      voicing: preferred,
      showNotes: this.drill.identifyState.showNotes,
      guessRootPc: null,
      guessQualityId: null,
      guessInvIdx: familyId === 'shell' ? 0 : null,
      checked: false,
      isCorrect: false,
      feedback: '',
    };

    if (shouldRefresh) this._refreshAll();
    if (preferred) this.synth.strumChord(preferred.notes);
  }

  _checkIdentifyShapeAnswer() {
    const st = this.drill.identifyState;
    if (!st.voicing || st.checked) return;

    const fam = getFamily(st.voicing.familyId);
    const needsInv = st.voicing.familyId !== 'shell';
    if (
      st.guessRootPc === null ||
      st.guessQualityId === null ||
      (needsInv && st.guessInvIdx === null)
    ) {
      st.feedback = 'Select Root, Quality, and Inversion before checking.';
      this._renderDrillBottom();
      return;
    }

    st.checked = true;
    const rootOk = st.guessRootPc === st.voicing.rootPc;
    const qualOk = st.guessQualityId === st.voicing.qualityId;
    const invOk = !needsInv || st.guessInvIdx === st.voicing.inversionIdx;
    st.isCorrect = rootOk && qualOk && invOk;

    this.drillSession.sessionAttempts++;
    if (st.isCorrect) {
      this.drillSession.sessionCorrect++;
      st.feedback = `Correct! ${st.voicing.chordSymbol} — ${st.voicing.inversionLabel} (${fam.shortName}).`;
      this.synth.playFeedback('correct');
    } else {
      st.feedback = `That shape is ${st.voicing.chordSymbol} — ${st.voicing.inversionLabel} (${fam.shortName}).`;
      this.synth.playFeedback('wrong');
    }
    this.synth.strumChord(st.voicing.notes);
    this._refreshAll();
  }

  _rebuildChangesSequence(preserveIndex = false) {
    const cs = this.drill.changesState;
    const fam = getFamily(cs.familyId);
    const ss = getStringSet(cs.familyId, cs.stringSetId);
    cs.stringSetId = ss.id;

    let rawChords = [];
    if (cs.progressionId === 'random') {
      for (let i = 0; i < 8; i++) {
        rawChords.push({
          rootPc: Math.floor(Math.random() * 12),
          qualityId: fam.qualities[Math.floor(Math.random() * fam.qualities.length)],
          roman: `#${i + 1}`,
        });
      }
    } else {
      const prog = PROGRESSIONS[cs.progressionId];
      rawChords = prog.getChords(cs.keyPc, cs.cycleQuality);
    }

    const sequence = [];
    let prevVoicing = null;

    for (const c of rawChords) {
      const mappedQ = mapQualityForFamily(c.qualityId, cs.familyId);
      let voicing = null;
      let movements = [];

      if (cs.autoVoiceLead) {
        const res = findNearestVoicing(prevVoicing, {
          familyId: cs.familyId,
          qualityId: mappedQ,
          rootPc: c.rootPc,
          stringSetId: ss.id,
          notation: this.settings.notation,
          maxFret: 15,
        });
        voicing = res.voicing;
        movements = res.movements;
      } else {
        const invIdx = Math.floor(Math.random() * fam.inversions.length);
        const candidates = solveVoicingPositions({
          familyId: cs.familyId,
          qualityId: mappedQ,
          rootPc: c.rootPc,
          stringSetId: ss.id,
          inversionIdx: invIdx,
          notation: this.settings.notation,
          maxFret: 15,
        });
        voicing = candidates.find((v) => v.maxFret <= 12) || candidates[0] || null;
      }

      if (voicing) {
        sequence.push({ chord: c, voicing, movements });
        prevVoicing = voicing;
      }
    }

    cs.sequence = sequence;
    if (!preserveIndex || cs.stepIndex >= sequence.length) {
      cs.stepIndex = 0;
    }
    cs.revealed = !cs.hideUntilReveal;
    cs.secondsLeft = cs.intervalSec;
  }

  _toggleChangesRunning() {
    const cs = this.drill.changesState;
    if (cs.intervalSec === 0) return;
    cs.running = !cs.running;
    if (cs.running) {
      this._startChangesLoop();
    } else {
      this._clearAllTimers();
    }
    this._renderDrillBottom();
  }

  _startChangesLoop() {
    this._clearAllTimers();
    const cs = this.drill.changesState;
    cs.running = true;

    const current = cs.sequence[cs.stepIndex];
    if (current && cs.revealed) {
      this.synth.strumChord(current.voicing.notes);
    } else if (cs.metronome) {
      this.synth.playClick(true);
    }

    this._setInterval(() => {
      if (!cs.running || (cs.hideUntilReveal && cs.revealed)) return;
      cs.secondsLeft--;
      if (cs.secondsLeft <= 0) {
        if (cs.hideUntilReveal && !cs.revealed) {
          this._revealCurrentChange();
          this._setTimeout(() => {
            if (cs.running && this.subMode === 'drill' && this.drill.kind === 'changes') {
              this._advanceChange(1);
            }
          }, 1500);
        } else {
          this._advanceChange(1);
        }
      } else {
        if (cs.metronome) this.synth.playClick(false);
        this._renderDrillBottom();
      }
    }, 1000);
  }

  _revealCurrentChange() {
    const cs = this.drill.changesState;
    cs.revealed = true;
    const item = cs.sequence[cs.stepIndex];
    if (item) this.synth.strumChord(item.voicing.notes);
    this._updateDrillFretboard();
    this._renderDrillBottom();
  }

  _advanceChange(delta = 1) {
    const cs = this.drill.changesState;
    if (cs.sequence.length === 0) return;

    if (cs.progressionId === 'random' && cs.stepIndex + delta >= cs.sequence.length) {
      this._rebuildChangesSequence(false);
    } else {
      cs.stepIndex = (cs.stepIndex + delta + cs.sequence.length) % cs.sequence.length;
    }

    cs.revealed = !cs.hideUntilReveal;
    cs.secondsLeft = cs.intervalSec;

    const item = cs.sequence[cs.stepIndex];
    if (item && cs.revealed) {
      this.synth.strumChord(item.voicing.notes);
    } else if (cs.metronome) {
      this.synth.playClick(true);
    }

    this._updateDrillFretboard();
    this._renderDrillBottom();
  }

  _updateDrillFretboard() {
    const kind = this.drill.kind;
    let markers = [];
    let activeStrings = [1, 2, 3, 4, 5, 6];
    let mutedStrings = [];

    if (kind === 'build') {
      const st = this.drill.buildState;
      if (st.prompt) {
        activeStrings = st.prompt.targetStrings;
        mutedStrings = [6, 5, 4, 3, 2, 1].filter((s) => !activeStrings.includes(s));

        if (!st.checked && !st.revealed) {
          for (const [sNum, fret] of st.placements.entries()) {
            markers.push({
              stringNum: sNum,
              fret,
              role: 'user',
              label: formatNoteName(getPitchClassAt(sNum, fret), this.settings.notation),
            });
          }
        } else if (st.matchedVoicing) {
          const ref = st.matchedVoicing;
          if (st.isCorrect) {
            markers = ref.notes.map((n) => ({
              stringNum: n.stringNum,
              fret: n.fret,
              role: 'correct',
              label: n.noteName,
              subLabel: n.degree,
            }));
          } else {
            for (const n of ref.notes) {
              const userFret = st.placements.get(n.stringNum);
              if (!st.revealed && userFret !== undefined && userFret !== n.fret) {
                markers.push({
                  stringNum: n.stringNum,
                  fret: userFret,
                  role: 'wrong',
                  label: formatNoteName(getPitchClassAt(n.stringNum, userFret), this.settings.notation),
                });
              }
              markers.push({
                stringNum: n.stringNum,
                fret: n.fret,
                role: n.role,
                label: n.noteName,
                subLabel: n.degree,
              });
            }
          }
        }
      }
    } else if (kind === 'identify') {
      const st = this.drill.identifyState;
      if (st.voicing) {
        const ss = getStringSet(st.voicing.familyId, st.voicing.stringSetId);
        activeStrings = ss.strings;
        mutedStrings = st.voicing.mutedStrings;
        markers = st.voicing.notes.map((n) => {
          if (st.checked) {
            return {
              stringNum: n.stringNum,
              fret: n.fret,
              role: n.role,
              label: n.noteName,
              subLabel: n.degree,
            };
          }
          return {
            stringNum: n.stringNum,
            fret: n.fret,
            role: 'neutral',
            label: st.showNotes ? n.noteName : '●',
          };
        });
      }
    } else if (kind === 'changes') {
      const cs = this.drill.changesState;
      const item = cs.sequence[cs.stepIndex];
      const ss = getStringSet(cs.familyId, cs.stringSetId);
      activeStrings = ss.strings;
      if (item && item.voicing) {
        mutedStrings = item.voicing.mutedStrings;
        if (cs.revealed) {
          markers = item.voicing.notes.map((n) => ({
            stringNum: n.stringNum,
            fret: n.fret,
            role: n.role,
            label: n.noteName,
            subLabel: n.degree,
          }));
        }
      }
    }

    this.fretboard.update({
      notation: this.settings.notation,
      activeStrings,
      activeFretRange: [0, 15],
      mutedStrings,
      markers,
      secondaryMarkers: [],
      outlineMarkers: [],
      windowRange: null,
      ghostMode: 'none',
      showHeatmap: false,
    });

    this._renderChordLegend(this.rootEl.querySelector('#cl-legend'));
  }

  _renderDrillBottom() {
    const headEl = this.rootEl.querySelector('#cl-stage-head');
    const deckEl = this.rootEl.querySelector('#cl-stage-deck');
    if (!headEl || !deckEl) return;

    if (this.drill.kind === 'build') {
      this._renderBuildBottom(headEl, deckEl);
    } else if (this.drill.kind === 'identify') {
      this._renderIdentifyShapeBottom(headEl, deckEl);
    } else {
      this._renderChangesBottom(headEl, deckEl);
    }
  }

  _renderBuildBottom(headEl, deckEl) {
    const st = this.drill.buildState;
    if (!st.prompt) return;
    const p = st.prompt;
    const rootName = formatNoteName(p.rootPc, this.settings.notation);
    const qual = CHORD_QUALITIES[p.qualityId];
    const fam = getFamily(p.familyId);
    const symbol = `${rootName}${qual.symbol}`;

    headEl.innerHTML = `
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Build: <strong class="editorial-inline">${symbol}</strong> — ${p.inversionLabel}</h2>
          <p class="panel-desc">
            <span class="muted-pill">${fam.shortName}</span>
            <span class="muted-pill">Strings ${p.stringSetLabel}</span>
            <span class="${st.checked ? (st.isCorrect ? 'feedback-ok' : 'feedback-err') : ''}">
              ${st.feedback || `Click 1 fret on each highlighted string (${st.placements.size}/${p.targetStrings.length} placed).`}
            </span>
          </p>
        </div>
        <div class="panel-actions">
          <button type="button" class="btn-secondary" id="bld-preview-btn" ${st.placements.size === 0 ? 'disabled' : ''}>Preview (Space)</button>
          ${
            !st.checked && !st.revealed
              ? `<button type="button" class="btn-secondary" id="bld-clear-btn">Clear</button>
                 <button type="button" class="btn-secondary" id="bld-reveal-btn">Reveal (R)</button>
                 <button type="button" class="btn-primary" id="bld-check-btn">Check (Enter)</button>`
              : `<button type="button" class="btn-primary" id="bld-next-btn">Next →</button>`
          }
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="deck-quiet-note">
        <span>Click a fret on each highlighted string to place your fingers; any valid octave position is accepted.</span>
      </div>
    `;

    headEl.querySelector('#bld-preview-btn').onclick = () => this._previewBuildPlacement();
    const clearBtn = headEl.querySelector('#bld-clear-btn');
    if (clearBtn) {
      clearBtn.onclick = () => {
        st.placements.clear();
        st.feedback = '';
        this._updateDrillFretboard();
        this._renderDrillBottom();
      };
    }
    const revealBtn = headEl.querySelector('#bld-reveal-btn');
    if (revealBtn) revealBtn.onclick = () => this._revealBuildAnswer();
    const checkBtn = headEl.querySelector('#bld-check-btn');
    if (checkBtn) checkBtn.onclick = () => this._checkBuildAnswer();
    const nextBtn = headEl.querySelector('#bld-next-btn');
    if (nextBtn) nextBtn.onclick = () => this._nextBuildPrompt();
  }

  _renderIdentifyShapeBottom(headEl, deckEl) {
    const st = this.drill.identifyState;
    if (!st.voicing) return;
    const fam = getFamily(st.voicing.familyId);
    const notation = this.settings.notation;
    const needsInv = st.voicing.familyId !== 'shell';

    const rootPills = JAZZ_KEYS.map(
      (k) =>
        `<button type="button" class="pill-btn key-pill ${st.guessRootPc === k.pc ? 'is-active' : ''}" data-root="${k.pc}" ${st.checked ? 'disabled' : ''}>${formatNoteName(k.pc, notation)}</button>`
    ).join('');

    const qualPills = fam.qualities
      .map((qId) => {
        const q = CHORD_QUALITIES[qId];
        return `<button type="button" class="pill-btn ${st.guessQualityId === qId ? 'is-active' : ''}" data-q="${qId}" ${st.checked ? 'disabled' : ''}>${q.name}</button>`;
      })
      .join('');

    const invPills = needsInv
      ? fam.inversions
          .map(
            (inv) =>
              `<button type="button" class="pill-btn ${st.guessInvIdx === inv.idx ? 'is-active' : ''}" data-inv="${inv.idx}" ${st.checked ? 'disabled' : ''}>${inv.label}</button>`
          )
          .join('')
      : '';

    headEl.innerHTML = `
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Identify This ${fam.shortName} Voicing</h2>
          <p class="panel-desc">
            <span class="${st.checked ? (st.isCorrect ? 'feedback-ok' : 'feedback-err') : ''}">
              ${st.feedback || 'Name the Root, Quality, and Inversion shown on the neck.'}
            </span>
          </p>
        </div>
        <div class="panel-actions">
          <label class="toggle-chip">
            <input type="checkbox" id="ids-show-notes" ${st.showNotes ? 'checked' : ''} />
            <span>Show Notes</span>
          </label>
          <button type="button" class="btn-secondary" id="ids-hear-btn">Strum (Space)</button>
          ${
            !st.checked
              ? `<button type="button" class="btn-primary" id="ids-check-btn">Check (Enter)</button>`
              : `<button type="button" class="btn-primary" id="ids-next-btn">Next →</button>`
          }
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="identify-shape-grid">
        <div class="control-block">
          <span class="filter-label">1. Root</span>
          <div class="pill-group" id="ids-root-group">${rootPills}</div>
        </div>
        <div class="control-block">
          <span class="filter-label">2. Quality</span>
          <div class="pill-group" id="ids-qual-group">${qualPills}</div>
        </div>
        ${
          needsInv
            ? `<div class="control-block">
                <span class="filter-label">3. Inversion</span>
                <div class="pill-group" id="ids-inv-group">${invPills}</div>
              </div>`
            : ''
        }
      </div>
    `;

    headEl.querySelector('#ids-show-notes').onchange = (e) => {
      st.showNotes = e.target.checked;
      this._updateDrillFretboard();
    };
    headEl.querySelector('#ids-hear-btn').onclick = () => this.synth.strumChord(st.voicing.notes);

    deckEl.querySelectorAll('#ids-root-group button').forEach((b) => {
      b.onclick = () => {
        st.guessRootPc = Number(b.dataset.root);
        this._renderDrillBottom();
      };
    });
    deckEl.querySelectorAll('#ids-qual-group button').forEach((b) => {
      b.onclick = () => {
        st.guessQualityId = b.dataset.q;
        this._renderDrillBottom();
      };
    });
    deckEl.querySelectorAll('#ids-inv-group button').forEach((b) => {
      b.onclick = () => {
        st.guessInvIdx = Number(b.dataset.inv);
        this._renderDrillBottom();
      };
    });

    const chk = headEl.querySelector('#ids-check-btn');
    if (chk) chk.onclick = () => this._checkIdentifyShapeAnswer();
    const nxt = headEl.querySelector('#ids-next-btn');
    if (nxt) nxt.onclick = () => this._nextIdentifyShapePrompt();
  }

  _renderChangesBottom(headEl, deckEl) {
    const cs = this.drill.changesState;
    const item = cs.sequence[cs.stepIndex];
    const nextItem = cs.sequence[(cs.stepIndex + 1) % Math.max(1, cs.sequence.length)];
    const timerOptions = [
      { v: 3, label: '3s' },
      { v: 5, label: '5s' },
      { v: 7, label: '7s' },
      { v: 10, label: '10s' },
      { v: 12, label: '12s' },
      { v: 0, label: 'Manual' },
    ];

    if (!item || !item.voicing) {
      headEl.innerHTML = `<p class="empty-msg">No playable voicings for this progression/string-set.</p>`;
      deckEl.innerHTML = '';
      return;
    }

    const progStrip = cs.sequence
      .map((entry, idx) => {
        const active = idx === cs.stepIndex;
        return `<button type="button" class="prog-chip ${active ? 'is-active' : ''}" data-idx="${idx}">
          <span class="prog-roman">${entry.chord.roman || ''}</span>
          <span class="prog-sym">${entry.voicing.chordSymbol}</span>
        </button>`;
      })
      .join('');

    const motionBadges =
      item.movements && item.movements.length > 0
        ? item.movements
            .slice()
            .sort((a, b) => a.stringNum - b.stringNum)
            .map(
              (m) =>
                `<span class="motion-chip ${m.delta === 0 ? 'is-common' : ''}">Str ${m.stringNum}: ${m.label}</span>`
            )
            .join('')
        : '';

    const prevStripScroll = headEl.querySelector('.prog-strip')?.scrollLeft || 0;
    headEl.innerHTML = `
      <div class="prog-strip" aria-label="Chord progression">${progStrip}</div>

      <div class="flashcard-strip ${cs.revealed ? 'is-revealed' : ''}">
        <div class="flashcard-strip-left">
          <div class="flashcard-note">${item.voicing.chordSymbol}</div>
          <div>
            <div class="flashcard-label">
              ${item.chord.roman ? `${item.chord.roman} · ` : ''}${getFamily(cs.familyId).shortName} (${getStringSet(cs.familyId, cs.stringSetId).shortLabel})
            </div>
            <div class="flashcard-string">${item.voicing.inversionLabel} · Frets ${item.voicing.minFret}–${item.voicing.maxFret}</div>
            ${motionBadges ? `<div class="motion-row">${motionBadges}</div>` : ''}
          </div>
        </div>
        <div class="flashcard-strip-right">
          <div class="flashcard-timer">
            ${
              cs.intervalSec === 0
                ? 'Manual — Space to advance'
                : cs.running
                  ? `Next in ${cs.secondsLeft}s · Up next: ${nextItem?.voicing.chordSymbol || ''}`
                  : `Paused · Up next: ${nextItem?.voicing.chordSymbol || ''}`
            }
          </div>
          <div class="panel-actions">
            ${
              cs.intervalSec > 0
                ? `<button type="button" class="btn-primary" id="chg-play-btn">${cs.running ? 'Pause (Space)' : 'Play Changes (Space)'}</button>`
                : ''
            }
            <button type="button" class="btn-secondary" id="chg-prev-btn">← Prev</button>
            <button type="button" class="btn-secondary" id="chg-strum-btn">Strum</button>
            ${cs.hideUntilReveal && !cs.revealed ? `<button type="button" class="btn-secondary" id="chg-reveal-btn">Reveal (R)</button>` : ''}
            <button type="button" class="btn-secondary" id="chg-next-btn">Next →</button>
          </div>
        </div>
      </div>
    `;

    deckEl.innerHTML = `
      <div class="handsfree-deck-row">
        <div class="filter-group">
          <span class="filter-label">Seconds Per Chord</span>
          <div class="pill-group" id="chg-timers">
            ${timerOptions
              .map(
                (t) =>
                  `<button type="button" class="pill-btn ${cs.intervalSec === t.v ? 'is-active' : ''}" data-sec="${t.v}">${t.label}</button>`
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    headEl.querySelectorAll('.prog-chip').forEach((btn) => {
      btn.onclick = () => {
        cs.stepIndex = Number(btn.dataset.idx);
        cs.revealed = !cs.hideUntilReveal;
        cs.secondsLeft = cs.intervalSec;
        const sel = cs.sequence[cs.stepIndex];
        if (sel && cs.revealed) this.synth.strumChord(sel.voicing.notes);
        this._updateDrillFretboard();
        this._renderDrillBottom();
      };
    });

    deckEl.querySelectorAll('#chg-timers button').forEach((btn) => {
      btn.onclick = () => {
        cs.intervalSec = Number(btn.dataset.sec);
        cs.running = false;
        cs.secondsLeft = cs.intervalSec;
        this._clearAllTimers();
        this._renderDrillBottom();
      };
    });

    const playBtn = headEl.querySelector('#chg-play-btn');
    if (playBtn) playBtn.onclick = () => this._toggleChangesRunning();
    headEl.querySelector('#chg-prev-btn').onclick = () => this._advanceChange(-1);
    headEl.querySelector('#chg-strum-btn').onclick = () => this.synth.strumChord(item.voicing.notes);
    const revBtn = headEl.querySelector('#chg-reveal-btn');
    if (revBtn) revBtn.onclick = () => this._revealCurrentChange();
    headEl.querySelector('#chg-next-btn').onclick = () => this._advanceChange(1);
    this._centerProgStrip(headEl, prevStripScroll);
  }

  _centerProgStrip(headEl, prevScroll = 0) {
    const strip = headEl?.querySelector('.prog-strip');
    const activeChip = strip?.querySelector('.prog-chip.is-active');
    if (!strip || !activeChip) return;
    strip.scrollLeft = prevScroll;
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

  // =====================================================================
  // SUB-MODE C: POSITION LOCK (4-fret brass box connector)
  // =====================================================================

  _rebuildPositionSequence(preserveIndex = false) {
    const ps = this.positionState;
    const win = WINDOW_PRESETS.find((w) => w.id === ps.windowId) || WINDOW_PRESETS[2];
    const prog = PROGRESSIONS[ps.progressionId] || PROGRESSIONS['ii-V-I-maj'];
    const rawChords = prog.getChords(ps.keyPc, 'dom7');

    ps.sequence = solveProgressionInWindow({
      chords: rawChords,
      familyId: ps.familyId,
      minFret: win.min,
      maxFret: win.max,
      notation: this.settings.notation,
    });

    if (!preserveIndex || ps.stepIndex >= ps.sequence.length) {
      ps.stepIndex = 0;
    }
    ps.revealed = !ps.hideUntilReveal;
  }

  _stepPositionLock(delta = 1) {
    const ps = this.positionState;
    if (ps.sequence.length === 0) return;
    ps.stepIndex = (ps.stepIndex + delta + ps.sequence.length) % ps.sequence.length;
    ps.revealed = !ps.hideUntilReveal;
    const item = ps.sequence[ps.stepIndex];
    if (item && ps.revealed) {
      this.synth.strumChord(item.voicing.notes);
    }
    this._renderPositionView();
  }

  _renderPositionView() {
    const drillNav = this.rootEl.querySelector('#cl-drill-nav');
    drillNav.classList.add('hidden');
    drillNav.innerHTML = '';

    const ps = this.positionState;
    const win = WINDOW_PRESETS.find((w) => w.id === ps.windowId) || WINDOW_PRESETS[2];
    const item = ps.sequence[ps.stepIndex];
    const headEl = this.rootEl.querySelector('#cl-stage-head');
    const deckEl = this.rootEl.querySelector('#cl-stage-deck');

    const progStrip = ps.sequence
      .map((entry, idx) => {
        const active = idx === ps.stepIndex;
        return `<button type="button" class="prog-chip ${active ? 'is-active' : ''}" data-idx="${idx}">
          <span class="prog-roman">${entry.chord.roman || ''}</span>
          <span class="prog-sym">${entry.voicing.chordSymbol}</span>
        </button>`;
      })
      .join('');

    const prevStripScroll = headEl.querySelector('.prog-strip')?.scrollLeft || 0;
    headEl.innerHTML = `
      <div class="prog-strip" aria-label="Position lock progression">${progStrip}</div>
      ${
        item
          ? `<div class="explore-hero-rail">
              <div class="voicing-title-row">
                <h2 class="chord-symbol-lg">${item.voicing.chordSymbol}</h2>
                <span class="inv-badge">${item.voicing.inversionLabel}</span>
                <span class="muted-pill">${getFamily(ps.familyId).shortName} · Str ${item.voicing.stringSetId}</span>
                ${
                  item.voicing.isStrictWindow === false
                    ? `<span class="hero-meta">±1 fret neighbor reach</span>`
                    : `<span class="hero-meta">Locked strictly in ${win.label}</span>`
                }
              </div>
              <div class="panel-actions">
                <button type="button" class="btn-secondary btn-sm" id="pos-prev-btn">← Prev</button>
                <button type="button" class="btn-primary btn-sm" id="pos-strum-btn">Strum (Space)</button>
                ${
                  ps.hideUntilReveal && !ps.revealed
                    ? `<button type="button" class="btn-secondary btn-sm" id="pos-reveal-btn">Reveal (R)</button>`
                    : ''
                }
                <button type="button" class="btn-secondary btn-sm" id="pos-next-btn">Next →</button>
              </div>
            </div>`
          : `<p class="empty-msg">No voicings fit in ${win.label} for this progression.</p>`
      }
    `;

    const showKey = ps.progressionId === 'ii-V-I-maj' || ps.progressionId === 'ii-V-i-min';
    deckEl.innerHTML = `
      <div class="dropdown-console-row">
        <label class="field-select">
          <span class="filter-label">Position Window</span>
          <select id="pos-win-sel" class="select-field">
            ${WINDOW_PRESETS.map(
              (w) => `<option value="${w.id}" ${ps.windowId === w.id ? 'selected' : ''}>${w.label}</option>`
            ).join('')}
          </select>
        </label>

        <label class="field-select">
          <span class="filter-label">Progression</span>
          <select id="pos-prog-sel" class="select-field">
            ${['ii-V-I-maj', 'ii-V-i-min', 'autumn-leaves', 'rhythm-changes', 'jazz-blues-f']
              .map(
                (id) =>
                  `<option value="${id}" ${ps.progressionId === id ? 'selected' : ''}>${PROGRESSIONS[id].name}</option>`
              )
              .join('')}
          </select>
        </label>

        ${
          showKey
            ? `<label class="field-select">
                <span class="filter-label">Key</span>
                <select id="pos-key-sel" class="select-field">
                  ${JAZZ_KEYS.map(
                    (k) =>
                      `<option value="${k.pc}" ${ps.keyPc === k.pc ? 'selected' : ''}>${formatNoteName(k.pc, this.settings.notation)}</option>`
                  ).join('')}
                </select>
              </label>`
            : ''
        }

        <label class="field-select">
          <span class="filter-label">Voicing</span>
          <select id="pos-fam-sel" class="select-field">
            ${['triads', 'drop2', 'shell', 'caged']
              .map(
                (id) =>
                  `<option value="${id}" ${ps.familyId === id ? 'selected' : ''}>${VOICING_FAMILIES[id].name}</option>`
              )
              .join('')}
          </select>
        </label>

        <label class="toggle-chip">
          <input type="checkbox" id="pos-hide-quiz" ${ps.hideUntilReveal ? 'checked' : ''} />
          <span>Self-Quiz (Hide)</span>
        </label>
      </div>
    `;

    // Update fretboard with brass window bracket
    const markers =
      item && ps.revealed
        ? item.voicing.notes.map((n) => ({
            stringNum: n.stringNum,
            fret: n.fret,
            role: n.role,
            label: n.noteName,
            subLabel: n.degree,
          }))
        : [];

    this.fretboard.update({
      notation: this.settings.notation,
      activeStrings: item && ps.familyId !== 'caged' ? getStringSet(ps.familyId, item.voicing.stringSetId).strings : [1, 2, 3, 4, 5, 6],
      activeFretRange: [0, 15],
      mutedStrings: item && ps.revealed ? item.voicing.mutedStrings : [],
      markers,
      secondaryMarkers: [],
      outlineMarkers: [],
      windowRange: [win.min, win.max],
      ghostMode: 'none',
      showHeatmap: false,
    });

    this._renderChordLegend(
      this.rootEl.querySelector('#cl-legend'),
      `Brass box locks your fretting hand to ${win.label}`
    );

    headEl.querySelectorAll('.prog-chip').forEach((btn) => {
      btn.onclick = () => {
        ps.stepIndex = Number(btn.dataset.idx);
        ps.revealed = !ps.hideUntilReveal;
        const sel = ps.sequence[ps.stepIndex];
        if (sel && ps.revealed) this.synth.strumChord(sel.voicing.notes);
        this._renderPositionView();
      };
    });

    const prevBtn = headEl.querySelector('#pos-prev-btn');
    if (prevBtn) prevBtn.onclick = () => this._stepPositionLock(-1);
    const strumBtn = headEl.querySelector('#pos-strum-btn');
    if (strumBtn && item) strumBtn.onclick = () => this.synth.strumChord(item.voicing.notes);
    const revBtn = headEl.querySelector('#pos-reveal-btn');
    if (revBtn) {
      revBtn.onclick = () => {
        ps.revealed = true;
        if (item) this.synth.strumChord(item.voicing.notes);
        this._renderPositionView();
      };
    }
    const nextBtn = headEl.querySelector('#pos-next-btn');
    if (nextBtn) nextBtn.onclick = () => this._stepPositionLock(1);

    deckEl.querySelector('#pos-win-sel').onchange = (e) => {
      ps.windowId = e.target.value;
      this._rebuildPositionSequence(true);
      this._renderPositionView();
      this._renderTopTools();
    };
    deckEl.querySelector('#pos-prog-sel').onchange = (e) => {
      ps.progressionId = e.target.value;
      this._rebuildPositionSequence(false);
      this._renderPositionView();
    };
    const keySel = deckEl.querySelector('#pos-key-sel');
    if (keySel) {
      keySel.onchange = (e) => {
        ps.keyPc = Number(e.target.value);
        this._rebuildPositionSequence(false);
        this._renderPositionView();
      };
    }
    deckEl.querySelector('#pos-fam-sel').onchange = (e) => {
      ps.familyId = e.target.value;
      this._rebuildPositionSequence(true);
      this._renderPositionView();
    };
    deckEl.querySelector('#pos-hide-quiz').onchange = (e) => {
      ps.hideUntilReveal = e.target.checked;
      ps.revealed = !ps.hideUntilReveal;
      this._renderPositionView();
    };
    this._centerProgStrip(headEl, prevStripScroll);
  }
}
