/**
 * Mode 0: Daily Learning Path & Duolingo-style Interactive Quiz Runner.
 * Combines a 5-unit structured guitar mastery curriculum, deterministic Today's Daily Mix,
 * streak/XP goal tracking, spaced mistake retry queue, and live mic verification.
 */

import {
  FLAT_NAMES,
  SHARP_NAMES,
  formatNoteName,
  formatNoteWithOctave,
  getAllPositionsForPitchClass,
  getEnharmonicHint,
  getKeySpec,
  getStringInfo,
  normalizePc,
  spellChordTone,
} from '../theory/music.js';
import {
  CHORD_QUALITIES,
  getFamily,
  getStringSet,
} from '../theory/chords.js';
import {
  CURRICULUM_UNITS,
  buildDailyChallenge,
  checkBuiltChordAnswer,
  generateLessonQuiz,
  getAllLessons,
  getLessonById,
  getNextRecommendedLesson,
} from '../theory/curriculum.js';
import {
  getDailyStatus,
  getLocalDateKey,
  loadMastery,
  recordAttempt,
  recordDailySession,
  resetDailyProgress,
  setDailyGoalXp,
} from '../state/storage.js';
import { FretboardView } from '../components/fretboard.js';

const ACCIDENTAL_ROW = [
  { pc: 1, slot: 1 },
  { pc: 3, slot: 2 },
  { pc: null, slot: 3 },
  { pc: 6, slot: 4 },
  { pc: 8, slot: 5 },
  { pc: 10, slot: 6 },
];
const NATURAL_ROW = [0, 2, 4, 5, 7, 9, 11];
const GOAL_STEPS = [30, 50, 80];

function formatReadableDate(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return `${days[dt.getUTCDay()]}, ${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export class DailyPath {
  constructor(rootEl, { synth, settings, micActive = false }) {
    this.rootEl = rootEl;
    this.synth = synth;
    this.settings = settings;
    this.micActive = micActive;

    this.view = 'path'; // 'path' | 'quiz' | 'summary'
    this.quiz = null;
    this.summary = null;
    this.fretboard = null;
    this.resetArmed = false;
    this._resetTimer = null;
    this._audioTimers = [];

    this._render();
  }

  destroy() {
    this._clearAudioTimers();
    if (this._resetTimer) {
      clearTimeout(this._resetTimer);
      this._resetTimer = null;
    }
    this.fretboard = null;
  }

  _clearAudioTimers() {
    while (this._audioTimers.length > 0) {
      clearTimeout(this._audioTimers.pop());
    }
  }

  setNotation(notation) {
    this.settings = { ...this.settings, notation };
    if (this.view === 'quiz' && this.quiz) {
      this._renderQuizStage();
    } else if (this.view === 'path') {
      this._renderPathView();
    } else if (this.view === 'summary') {
      this._renderSummaryView();
    }
  }

  setMicActive(active) {
    this.micActive = Boolean(active);
    if (this.view === 'quiz' && this.quiz) {
      this._renderQuizHeadAndDeck();
    }
  }

  onMicNote(reading) {
    if (this.view !== 'quiz' || !this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();
    if (!q) return;

    if (q.type === 'identify-note') {
      this._submitIdentifyNote(reading.pc, { fromMic: true });
      return;
    }

    if (q.type === 'find-note') {
      if (reading.pc !== q.pc) return;
      const exactMidi = q.validPositions.find((p) => p.midi === reading.midi);
      const chosen = exactMidi || q.validPositions[0];
      if (chosen) {
        this._submitFindNoteClick(chosen, { fromMic: true });
      }
      return;
    }

    if (q.type === 'find-interval') {
      if (reading.pc !== q.targetPc) return;
      const exactMidi = q.targets.find((t) => t.midi === reading.midi);
      const chosen = exactMidi || q.targets[0];
      if (chosen) {
        this._submitFindIntervalClick(chosen, { fromMic: true });
      }
      return;
    }

    if (q.type === 'target-tone') {
      const targetPc =
        q.subtype === 'guide-tone' ? q.movingToNote.pc : q.targetSpec.pc;
      if (reading.pc !== targetPc) return;
      const chosen =
        q.subtype === 'guide-tone'
          ? q.movingToNote
          : q.validPositions.find((p) => p.midi === reading.midi) || q.validPositions[0];
      if (chosen) {
        this._submitTargetToneClick(chosen, { fromMic: true });
      }
    }
  }

  handleKeyDown(e) {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return false;
    if (this.view !== 'quiz' || !this.quiz) return false;

    const q = this._currentQuestion();
    if (!q) return false;
    const key = e.key.toLowerCase();

    if (this.quiz.answered) {
      if (key === 'enter' || key === ' ') {
        e.preventDefault();
        this._advanceQuiz();
        return true;
      }
      return false;
    }

    if (key === 'escape') {
      e.preventDefault();
      this._exitQuiz();
      return true;
    }

    if (key === 'r') {
      e.preventDefault();
      this._playQuestionAudio();
      return true;
    }

    if (q.type === 'identify-note') {
      if (key === '#' || key === '=') {
        this.quiz.pendingAccidental = 1;
        this._renderQuizHeadAndDeck();
        return true;
      }
      if (key === '-' || key === '_') {
        this.quiz.pendingAccidental = -1;
        this._renderQuizHeadAndDeck();
        return true;
      }
      if (key === 'escape' && this.quiz.pendingAccidental !== 0) {
        this.quiz.pendingAccidental = 0;
        this._renderQuizHeadAndDeck();
        return true;
      }
      const letterToPc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
      if (Object.prototype.hasOwnProperty.call(letterToPc, key)) {
        const mod = e.shiftKey ? 1 : this.quiz.pendingAccidental;
        const pc = normalizePc(letterToPc[key] + mod);
        this.quiz.pendingAccidental = 0;
        this._submitIdentifyNote(pc);
        return true;
      }
    }

    if (q.type === 'identify-chord' || q.type === 'identify-inversion') {
      const idx = ['1', '2', '3', '4'].indexOf(key);
      if (idx !== -1 && q.options[idx]) {
        e.preventDefault();
        this._submitChoice(idx);
        return true;
      }
    }

    if (q.type === 'build-chord' && (key === 'enter' || key === ' ')) {
      e.preventDefault();
      if (this.quiz.placedPins.size === q.requiredStrings.length) {
        this._submitBuildChord();
      }
      return true;
    }

    return false;
  }

  /* ---------------- Top-Level Render Router ---------------- */

  _render() {
    if (this.view === 'quiz') {
      this._renderQuizShell();
    } else if (this.view === 'summary') {
      this._renderSummaryView();
    } else {
      this._renderPathView();
    }
  }

  /* ---------------- VIEW A: PATH OVERVIEW ---------------- */

  _renderPathView() {
    this._clearAudioTimers();
    this.fretboard = null;

    const status = getDailyStatus();
    const {
      progress,
      todayKey,
      effectiveStreak,
      bestStreakDays,
      todayXp,
      dailyGoalXp,
      dailyGoalMet,
      dailyQuizDoneToday,
      weekDays,
    } = status;

    const recommended = getNextRecommendedLesson(progress.completedLessons);
    const allLessons = getAllLessons();
    const completedCount = allLessons.filter(
      (l) => progress.completedLessons[l.id]?.completions > 0
    ).length;
    const goalPct = Math.min(100, Math.round((todayXp / Math.max(1, dailyGoalXp)) * 100));

    const streakText =
      effectiveStreak === 1 ? '1 day streak' : `${effectiveStreak} day streak`;

    const unitsHtml = CURRICULUM_UNITS.map((unit) => {
      const unitDone = unit.lessons.filter(
        (l) => progress.completedLessons[l.id]?.completions > 0
      ).length;

      const lessonsHtml = unit.lessons
        .map((lesson, idx) => {
          const rec = progress.completedLessons[lesson.id];
          const isDone = Boolean(rec && rec.completions > 0);
          const isNext = recommended && recommended.id === lesson.id && !isDone;
          const stars = isDone ? '★'.repeat(rec.stars || 1) + '☆'.repeat(3 - (rec.stars || 1)) : '';
          const stateCls = isDone ? 'is-done' : isNext ? 'is-next' : '';

          return `
            <div
              class="daily-lesson-card ${stateCls}"
              data-lesson-id="${lesson.id}"
              role="button"
              tabindex="0"
              aria-label="Lesson ${idx + 1}: ${lesson.title}"
            >
              <div class="lesson-node-badge" aria-hidden="true">
                ${isDone ? '✓' : idx + 1}
              </div>
              <div class="lesson-card-body">
                <div class="lesson-card-top">
                  <span class="lesson-card-title">${lesson.title}</span>
                  ${
                    isDone
                      ? `<span class="lesson-meta-tag is-done">${stars} · ${rec.bestAccuracy}%</span>`
                      : `<span class="lesson-meta-tag">+${lesson.baseXp} XP</span>`
                  }
                </div>
                <p class="lesson-card-desc">${lesson.subtitle}</p>
              </div>
              <div class="lesson-card-cta">
                ${
                  isNext
                    ? `<button type="button" class="btn-primary btn-sm" data-start-lesson="${lesson.id}">Start</button>`
                    : `<span class="lesson-quiet-action">${isDone ? 'Review →' : 'Practice →'}</span>`
                }
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <section class="daily-unit" aria-label="Unit ${unit.number}: ${unit.title}">
          <div class="daily-unit-head">
            <div>
              <span class="unit-eyebrow">Unit ${unit.number}</span>
              <h3 class="unit-title">${unit.title}</h3>
              <p class="unit-sub">${unit.subtitle}</p>
            </div>
            <span class="unit-progress-pill">${unitDone} / ${unit.lessons.length} done</span>
          </div>
          <div class="daily-lesson-list">
            ${lessonsHtml}
          </div>
        </section>
      `;
    }).join('');

    this.rootEl.innerHTML = `
      <div class="daily-layout">
        <section class="stage-sheet daily-hero-card" aria-label="Daily practice summary">
          <div class="daily-hero-grid">
            <div class="daily-hero-main">
              <div class="hero-eyebrow">
                <span>TODAY’S PRACTICE · ${formatReadableDate(todayKey)}</span>
              </div>
              <h2 class="daily-hero-title">Daily Mix · 8 Questions</h2>
              <p class="daily-hero-desc">
                One focused daily workout blending middle-string notes, G→B intervals, inversions, and jazz guide tones.
              </p>
              <div class="daily-hero-actions">
                ${
                  dailyQuizDoneToday
                    ? `<span class="daily-done-pill">✓ Completed Today</span>
                       <button type="button" class="btn-secondary" id="daily-start-mix-btn">Replay Mix</button>`
                    : `<button type="button" class="btn-primary" id="daily-start-mix-btn">Start Daily Quiz · +30 XP</button>`
                }
              </div>
            </div>

            <div class="daily-hero-stats">
              <div class="daily-streak-row">
                <div class="streak-badge ${effectiveStreak > 0 ? 'is-lit' : ''}">
                  <svg class="streak-flame" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <path
                      d="M12.6 2.5c.3 2.8-1 4.8-2.6 6.5-1.1 1.1-1.9 2.2-1.9 3.6 0 1.4.8 2.4 2 2.8-.6-1.2-.3-2.5.7-3.4.5-.5.8-1 .9-1.7 1.7 1.3 3.2 3.3 3.2 5.7 0 3.1-2.4 5.5-5.5 5.5A5.5 5.5 0 0 1 4 16c0-2.9 1.6-5.2 3.7-7.1C9.5 7.3 11.4 5.3 12.6 2.5Z"
                      fill="currentColor"
                    />
                  </svg>
                  <div>
                    <div class="streak-num">${streakText}</div>
                    <div class="streak-sub">Best: ${bestStreakDays} · Total ${progress.xp} XP</div>
                  </div>
                </div>
                <button type="button" class="pill-btn btn-xs" id="daily-goal-cycle" title="Tap to change daily XP target">
                  Goal: ${dailyGoalXp} XP
                </button>
              </div>

              <div class="daily-goal-box">
                <div class="daily-goal-labels">
                  <span>Today’s XP</span>
                  <strong class="${dailyGoalMet ? 'is-met' : ''}">${todayXp} / ${dailyGoalXp} XP</strong>
                </div>
                <div class="daily-xp-track" role="progressbar" aria-valuenow="${todayXp}" aria-valuemin="0" aria-valuemax="${dailyGoalXp}">
                  <div class="daily-xp-fill ${dailyGoalMet ? 'is-met' : ''}" style="width: ${goalPct}%"></div>
                </div>
              </div>

              <div class="daily-week-strip" aria-label="7-day practice cadence">
                ${weekDays
                  .map(
                    (wd) => `
                  <div class="week-day-col">
                    <span class="week-day-pill ${wd.practiced ? 'is-practiced' : ''} ${wd.isToday ? 'is-today' : ''}" title="${wd.dateKey}: ${wd.xp} XP">
                      ${wd.practiced ? '✓' : ''}
                    </span>
                    <span class="week-day-label">${wd.shortDay}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </section>

        <div class="daily-path-units">
          ${unitsHtml}
        </div>

        <footer class="daily-footer-bar">
          <span class="quiet-tag">${completedCount} / ${allLessons.length} curriculum lessons completed · ${progress.xp} total XP</span>
          <button type="button" class="btn-ghost btn-xs ${this.resetArmed ? 'is-active-danger' : ''}" id="daily-reset-btn">
            ${this.resetArmed ? 'Confirm Reset?' : 'Reset Progress'}
          </button>
        </footer>
      </div>
    `;

    this.rootEl.querySelector('#daily-start-mix-btn').addEventListener('click', () => {
      this._startDailyQuiz();
    });

    this.rootEl.querySelector('#daily-goal-cycle').addEventListener('click', () => {
      const idx = GOAL_STEPS.indexOf(dailyGoalXp);
      const next = GOAL_STEPS[(idx + 1) % GOAL_STEPS.length];
      setDailyGoalXp(next);
      this._renderPathView();
    });

    this.rootEl.querySelectorAll('.daily-lesson-card').forEach((card) => {
      const lessonId = card.dataset.lessonId;
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-start-lesson]')) return;
        this._startLesson(lessonId);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this._startLesson(lessonId);
        }
      });
    });

    this.rootEl.querySelectorAll('[data-start-lesson]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._startLesson(btn.dataset.startLesson);
      });
    });

    const resetBtn = this.rootEl.querySelector('#daily-reset-btn');
    resetBtn.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        this._renderPathView();
        if (this._resetTimer) clearTimeout(this._resetTimer);
        this._resetTimer = setTimeout(() => {
          this.resetArmed = false;
          if (this.view === 'path') this._renderPathView();
        }, 4000);
        return;
      }
      if (this._resetTimer) clearTimeout(this._resetTimer);
      this.resetArmed = false;
      resetDailyProgress();
      this._renderPathView();
    });
  }

  /* ---------------- START QUIZ / DAILY MIX ---------------- */

  _startLesson(lessonId) {
    const masteryData = loadMastery();
    const generated = generateLessonQuiz(lessonId, {
      notation: this.settings.notation,
      masteryData,
    });
    this._beginQuizSession(generated);
  }

  _startDailyQuiz() {
    const { progress, todayKey } = getDailyStatus();
    const masteryData = loadMastery();
    const generated = buildDailyChallenge({
      dateKey: todayKey,
      completedLessons: progress.completedLessons,
      notation: this.settings.notation,
      masteryData,
    });
    this._beginQuizSession(generated);
  }

  _beginQuizSession(generated) {
    this.view = 'quiz';
    this.summary = null;
    this.quiz = {
      meta: generated,
      queue: generated.questions.map((q) => ({ ...q, isRetry: false })),
      idx: 0,
      totalOriginal: generated.questions.length,
      masteredCount: 0,
      attempts: 0,
      correctAttempts: 0,
      mistakesCount: 0,
      hearts: 5,
      answered: null,
      placedPins: new Map(),
      pendingAccidental: 0,
      questionStartMs: Date.now(),
    };
    this._renderQuizShell();
  }

  _exitQuiz() {
    this._clearAudioTimers();
    this.quiz = null;
    this.view = 'path';
    this._renderPathView();
  }

  _currentQuestion() {
    if (!this.quiz || this.quiz.idx >= this.quiz.queue.length) return null;
    return this.quiz.queue[this.quiz.idx];
  }

  /* ---------------- VIEW B: QUIZ SHELL & STAGE ---------------- */

  _renderQuizShell() {
    this.rootEl.innerHTML = `
      <div class="daily-layout daily-quiz-layout">
        <div class="quiz-topbar" id="quiz-topbar"></div>
        <section class="stage-sheet quiz-stage-sheet">
          <div class="stage-head quiz-stage-head" id="quiz-stage-head"></div>
          <div class="fretboard-stage quiz-fretboard-stage">
            <div class="fretboard-mount" id="daily-svg-mount"></div>
            <div class="fretboard-legend" id="daily-fb-legend"></div>
          </div>
          <div class="stage-deck quiz-stage-deck" id="quiz-stage-deck"></div>
        </section>
      </div>
    `;

    this.fretboard = new FretboardView(this.rootEl.querySelector('#daily-svg-mount'), {
      onFretClick: (cell) => this._onQuizFretClick(cell),
    });

    this._renderQuizStage();
    this._playQuestionAudio({ isAutoIntro: true });
  }

  _renderQuizStage() {
    this._renderQuizTopbar();
    this._renderQuizFretboard();
    this._renderQuizHeadAndDeck();
  }

  _renderQuizTopbar() {
    const topEl = this.rootEl.querySelector('#quiz-topbar');
    if (!topEl || !this.quiz) return;
    const qz = this.quiz;
    const pct = Math.min(100, Math.round((qz.masteredCount / Math.max(1, qz.totalOriginal)) * 100));
    const displayStep = Math.min(qz.totalOriginal, qz.masteredCount + (qz.answered?.isCorrect ? 0 : 1));

    topEl.innerHTML = `
      <button type="button" class="btn-ghost btn-sm quiz-exit-btn" id="quiz-exit-btn" aria-label="Exit quiz">✕</button>
      <div class="quiz-progress-track" role="progressbar" aria-valuenow="${qz.masteredCount}" aria-valuemin="0" aria-valuemax="${qz.totalOriginal}">
        <div class="quiz-progress-fill" style="width: ${pct}%"></div>
      </div>
      <div class="quiz-topbar-meta">
        <span class="quiz-step-count">${displayStep}/${qz.totalOriginal}</span>
        ${
          qz.hearts > 0
            ? `<span class="quiz-hearts" title="Remaining focus hearts">♥ ${qz.hearts}</span>`
            : `<span class="quiz-shield-badge" title="Keep practicing at zero hearts">Practice Shield</span>`
        }
      </div>
    `;

    topEl.querySelector('#quiz-exit-btn').addEventListener('click', () => this._exitQuiz());
  }

  _renderQuizFretboard() {
    if (!this.fretboard || !this.quiz) return;
    const q = this._currentQuestion();
    if (!q) return;
    const ans = this.quiz.answered;
    const notation = this.settings.notation;
    const legendEl = this.rootEl.querySelector('#daily-fb-legend');

    let markers = [];
    let secondaryMarkers = [];
    let outlineMarkers = [];
    let activeStrings = null;
    let activeFretRange = null;
    let mutedStrings = [];
    let windowRange = null;

    if (q.type === 'identify-note') {
      activeStrings = q.activeStrings;
      activeFretRange = q.fretRange;
      markers = [
        {
          stringNum: q.stringNum,
          fret: q.fret,
          role: ans ? (ans.isCorrect ? 'correct' : 'root') : 'root',
          label: ans ? formatNoteName(q.pc, notation) : '?',
          pulse: !ans,
        },
      ];
      if (ans) {
        const anchors = getAllPositionsForPitchClass(q.pc, {
          strings: [6, 5],
          minFret: 0,
          maxFret: 12,
        }).filter((a) => !(a.stringNum === q.stringNum && a.fret === q.fret));
        secondaryMarkers = anchors.map((a) => ({
          stringNum: a.stringNum,
          fret: a.fret,
          role: 'anchor',
          label: formatNoteName(a.pc, notation),
        }));
      }
      if (legendEl) {
        legendEl.innerHTML = `
          <span class="legend-item"><span class="dot dot-root"></span>Target Note</span>
          ${ans ? `<span class="legend-item"><span class="dot dot-anchor"></span>E / A Octave Anchors</span>` : ''}
        `;
      }
    } else if (q.type === 'find-note') {
      activeStrings = [q.stringNum];
      activeFretRange = q.fretRange;
      if (ans) {
        markers = q.validPositions.map((p) => ({
          stringNum: p.stringNum,
          fret: p.fret,
          role: 'correct',
          label: formatNoteName(p.pc, notation),
        }));
        if (!ans.isCorrect && ans.wrongCell) {
          markers.push({
            stringNum: ans.wrongCell.stringNum,
            fret: ans.wrongCell.fret,
            role: 'wrong',
            label: formatNoteName(ans.wrongCell.pc, notation),
          });
        }
      }
      if (legendEl) {
        legendEl.innerHTML = `<span class="legend-item"><span class="dot dot-correct"></span>Target String: ${getStringInfo(q.stringNum).fullName} (Frets ${q.fretRange[0]}–${q.fretRange[1]})</span>`;
      }
    } else if (q.type === 'find-interval') {
      activeStrings = q.activeStrings;
      markers = [
        {
          stringNum: q.rootString,
          fret: q.rootFret,
          role: 'root',
          label: formatNoteName(q.rootPc, notation),
          subLabel: 'R',
        },
      ];
      if (ans) {
        q.targets.forEach((t) => {
          markers.push({
            stringNum: t.stringNum,
            fret: t.fret,
            role: 'correct',
            label: formatNoteName(t.pc, notation),
            subLabel: t.degree,
          });
        });
        if (!ans.isCorrect && ans.wrongCell) {
          markers.push({
            stringNum: ans.wrongCell.stringNum,
            fret: ans.wrongCell.fret,
            role: 'wrong',
            label: formatNoteName(ans.wrongCell.pc, notation),
          });
        }
      }
      if (legendEl) {
        legendEl.innerHTML = `
          <span class="legend-item"><span class="dot dot-root"></span>Root Note (${formatNoteName(q.rootPc, notation)})</span>
          <span class="legend-item"><span class="dot dot-correct"></span>Target Interval (${q.spec.shortLabel})</span>
          ${q.requireWarp ? `<span class="legend-note">G → B string tunes 4 semitones instead of 5 (+1 fret shift)</span>` : ''}
        `;
      }
    } else if (q.type === 'identify-chord' || q.type === 'identify-inversion') {
      const v = q.voicing;
      const rootKey = getKeySpec(q.rootPc, notation);
      const qual = CHORD_QUALITIES[q.qualityId];
      activeStrings = getStringSet(q.familyId, q.stringSetId).strings;
      mutedStrings = v.mutedStrings;
      windowRange = [Math.max(0, v.minFret - 1), Math.min(15, v.maxFret + 1)];

      markers = v.notes.map((n) => {
        const semi = normalizePc(n.pc - rootKey.pc);
        const idx = qual.intervals.indexOf(semi);
        const noteName =
          idx !== -1
            ? spellChordTone(rootKey, qual.intervals[idx], qual.steps[idx], notation)
            : formatNoteName(n.pc, notation);
        if (!ans) {
          return {
            stringNum: n.stringNum,
            fret: n.fret,
            role: n.role === 'root' ? 'root' : 'neutral',
            label: n.role === 'root' ? 'R' : '•',
          };
        }
        return {
          stringNum: n.stringNum,
          fret: n.fret,
          role: n.role,
          label: noteName,
          subLabel: n.degree,
        };
      });

      if (legendEl) {
        legendEl.innerHTML = ans
          ? `
            <span class="legend-item"><span class="dot dot-root"></span>Root</span>
            <span class="legend-item"><span class="dot dot-third"></span>3rd</span>
            <span class="legend-item"><span class="dot dot-fifth"></span>5th</span>
            <span class="legend-item"><span class="dot dot-seventh"></span>7th</span>
          `
          : `
            <span class="legend-item"><span class="dot dot-root"></span>Root Position Clue</span>
            <span class="legend-item"><span class="dot" style="background:#f5f0e6;border:1px solid #c8beb0"></span>Chord Tone</span>
            <span class="legend-note">Bass note is on String ${v.bassNote.stringNum}</span>
          `;
      }
    } else if (q.type === 'build-chord') {
      const v = q.voicing;
      activeStrings = q.requiredStrings;
      mutedStrings = q.mutedStrings;
      windowRange = q.windowRange;
      const rootKey = getKeySpec(q.rootPc, notation);
      const qual = CHORD_QUALITIES[q.qualityId];

      if (!ans) {
        markers = Array.from(this.quiz.placedPins.entries()).map(([sNum, fret]) => ({
          stringNum: Number(sNum),
          fret: Number(fret),
          role: 'user',
          label: '•',
        }));
      } else {
        const userMap = ans.userPlaced || new Map();
        const targetByStr = new Map(v.notes.map((n) => [n.stringNum, n]));
        v.notes.forEach((n) => {
          const semi = normalizePc(n.pc - rootKey.pc);
          const tIdx = qual.intervals.indexOf(semi);
          const noteName =
            tIdx !== -1
              ? spellChordTone(rootKey, qual.intervals[tIdx], qual.steps[tIdx], notation)
              : formatNoteName(n.pc, notation);
          const matchedUser =
            q.validVoicings.some((vv) => {
              const found = vv.notes.find((vn) => vn.stringNum === n.stringNum);
              return found && userMap.get(n.stringNum) === found.fret;
            });
          markers.push({
            stringNum: n.stringNum,
            fret: n.fret,
            role: ans.isCorrect || matchedUser ? 'correct' : n.role,
            label: noteName,
            subLabel: n.degree,
          });
        });

        userMap.forEach((uFret, uStr) => {
          const tgt = targetByStr.get(Number(uStr));
          if (tgt && tgt.fret !== uFret && !ans.isCorrect) {
            markers.push({
              stringNum: Number(uStr),
              fret: uFret,
              role: 'wrong',
              label: '×',
            });
          }
        });
      }

      if (legendEl) {
        legendEl.innerHTML = `
          <span class="legend-item"><span class="dot" style="background:var(--deg-third)"></span>Your Pins</span>
          <span class="legend-item"><span class="dot dot-correct"></span>Verified Shape</span>
          <span class="legend-note">Amber bracket marks target fret window (${windowRange[0]}–${windowRange[1]})</span>
        `;
      }
    } else if (q.type === 'target-tone') {
      if (q.subtype === 'guide-tone') {
        activeStrings = q.activeStrings;
        windowRange = q.windowRange;
        markers = [
          {
            stringNum: q.commonNote.stringNum,
            fret: q.commonNote.fret,
            role: 'fifth',
            label: formatNoteName(q.commonNote.pc, notation),
            subLabel: `${q.commonNote.degree} (hold)`,
          },
          {
            stringNum: q.movingFromNote.stringNum,
            fret: q.movingFromNote.fret,
            role: ans ? 'secondary' : 'root',
            label: formatNoteName(q.movingFromNote.pc, notation),
            subLabel: q.movingFromNote.degree,
          },
        ];

        if (ans) {
          markers.push({
            stringNum: q.movingToNote.stringNum,
            fret: q.movingToNote.fret,
            role: 'correct',
            label: formatNoteName(q.movingToNote.pc, notation),
            subLabel: q.movingToNote.degree,
            highlightRing: true,
          });
          if (!ans.isCorrect && ans.wrongCell) {
            markers.push({
              stringNum: ans.wrongCell.stringNum,
              fret: ans.wrongCell.fret,
              role: 'wrong',
              label: formatNoteName(ans.wrongCell.pc, notation),
            });
          }
        }
        if (legendEl) {
          legendEl.innerHTML = `
            <span class="legend-item"><span class="dot dot-fifth"></span>Common Tone (stays put)</span>
            <span class="legend-item"><span class="dot dot-root"></span>Previous ${q.fromChordSymbol} Tone</span>
            <span class="legend-item"><span class="dot dot-correct"></span>Target ${q.toChordSymbol} Guide Tone</span>
          `;
        }
      } else {
        windowRange = q.windowRange;
        outlineMarkers = q.pentatonicPositions.map((p) => ({
          stringNum: p.stringNum,
          fret: p.fret,
          label: formatNoteName(p.pc, notation),
          isRoot: p.isRoot,
          dashed: false,
        }));
        if (ans) {
          markers = q.validPositions.map((p) => ({
            stringNum: p.stringNum,
            fret: p.fret,
            role: 'correct',
            label: formatNoteName(p.pc, notation),
            subLabel: q.targetSpec.degree,
            highlightRing: true,
          }));
          if (!ans.isCorrect && ans.wrongCell) {
            markers.push({
              stringNum: ans.wrongCell.stringNum,
              fret: ans.wrongCell.fret,
              role: 'wrong',
              label: formatNoteName(ans.wrongCell.pc, notation),
            });
          }
        }
        if (legendEl) {
          legendEl.innerHTML = `
            <span class="legend-item"><span class="dot" style="background:rgba(243,239,230,0.4);border:1px solid #d8d0c0"></span>Pentatonic Box ${q.boxIdx}</span>
            <span class="legend-item"><span class="dot dot-correct"></span>Outside Target (${q.targetSpec.degree})</span>
          `;
        }
      }
    }

    this.fretboard.update({
      notation,
      activeStrings,
      activeFretRange,
      mutedStrings,
      markers,
      secondaryMarkers,
      outlineMarkers,
      windowRange,
      ghostMode: 'none',
      showHeatmap: false,
    });
  }

  _getQuestionPromptCopy(q) {
    const notation = this.settings.notation;

    if (q.type === 'identify-note') {
      const sInfo = getStringInfo(q.stringNum);
      return {
        title: `What note sits at Fret ${q.fret} on ${sInfo.fullName}?`,
        hint:
          this.quiz.pendingAccidental !== 0
            ? `Modifier active (${this.quiz.pendingAccidental === 1 ? '#' : 'b'}) — press A–G`
            : `Select the note on the keybed below${this.micActive ? ' or play it on your guitar' : ''}.`,
        hasAudio: true,
      };
    }

    if (q.type === 'find-note') {
      const sInfo = getStringInfo(q.stringNum);
      const noteName = formatNoteName(q.pc, notation);
      return {
        title: `Find ${noteName} on ${sInfo.fullName}`,
        hint: `Tap any matching fret between ${q.fretRange[0]} and ${q.fretRange[1]}${this.micActive ? ' — or play it live' : ''}.`,
        hasAudio: false,
      };
    }

    if (q.type === 'find-interval') {
      const rootName = formatNoteName(q.rootPc, notation);
      const targetStrLabel = Array.from(new Set(q.targets.map((t) => `String ${getStringInfo(t.stringNum).label}`))).join(' or ');
      return {
        title: `Play the ${q.spec.label} above ${rootName}`,
        hint: `Root on String ${getStringInfo(q.rootString).label}, Fret ${q.rootFret}. Tap the target on ${targetStrLabel}.`,
        hasAudio: true,
      };
    }

    if (q.type === 'identify-chord') {
      const fam = getFamily(q.familyId);
      return {
        title: `Name this ${fam.shortName} voicing`,
        hint: `Red dot shows the Root (R). Compare chord tones across Strings ${q.voicing.stringSetId}.`,
        hasAudio: true,
      };
    }

    if (q.type === 'identify-inversion') {
      const sym = `${getKeySpec(q.rootPc, notation).name}${CHORD_QUALITIES[q.qualityId].symbol}`;
      return {
        title: `Which inversion of ${sym} is this?`,
        hint: `Check which tone sits lowest in pitch on String ${q.voicing.bassNote.stringNum} (the bass).`,
        hasAudio: true,
      };
    }

    if (q.type === 'build-chord') {
      const rootKey = getKeySpec(q.rootPc, notation);
      const qual = CHORD_QUALITIES[q.qualityId];
      const sym = `${rootKey.name}${qual.symbol}`;
      const invLabel = getFamily(q.familyId).inversions[q.inversionIdx]?.label || '';
      const invTag = q.familyId === 'shell' ? 'Shell' : invLabel;
      return {
        title: `Build ${sym} (${invTag}) on Strings ${q.stringSetId}`,
        hint: `Place 1 pin on each active string inside frets ${q.windowRange[0]}–${q.windowRange[1]}.`,
        hasAudio: false,
      };
    }

    if (q.type === 'target-tone') {
      if (q.subtype === 'guide-tone') {
        const sLabel = getStringInfo(q.movingToNote.stringNum).label;
        return {
          title: `Resolve ${q.fromChordSymbol} → ${q.toChordSymbol}`,
          hint: `${formatNoteName(q.commonNote.pc, notation)} holds steady — tap where ${formatNoteName(q.movingFromNote.pc, notation)} moves on String ${sLabel}.`,
          hasAudio: true,
        };
      }
      const scaleLabel = `${getKeySpec(q.keyPc, notation).name} Min Pent`;
      const chordSym = `${getKeySpec(q.chordRootPc, notation).name}${CHORD_QUALITIES[q.chordQualityId].symbol}`;
      const rootKey = getKeySpec(q.chordRootPc, notation);
      const targetName = spellChordTone(rootKey, q.targetSpec.semi, q.targetSpec.step, notation);
      return {
        title: `Hit the ${targetName} (${q.targetSpec.degree}) of ${chordSym}`,
        hint: `Playing inside ${scaleLabel} (Box ${q.boxIdx}) — tap the outside ${q.targetSpec.degree} inside frets ${q.windowRange[0]}–${q.windowRange[1]}.`,
        hasAudio: true,
      };
    }

    return { title: '', hint: '', hasAudio: false };
  }

  _renderQuizHeadAndDeck() {
    const headEl = this.rootEl.querySelector('#quiz-stage-head');
    const deckEl = this.rootEl.querySelector('#quiz-stage-deck');
    if (!headEl || !deckEl || !this.quiz) return;

    const q = this._currentQuestion();
    if (!q) return;
    const ans = this.quiz.answered;
    const notation = this.settings.notation;
    const copy = this._getQuestionPromptCopy(q);

    headEl.innerHTML = `
      <div class="panel-header">
        <div class="quiz-prompt-block">
          <div class="quiz-eyebrow-row">
            <span class="quiz-unit-tag">${this.quiz.meta.unitTitle}</span>
            <span class="quiz-type-badge">${q.badge}</span>
            ${q.isRetry ? `<span class="quiz-retry-badge">Review Mistake</span>` : ''}
          </div>
          <h2 class="panel-title quiz-question-title">${copy.title}</h2>
          <p class="panel-desc">${copy.hint}</p>
        </div>
        <div class="panel-actions">
          ${copy.hasAudio ? `<button type="button" class="btn-secondary btn-sm" id="quiz-hear-btn" title="Shortcut: R">Hear (R)</button>` : ''}
        </div>
      </div>
    `;

    if (copy.hasAudio) {
      headEl.querySelector('#quiz-hear-btn').addEventListener('click', () => {
        this._playQuestionAudio();
      });
    }

    let inputHtml = '';
    if (q.type === 'identify-note') {
      const names = notation === 'sharps' ? SHARP_NAMES : FLAT_NAMES;
      const accCells = ACCIDENTAL_ROW.map((item) => {
        if (item.pc === null) return `<span class="note-pad-spacer" aria-hidden="true"></span>`;
        const isTarget = ans !== null && item.pc === q.pc;
        const isWrongChoice = ans && ans.selectedPc === item.pc && !ans.isCorrect;
        const cls = isTarget ? 'is-correct' : isWrongChoice ? 'is-wrong' : '';
        return `<button type="button" class="note-btn note-btn-acc ${cls}" data-pc="${item.pc}" ${ans ? 'disabled' : ''}>${names[item.pc]}</button>`;
      }).join('');

      const natCells = NATURAL_ROW.map((pc) => {
        const isTarget = ans !== null && pc === q.pc;
        const isWrongChoice = ans && ans.selectedPc === pc && !ans.isCorrect;
        const cls = isTarget ? 'is-correct' : isWrongChoice ? 'is-wrong' : '';
        return `<button type="button" class="note-btn note-btn-nat ${cls}" data-pc="${pc}" ${ans ? 'disabled' : ''}>${names[pc]}</button>`;
      }).join('');

      inputHtml = `
        <div class="keybed-wrap">
          <div class="note-pad" aria-label="12-note answer pad">
            <div class="note-pad-row note-pad-acc">${accCells}</div>
            <div class="note-pad-row note-pad-nat">${natCells}</div>
          </div>
          ${!ans ? `<p class="kb-hint">Shortcuts: <code>A</code>–<code>G</code> (with <code>#</code> / <code>-</code>) · <code>R</code> hear</p>` : ''}
        </div>
      `;
    } else if (q.type === 'identify-chord' || q.type === 'identify-inversion') {
      const cardsHtml = q.options
        .map((opt, idx) => {
          let label = '';
          let sub = '';
          if (q.type === 'identify-chord') {
            label = `${getKeySpec(opt.rootPc, notation).name}${CHORD_QUALITIES[opt.qualityId].symbol}`;
            sub = CHORD_QUALITIES[opt.qualityId].name;
          } else {
            label = opt.label;
            const toneIdx = getFamily(q.familyId).inversions[opt.inversionIdx]?.order?.[0] ?? 0;
            sub = `${CHORD_QUALITIES[q.qualityId].degrees[toneIdx] || 'R'} in bass`;
          }

          let cls = '';
          if (ans) {
            if (opt.isCorrect) cls = 'is-correct';
            else if (ans.selectedOptionIdx === idx && !ans.isCorrect) cls = 'is-wrong';
          }

          return `
            <button type="button" class="quiz-choice-btn ${cls}" data-choice-idx="${idx}" ${ans ? 'disabled' : ''}>
              <span class="choice-num">${idx + 1}</span>
              <span class="choice-text">
                <strong class="choice-main">${label}</strong>
                <span class="choice-sub">${sub}</span>
              </span>
            </button>
          `;
        })
        .join('');

      inputHtml = `<div class="quiz-choice-grid">${cardsHtml}</div>`;
    } else if (q.type === 'build-chord') {
      const placedCount = this.quiz.placedPins.size;
      const reqCount = q.requiredStrings.length;
      inputHtml = ans
        ? ''
        : `
          <div class="quiz-build-bar">
            <span class="quiz-build-status">Placed <strong>${placedCount} / ${reqCount}</strong> active strings on the fretboard</span>
            <div class="panel-actions">
              <button type="button" class="btn-ghost btn-sm" id="quiz-clear-pins" ${placedCount === 0 ? 'disabled' : ''}>Clear</button>
              <button type="button" class="btn-primary" id="quiz-check-build" ${placedCount < reqCount ? 'disabled' : ''}>Check Shape</button>
            </div>
          </div>
        `;
    } else {
      inputHtml = ans
        ? ''
        : `
          <div class="quiz-neck-prompt-row">
            <span class="quiz-build-status">
              Tap the target fret directly on the rosewood neck${this.micActive ? ' or play it cleanly on your guitar' : ''}.
            </span>
            <button type="button" class="btn-ghost btn-sm" id="quiz-reveal-btn">Reveal Answer</button>
          </div>
        `;
    }

    let bannerHtml = '';
    if (ans) {
      bannerHtml = `
        <div class="quiz-feedback-banner ${ans.isCorrect ? 'is-correct' : 'is-wrong'}" role="status" aria-live="polite">
          <div class="feedback-banner-text">
            <strong class="feedback-headline">${ans.headline}</strong>
            <span class="feedback-detail">${ans.explanation}</span>
          </div>
          <button type="button" class="${ans.isCorrect ? 'btn-primary' : 'btn-secondary'} quiz-continue-btn" id="quiz-continue-btn">
            Continue →
          </button>
        </div>
      `;
    }

    deckEl.innerHTML = `${inputHtml}${bannerHtml}`;

    if (q.type === 'identify-note') {
      deckEl.querySelectorAll('.note-btn').forEach((btn) => {
        btn.addEventListener('click', () => this._submitIdentifyNote(Number(btn.dataset.pc)));
      });
    } else if (q.type === 'identify-chord' || q.type === 'identify-inversion') {
      deckEl.querySelectorAll('[data-choice-idx]').forEach((btn) => {
        btn.addEventListener('click', () => this._submitChoice(Number(btn.dataset.choiceIdx)));
      });
    } else if (q.type === 'build-chord' && !ans) {
      const clearBtn = deckEl.querySelector('#quiz-clear-pins');
      const checkBtn = deckEl.querySelector('#quiz-check-build');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          this.quiz.placedPins.clear();
          this._renderQuizFretboard();
          this._renderQuizHeadAndDeck();
        });
      }
      if (checkBtn) {
        checkBtn.addEventListener('click', () => this._submitBuildChord());
      }
    } else if (!ans) {
      const revealBtn = deckEl.querySelector('#quiz-reveal-btn');
      if (revealBtn) {
        revealBtn.addEventListener('click', () => this._revealFretQuestion());
      }
    }

    const contBtn = deckEl.querySelector('#quiz-continue-btn');
    if (contBtn) {
      contBtn.addEventListener('click', () => this._advanceQuiz());
    }
  }

  /* ---------------- AUDIO PLAYBACK ---------------- */

  _playQuestionAudio({ isAutoIntro = false } = {}) {
    if (!this.quiz || !this.synth) return;
    if (isAutoIntro && this.micActive) return;
    const q = this._currentQuestion();
    if (!q) return;

    if (q.type === 'identify-note') {
      this.synth.playNote(q.midi);
    } else if (q.type === 'find-interval') {
      this.synth.playNote(q.rootMidi);
    } else if (q.type === 'identify-chord' || q.type === 'identify-inversion') {
      this.synth.strumChord(q.voicing.notes, { strumMs: 38 });
    } else if (q.type === 'target-tone' && q.subtype === 'guide-tone') {
      this.synth.strumChord(q.fromNotes, { strumMs: 28 });
    } else if (q.type === 'target-tone' && q.subtype === 'pentatonic') {
      const rootNote = q.pentatonicPositions.find((p) => p.isRoot);
      if (rootNote) this.synth.playNote(rootNote.midi, { duration: 1.5 });
    }
  }

  /* ---------------- ANSWER HANDLERS & SPACED RETRY ---------------- */

  _finalizeQuestionAnswer({ isCorrect, headline, explanation, extra = {}, fromMic = false }) {
    if (!this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();

    this.quiz.attempts++;
    if (isCorrect) {
      this.quiz.correctAttempts++;
      this.quiz.masteredCount++;
      if (!fromMic) this.synth.playFeedback('correct');
    } else {
      this.quiz.mistakesCount++;
      if (this.quiz.hearts > 0) this.quiz.hearts--;
      if (!fromMic) this.synth.playFeedback('wrong');
      // Spaced retry: append a clean retry copy at the end of the queue
      this.quiz.queue.push({ ...q, isRetry: true });
    }

    this.quiz.answered = {
      isCorrect,
      headline,
      explanation,
      ...extra,
    };

    this._renderQuizStage();
  }

  _submitIdentifyNote(pc, { fromMic = false } = {}) {
    if (!this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();
    if (!q || q.type !== 'identify-note') return;

    const notation = this.settings.notation;
    const isCorrect = pc === q.pc;
    const elapsedMs = Date.now() - this.quiz.questionStartMs;
    recordAttempt(q.stringNum, q.fret, isCorrect, elapsedMs);

    if (!fromMic) {
      this.synth.playNote(q.midi, { delay: 0.14 });
    }

    const noteWithOct = formatNoteWithOctave(q.midi, notation);
    const enh = getEnharmonicHint(q.pc);
    this._finalizeQuestionAnswer({
      isCorrect,
      fromMic,
      headline: isCorrect ? 'Spot on!' : `Not quite — that fret is ${formatNoteName(q.pc, notation)}`,
      explanation: `${noteWithOct} on ${getStringInfo(q.stringNum).fullName}, Fret ${q.fret} (${enh}).`,
      extra: { selectedPc: pc },
    });
  }

  _onQuizFretClick(cell) {
    if (!this.quiz || this.quiz.answered) {
      this.synth.playNote(cell.midi);
      return;
    }

    const q = this._currentQuestion();
    if (!q) return;

    if (q.type === 'find-note') {
      this._submitFindNoteClick(cell);
    } else if (q.type === 'find-interval') {
      this._submitFindIntervalClick(cell);
    } else if (q.type === 'build-chord') {
      this._handleBuildChordClick(cell);
    } else if (q.type === 'target-tone') {
      this._submitTargetToneClick(cell);
    } else {
      this.synth.playNote(cell.midi);
    }
  }

  _submitFindNoteClick(cell, { fromMic = false } = {}) {
    const q = this._currentQuestion();
    const notation = this.settings.notation;
    if (!fromMic) this.synth.playNote(cell.midi);

    if (cell.stringNum !== q.stringNum || cell.fret < q.fretRange[0] || cell.fret > q.fretRange[1]) {
      return;
    }

    const hit = q.validPositions.find((p) => p.stringNum === cell.stringNum && p.fret === cell.fret);
    const elapsedMs = Date.now() - this.quiz.questionStartMs;
    recordAttempt(q.validPositions[0].stringNum, q.validPositions[0].fret, Boolean(hit), elapsedMs);

    const targetName = formatNoteName(q.pc, notation);
    const fretList = q.validPositions.map((p) => `Fret ${p.fret}`).join(' / ');
    this._finalizeQuestionAnswer({
      isCorrect: Boolean(hit),
      fromMic,
      headline: hit ? 'Clean find!' : `That’s ${formatNoteName(cell.pc, notation)} — ${targetName} is ${fretList}`,
      explanation: `${targetName} sits at ${fretList} on ${getStringInfo(q.stringNum).fullName}.`,
      extra: { wrongCell: hit ? null : cell },
    });
  }

  _submitFindIntervalClick(cell, { fromMic = false } = {}) {
    const q = this._currentQuestion();
    const notation = this.settings.notation;
    if (!fromMic) this.synth.playNote(cell.midi);

    if (!q.activeStrings.includes(cell.stringNum)) return;

    const hit = q.targets.find((t) => t.stringNum === cell.stringNum && t.fret === cell.fret);
    if (!fromMic && hit) {
      this.synth.playNote(q.rootMidi);
      this.synth.playNote(hit.midi, { delay: 0.16 });
    }

    const targetName = formatNoteName(q.targetPc, notation);
    const rootName = formatNoteName(q.rootPc, notation);
    const firstTarget = q.targets[0];
    const warpNote = q.requireWarp
      ? ` Crosses G→B warp (+1 fret relative to lower strings).`
      : '';

    this._finalizeQuestionAnswer({
      isCorrect: Boolean(hit),
      fromMic,
      headline: hit ? 'Locked in!' : `Missed — ${q.spec.shortLabel} above ${rootName} is ${targetName}`,
      explanation: `${targetName} is on String ${firstTarget.stringNum}, Fret ${firstTarget.fret}.${warpNote}`,
      extra: { wrongCell: hit ? null : cell },
    });
  }

  _handleBuildChordClick(cell) {
    const q = this._currentQuestion();
    if (!q.requiredStrings.includes(cell.stringNum)) return;
    if (cell.fret < q.windowRange[0] || cell.fret > q.windowRange[1]) return;

    this.synth.playNote(cell.midi);
    const existing = this.quiz.placedPins.get(cell.stringNum);
    if (existing === cell.fret) {
      this.quiz.placedPins.delete(cell.stringNum);
    } else {
      this.quiz.placedPins.set(cell.stringNum, cell.fret);
    }

    this._renderQuizFretboard();
    this._renderQuizHeadAndDeck();
  }

  _submitBuildChord() {
    if (!this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();
    if (!q || q.type !== 'build-chord') return;

    const notation = this.settings.notation;
    const isCorrect = checkBuiltChordAnswer(q, this.quiz.placedPins);
    this._audioTimers.push(
      setTimeout(() => this.synth.strumChord(q.voicing.notes, { strumMs: 36 }), 130)
    );

    const rootKey = getKeySpec(q.rootPc, notation);
    const qual = CHORD_QUALITIES[q.qualityId];
    const sym = `${rootKey.name}${qual.symbol}`;
    const spellStr = q.voicing.notes
      .map((n) => {
        const semi = normalizePc(n.pc - rootKey.pc);
        const tIdx = qual.intervals.indexOf(semi);
        const nm =
          tIdx !== -1
            ? spellChordTone(rootKey, qual.intervals[tIdx], qual.steps[tIdx], notation)
            : formatNoteName(n.pc, notation);
        return `${nm} (${n.degree})`;
      })
      .join(' · ');

    this._finalizeQuestionAnswer({
      isCorrect,
      headline: isCorrect ? `Nailed ${sym}!` : `Close — check the ${sym} shape on the neck`,
      explanation: `Low → high tones: ${spellStr}.`,
      extra: { userPlaced: new Map(this.quiz.placedPins) },
    });
  }

  _submitChoice(choiceIdx) {
    if (!this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();
    if (!q || !q.options || !q.options[choiceIdx]) return;

    const chosen = q.options[choiceIdx];
    const isCorrect = Boolean(chosen.isCorrect);
    const notation = this.settings.notation;

    this._audioTimers.push(
      setTimeout(() => this.synth.strumChord(q.voicing.notes, { strumMs: 36 }), 130)
    );

    const rootKey = getKeySpec(q.rootPc, notation);
    const qual = CHORD_QUALITIES[q.qualityId];
    const sym = `${rootKey.name}${qual.symbol}`;
    const fam = getFamily(q.familyId);
    const invLabel = fam.inversions[q.inversionIdx]?.label || 'Voicing';
    const bassToneIdx = fam.inversions[q.inversionIdx]?.order?.[0] ?? 0;
    const bassDeg = qual.degrees[bassToneIdx] || 'R';

    const headline = isCorrect
      ? 'Great ear & eye!'
      : q.type === 'identify-chord'
        ? `That voicing is ${sym}`
        : `That shape is ${invLabel}`;

    const explanation =
      q.type === 'identify-chord'
        ? `${sym} (${qual.name}) — ${invLabel} on Strings ${q.stringSetId}.`
        : `${sym} in ${invLabel}: the ${bassDeg} (${formatNoteName(q.voicing.bassNote.pc, notation)}) is in the bass on String ${q.voicing.bassNote.stringNum}.`;

    this._finalizeQuestionAnswer({
      isCorrect,
      headline,
      explanation,
      extra: { selectedOptionIdx: choiceIdx },
    });
  }

  _submitTargetToneClick(cell, { fromMic = false } = {}) {
    const q = this._currentQuestion();
    const notation = this.settings.notation;
    if (!fromMic) this.synth.playNote(cell.midi);

    if (q.subtype === 'guide-tone') {
      if (cell.stringNum !== q.movingToNote.stringNum) return;
      const hit = cell.fret === q.movingToNote.fret;
      if (!fromMic) {
        this._audioTimers.push(
          setTimeout(() => this.synth.strumChord(q.toNotes, { strumMs: 26 }), 130)
        );
      }
      const fromNm = formatNoteName(q.movingFromNote.pc, notation);
      const toNm = formatNoteName(q.movingToNote.pc, notation);
      this._finalizeQuestionAnswer({
        isCorrect: hit,
        fromMic,
        headline: hit ? 'Smooth voice leading!' : `Target is ${toNm} (${q.movingToNote.degree}) at Fret ${q.movingToNote.fret}`,
        explanation: `${q.movingFromNote.degree} (${fromNm}) resolves ${q.delta > 0 ? `+${q.delta}` : q.delta} fret to ${q.movingToNote.degree} (${toNm}) over ${q.toChordSymbol}.`,
        extra: { wrongCell: hit ? null : cell },
      });
      return;
    }

    const hit = q.validPositions.find((p) => p.stringNum === cell.stringNum && p.fret === cell.fret);
    const rootKey = getKeySpec(q.chordRootPc, notation);
    const targetName = spellChordTone(rootKey, q.targetSpec.semi, q.targetSpec.step, notation);
    const chordSym = `${rootKey.name}${CHORD_QUALITIES[q.chordQualityId].symbol}`;
    const fretsMsg = q.validPositions.map((p) => `Str ${p.stringNum} Fr ${p.fret}`).join(' or ');

    this._finalizeQuestionAnswer({
      isCorrect: Boolean(hit),
      fromMic,
      headline: hit ? 'Money note!' : `Outside target ${targetName} (${q.targetSpec.degree}) sits at ${fretsMsg}`,
      explanation: `Landing on ${targetName} (${q.targetSpec.degree}) outlines ${chordSym} right outside your pentatonic box.`,
      extra: { wrongCell: hit ? null : cell },
    });
  }

  _revealFretQuestion() {
    if (!this.quiz || this.quiz.answered) return;
    const q = this._currentQuestion();
    const notation = this.settings.notation;

    if (q.type === 'find-note') {
      const noteName = formatNoteName(q.pc, notation);
      const frets = q.validPositions.map((p) => `Fret ${p.fret}`).join(' / ');
      this.synth.playNote(q.validPositions[0].midi);
      this._finalizeQuestionAnswer({
        isCorrect: false,
        headline: `${noteName} sits at ${frets}`,
        explanation: `On ${getStringInfo(q.stringNum).fullName}, tap ${frets}. We’ll revisit this one at the end.`,
      });
      return;
    }

    if (q.type === 'find-interval') {
      const t = q.targets[0];
      const name = formatNoteName(t.pc, notation);
      this.synth.playNote(q.rootMidi);
      this.synth.playNote(t.midi, { delay: 0.16 });
      this._finalizeQuestionAnswer({
        isCorrect: false,
        headline: `${q.spec.shortLabel} is ${name} at String ${t.stringNum}, Fret ${t.fret}`,
        explanation: `We’ll bring this shape back for one more pass before finishing.`,
      });
      return;
    }

    if (q.type === 'target-tone') {
      if (q.subtype === 'guide-tone') {
        const toNm = formatNoteName(q.movingToNote.pc, notation);
        this.synth.strumChord(q.toNotes, { strumMs: 26 });
        this._finalizeQuestionAnswer({
          isCorrect: false,
          headline: `Resolves to ${toNm} (Fret ${q.movingToNote.fret})`,
          explanation: `${q.movingFromNote.degree} resolves to ${toNm} (${q.movingToNote.degree}) over ${q.toChordSymbol}.`,
        });
      } else {
        const rootKey = getKeySpec(q.chordRootPc, notation);
        const targetName = spellChordTone(rootKey, q.targetSpec.semi, q.targetSpec.step, notation);
        const firstPos = q.validPositions[0];
        if (firstPos) this.synth.playNote(firstPos.midi);
        this._finalizeQuestionAnswer({
          isCorrect: false,
          headline: `${targetName} (${q.targetSpec.degree}) sits at String ${firstPos.stringNum}, Fret ${firstPos.fret}`,
          explanation: `Reach right outside your pentatonic box to hit that ${q.targetSpec.degree} on cue.`,
        });
      }
    }
  }

  _advanceQuiz() {
    if (!this.quiz) return;
    this.quiz.idx++;
    this.quiz.answered = null;
    this.quiz.placedPins.clear();
    this.quiz.pendingAccidental = 0;
    this.quiz.questionStartMs = Date.now();

    if (this.quiz.idx >= this.quiz.queue.length) {
      this._completeQuiz();
      return;
    }

    this._renderQuizStage();
    this._playQuestionAudio({ isAutoIntro: true });
  }

  _completeQuiz() {
    const qz = this.quiz;
    const accuracyPct =
      qz.attempts > 0 ? Math.round((qz.correctAttempts / qz.attempts) * 100) : 100;
    const flawless = qz.mistakesCount === 0;
    const bonusXp = flawless ? 5 : 0;
    const xpEarned = qz.meta.baseXp + bonusXp;
    const todayKey = qz.meta.dateKey || getLocalDateKey();

    const saved = recordDailySession({
      lessonId: qz.meta.isDailyQuiz ? null : qz.meta.id,
      isDailyQuiz: qz.meta.isDailyQuiz,
      xpEarned,
      accuracyPct,
      todayKey,
    });

    const stars = accuracyPct >= 95 ? 3 : accuracyPct >= 80 ? 2 : 1;
    const allLessons = getAllLessons();
    let nextLesson = null;
    if (!qz.meta.isDailyQuiz) {
      const curIdx = allLessons.findIndex((l) => l.id === qz.meta.id);
      if (curIdx >= 0 && curIdx + 1 < allLessons.length) {
        nextLesson = allLessons[curIdx + 1];
      }
    } else {
      nextLesson = getNextRecommendedLesson(saved.status.progress.completedLessons);
    }

    this.summary = {
      meta: qz.meta,
      accuracyPct,
      mistakesCount: qz.mistakesCount,
      flawless,
      stars,
      xpEarned,
      bonusXp,
      nextLesson,
      recordResult: saved,
    };
    this.quiz = null;
    this.fretboard = null;
    this.view = 'summary';
    this.synth.playFeedback('correct');
    this._renderSummaryView();
  }

  /* ---------------- VIEW C: LESSON COMPLETE SUMMARY ---------------- */

  _renderSummaryView() {
    if (!this.summary) {
      this._renderPathView();
      return;
    }

    const s = this.summary;
    const st = s.recordResult.status;
    const goalPct = Math.min(100, Math.round((st.todayXp / Math.max(1, st.dailyGoalXp)) * 100));
    const starsDisplay = '★'.repeat(s.stars) + '☆'.repeat(3 - s.stars);

    this.rootEl.innerHTML = `
      <div class="daily-layout">
        <section class="stage-sheet quiz-summary-card" aria-label="Session complete">
          <div class="summary-top">
            <span class="unit-eyebrow">${s.meta.isDailyQuiz ? 'DAILY WORKOUT COMPLETE' : 'LESSON COMPLETE'}</span>
            <div class="summary-stars" aria-label="${s.stars} of 3 stars">${starsDisplay}</div>
            <h2 class="summary-title">${s.meta.title}</h2>
            <p class="summary-sub">
              ${
                s.flawless
                  ? `Flawless run! Earned +${s.bonusXp} bonus XP on top of +${s.meta.baseXp} XP.`
                  : `${s.mistakesCount} mistake${s.mistakesCount > 1 ? 's' : ''} reviewed & mastered before finishing.`
              }
            </p>
          </div>

          <div class="quiz-summary-stats">
            <div class="summary-stat-tile">
              <span class="summary-stat-label">XP Earned</span>
              <strong class="summary-stat-val is-xp">+${s.xpEarned} XP</strong>
            </div>
            <div class="summary-stat-tile">
              <span class="summary-stat-label">Accuracy</span>
              <strong class="summary-stat-val">${s.accuracyPct}%</strong>
            </div>
            <div class="summary-stat-tile">
              <span class="summary-stat-label">Streak</span>
              <strong class="summary-stat-val is-streak">${st.effectiveStreak} ${st.effectiveStreak === 1 ? 'Day' : 'Days'}</strong>
              ${s.recordResult.streakIncremented ? `<span class="summary-stat-note">Streak extended!</span>` : ''}
            </div>
          </div>

          <div class="summary-goal-panel">
            <div class="daily-goal-labels">
              <span>Today’s Daily Goal</span>
              <strong class="${st.dailyGoalMet ? 'is-met' : ''}">${st.todayXp} / ${st.dailyGoalXp} XP ${st.dailyGoalMet ? '· Reached!' : ''}</strong>
            </div>
            <div class="daily-xp-track">
              <div class="daily-xp-fill ${st.dailyGoalMet ? 'is-met' : ''}" style="width: ${goalPct}%"></div>
            </div>
          </div>

          <div class="summary-actions">
            ${
              s.nextLesson
                ? `<button type="button" class="btn-primary" id="summary-next-btn">Next: ${s.nextLesson.title} →</button>
                   <button type="button" class="btn-secondary" id="summary-path-btn">Back to Path</button>`
                : `<button type="button" class="btn-primary" id="summary-path-btn">Back to Path</button>
                   <button type="button" class="btn-secondary" id="summary-replay-btn">Practice Again</button>`
            }
          </div>
        </section>
      </div>
    `;

    const pathBtn = this.rootEl.querySelector('#summary-path-btn');
    if (pathBtn) {
      pathBtn.addEventListener('click', () => {
        this.summary = null;
        this.view = 'path';
        this._renderPathView();
      });
    }

    const nextBtn = this.rootEl.querySelector('#summary-next-btn');
    if (nextBtn && s.nextLesson) {
      nextBtn.addEventListener('click', () => {
        this._startLesson(s.nextLesson.id);
      });
    }

    const replayBtn = this.rootEl.querySelector('#summary-replay-btn');
    if (replayBtn) {
      replayBtn.addEventListener('click', () => {
        if (s.meta.isDailyQuiz) {
          this._startDailyQuiz();
        } else {
          this._startLesson(s.meta.id);
        }
      });
    }
  }
}
