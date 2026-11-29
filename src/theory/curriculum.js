/**
 * Duolingo-style structured guitar mastery curriculum, question generators,
 * and deterministic Daily Mix challenge builder.
 * Zero DOM dependencies so it runs cleanly in both browser ES modules and jsc tests.
 */

import {
  NATURAL_PCS,
  formatNoteName,
  formatNoteWithOctave,
  getAllPositionsForPitchClass,
  getKeySpec,
  getMidiAt,
  getPitchClassAt,
  getStringInfo,
  normalizePc,
} from './music.js';
import {
  CHORD_QUALITIES,
  PROGRESSIONS,
  VOICING_FAMILIES,
  getFamily,
  getStringSet,
  solveVoicingPositions,
} from './chords.js';
import {
  INTERVAL_SPECS,
  analyzePentatonicChordOverlay,
  solveGuideToneLines,
  solveIntervalTargets,
} from './scales.js';

export function hashString(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedStr) {
  let state = hashString(seedStr) || 1;
  return function rng() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(arr, rng) {
  if (!arr || arr.length === 0) return null;
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getMasteryWeight(masteryData, stringNum, fret) {
  if (!masteryData) return 1.8;
  const s = masteryData[`${stringNum}-${fret}`];
  if (!s || !s.attempts) return 2.4;
  const acc = s.correct / s.attempts;
  return Math.max(0.5, (1.15 - acc) * 3.0);
}

function weightedPick(arr, weightFn, rng) {
  if (!arr || arr.length === 0) return null;
  const weights = arr.map((item) => Math.max(0.1, weightFn(item)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < arr.length; i++) {
    r -= weights[i];
    if (r <= 0) return arr[i];
  }
  return arr[arr.length - 1];
}

const PENTATONIC_TARGET_SETUPS = [
  { keyPc: 9, mode: 'minor', boxIdx: 1, chordRootPc: 7, chordQualityId: 'dom7' },
  { keyPc: 9, mode: 'minor', boxIdx: 4, chordRootPc: 7, chordQualityId: 'dom7' },
  { keyPc: 9, mode: 'minor', boxIdx: 1, chordRootPc: 4, chordQualityId: 'dom7' },
  { keyPc: 2, mode: 'minor', boxIdx: 1, chordRootPc: 9, chordQualityId: 'dom7' },
  { keyPc: 2, mode: 'minor', boxIdx: 4, chordRootPc: 9, chordQualityId: 'dom7' },
  { keyPc: 7, mode: 'minor', boxIdx: 1, chordRootPc: 2, chordQualityId: 'dom7' },
  { keyPc: 0, mode: 'minor', boxIdx: 1, chordRootPc: 7, chordQualityId: 'dom7' },
  { keyPc: 4, mode: 'minor', boxIdx: 1, chordRootPc: 11, chordQualityId: 'dom7' },
  { keyPc: 4, mode: 'minor', boxIdx: 4, chordRootPc: 11, chordQualityId: 'dom7' },
];

export const CURRICULUM_UNITS = [
  {
    id: 'unit-1',
    number: 1,
    title: 'Middle-String Fluency',
    subtitle: 'Break free from E & A string anchors on strings D, G & B.',
    lessons: [
      {
        id: 'u1-d-string',
        unitId: 'unit-1',
        order: 1,
        title: 'D String Landmarks',
        subtitle: 'Read & locate natural notes across frets 0–12 on string 4.',
        baseXp: 20,
        steps: [
          { type: 'identify-note', strings: [4], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [4], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'identify-note', strings: [4], minFret: 2, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [4], minFret: 1, maxFret: 12, pool: 'natural' },
          { type: 'identify-note', strings: [4], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [4], minFret: 2, maxFret: 12, pool: 'natural' },
        ],
      },
      {
        id: 'u1-g-string',
        unitId: 'unit-1',
        order: 2,
        title: 'G String Landmarks',
        subtitle: 'Instant recall on the 3rd string where melody lines sit.',
        baseXp: 20,
        steps: [
          { type: 'identify-note', strings: [3], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [3], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'identify-note', strings: [3], minFret: 2, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [3], minFret: 1, maxFret: 12, pool: 'natural' },
          { type: 'identify-note', strings: [3], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [3], minFret: 2, maxFret: 12, pool: 'natural' },
        ],
      },
      {
        id: 'u1-b-string',
        unitId: 'unit-1',
        order: 3,
        title: 'B String & Accidentals',
        subtitle: 'Lock in string 2 and sharps/flats across all three middle strings.',
        baseXp: 25,
        steps: [
          { type: 'identify-note', strings: [2], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'find-note', strings: [2], minFret: 0, maxFret: 12, pool: 'natural' },
          { type: 'identify-note', strings: [4, 3, 2], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'find-note', strings: [4, 3, 2], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'identify-note', strings: [2, 3], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'find-note', strings: [4, 2], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'identify-note', strings: [4, 3, 2], minFret: 0, maxFret: 12, pool: 'chromatic' },
        ],
      },
    ],
  },
  {
    id: 'unit-2',
    number: 2,
    title: 'Interval Vision & G→B Warp',
    subtitle: 'See 3rds, 5ths, 7ths & octaves across strings — including the +1 fret B shift.',
    lessons: [
      {
        id: 'u2-thirds-fifths',
        unitId: 'unit-2',
        order: 1,
        title: '3rds & 5ths Across Strings',
        subtitle: 'Spot chord quality anchors (b3, 3, 5) above E, A & D roots.',
        baseXp: 20,
        steps: [
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b3', '3', '5'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['3', '5'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b3', '3'] },
          { type: 'find-interval', rootStrings: [5, 4], intervalIds: ['b3', '5'] },
          { type: 'find-interval', rootStrings: [6, 5], intervalIds: ['3', '5'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b3', '3', '5'] },
        ],
      },
      {
        id: 'u2-sevenths-octaves',
        unitId: 'unit-2',
        order: 2,
        title: '7ths & Octave Anchors',
        subtitle: 'Map guide-tone 7ths and octave shortcuts from the lower strings.',
        baseXp: 20,
        steps: [
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b7', '7', '8ve'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b7', '7'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['8ve'] },
          { type: 'find-interval', rootStrings: [5, 4], intervalIds: ['b7', '7'] },
          { type: 'find-interval', rootStrings: [6, 5], intervalIds: ['b7', '8ve'] },
          { type: 'find-interval', rootStrings: [6, 5, 4], intervalIds: ['b7', '7', '8ve'] },
        ],
      },
      {
        id: 'u2-gb-warp',
        unitId: 'unit-2',
        order: 3,
        title: 'Crossing the G→B Shift',
        subtitle: 'Compensate automatically when shapes jump from G/D to B/e.',
        baseXp: 25,
        steps: [
          { type: 'find-interval', rootStrings: [3], intervalIds: ['3', '4', '5'], requireWarp: true },
          { type: 'find-interval', rootStrings: [4], intervalIds: ['b7', '7', '8ve'], requireWarp: true },
          { type: 'find-interval', rootStrings: [3], intervalIds: ['b3', '3', '5'], requireWarp: true },
          { type: 'find-interval', rootStrings: [4, 3], intervalIds: ['b7', '8ve'], requireWarp: true },
          { type: 'find-interval', rootStrings: [3], intervalIds: ['b7', '7', '8ve'], requireWarp: true },
          { type: 'find-interval', rootStrings: [4], intervalIds: ['7', '8ve'], requireWarp: true },
          { type: 'find-interval', rootStrings: [4, 3], intervalIds: ['b3', '3', '5', 'b7', '8ve'], requireWarp: true },
        ],
      },
    ],
  },
  {
    id: 'unit-3',
    number: 3,
    title: 'Close Triads & Inversions',
    subtitle: 'Hear, recognize & fret compact major and minor triads up the neck.',
    lessons: [
      {
        id: 'u3-triads-mid',
        unitId: 'unit-3',
        order: 1,
        title: 'Middle-Set Triads (4–3–2)',
        subtitle: 'Build and read Root, 1st & 2nd inversion triads on strings D–G–B.',
        baseXp: 20,
        steps: [
          { type: 'identify-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
        ],
      },
      {
        id: 'u3-triads-top',
        unitId: 'unit-3',
        order: 2,
        title: 'Top-Set Triads (3–2–1)',
        subtitle: 'Comp & solo with sparkling upper-register triads on G–B–e.',
        baseXp: 20,
        steps: [
          { type: 'identify-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
        ],
      },
      {
        id: 'u3-triad-inversions',
        unitId: 'unit-3',
        order: 3,
        title: 'Inversion Eye & Ear',
        subtitle: 'Distinguish Root, 1st & 2nd inversions at a glance across both sets.',
        baseXp: 25,
        steps: [
          { type: 'identify-inversion', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'identify-inversion', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['4-3-2', '3-2-1'], qualities: ['maj', 'min'], inversions: [1, 2] },
          { type: 'identify-inversion', familyId: 'triads', stringSets: ['4-3-2', '3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['3-2-1'], qualities: ['maj', 'min'], inversions: [1, 2] },
          { type: 'identify-inversion', familyId: 'triads', stringSets: ['4-3-2', '3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'triads', stringSets: ['4-3-2'], qualities: ['maj', 'min'], inversions: [1, 2] },
        ],
      },
    ],
  },
  {
    id: 'unit-4',
    number: 4,
    title: 'Jazz 7ths, Shells & Drop 2',
    subtitle: 'Upgrade basic shell voicings into full Drop 2 shapes and minor ii–V colors.',
    lessons: [
      {
        id: 'u4-shells',
        unitId: 'unit-4',
        order: 1,
        title: 'Shell Voicings (R–3–7)',
        subtitle: 'Master 3-note R–7–3 and R–3–7 guide-tone voicings across E, A & D roots.',
        baseXp: 20,
        steps: [
          { type: 'identify-chord', familyId: 'shell', stringSets: ['e-r73', 'a-r37', 'd-r37'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
          { type: 'build-chord', familyId: 'shell', stringSets: ['e-r73', 'a-r37', 'd-r37'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
          { type: 'identify-chord', familyId: 'shell', stringSets: ['a-r73', 'e-r73', 'a-r37'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
          { type: 'build-chord', familyId: 'shell', stringSets: ['d-r37', 'a-r37', 'e-r73'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
          { type: 'identify-chord', familyId: 'shell', stringSets: ['d-r37', 'a-r73'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
          { type: 'build-chord', familyId: 'shell', stringSets: ['a-r37', 'a-r73', 'd-r37'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0] },
        ],
      },
      {
        id: 'u4-drop2-top',
        unitId: 'unit-4',
        order: 2,
        title: 'Drop 2 on Strings 4–3–2–1',
        subtitle: 'Spell and voice 4-note jazz chords across every inversion.',
        baseXp: 25,
        steps: [
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
        ],
      },
      {
        id: 'u4-half-dim',
        unitId: 'unit-4',
        order: 3,
        title: 'Minor ii–V Colors (m7b5 & 7)',
        subtitle: 'Spot half-diminished voicings and Drop 2 inversions for minor changes.',
        baseXp: 25,
        steps: [
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1', '5-4-3-2'], qualities: ['min7b5', 'dom7', 'min7'], inversions: [0, 1, 2] },
          { type: 'identify-inversion', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1', '5-4-3-2'], qualities: ['min7b5', 'dom7'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1', '5-4-3-2'], qualities: ['min7b5', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'identify-inversion', familyId: 'drop2', stringSets: ['5-4-3-2', '4-3-2-1'], qualities: ['min7b5', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1', '5-4-3-2'], qualities: ['min7b5', 'min7'], inversions: [0, 1, 2] },
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['5-4-3-2'], qualities: ['min7b5', 'dom7', 'maj7'], inversions: [0, 1, 2, 3] },
        ],
      },
    ],
  },
  {
    id: 'unit-5',
    number: 5,
    title: 'Playing Over Jazz Changes',
    subtitle: 'Connect your pentatonic boxes to outside guide tones and smooth 3 ↔ 7 lines.',
    lessons: [
      {
        id: 'u5-guide-tones',
        unitId: 'unit-5',
        order: 1,
        title: 'Guide-Tone Resolutions (3 ↔ 7)',
        subtitle: 'Follow the single half-step resolution from 7th to 3rd across ii–V–I.',
        baseXp: 25,
        steps: [
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3'] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['3-2'] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3'] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['3-2'] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3', '3-2'] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3', '3-2'] },
        ],
      },
      {
        id: 'u5-pentatonic-targets',
        unitId: 'unit-5',
        order: 2,
        title: 'Pentatonic Outside Targets',
        subtitle: 'Spot the "money notes" just outside your pentatonic box on V7 chords.',
        baseXp: 25,
        steps: [
          { type: 'target-tone', subtype: 'pentatonic' },
          { type: 'target-tone', subtype: 'pentatonic' },
          { type: 'target-tone', subtype: 'pentatonic' },
          { type: 'target-tone', subtype: 'pentatonic' },
          { type: 'target-tone', subtype: 'pentatonic' },
          { type: 'target-tone', subtype: 'pentatonic' },
        ],
      },
      {
        id: 'u5-standards-mix',
        unitId: 'unit-5',
        order: 3,
        title: 'Jazz Fluency Checkpoint',
        subtitle: 'Full workout mixing middle-string notes, G→B warp, Drop 2 & jazz targets.',
        baseXp: 30,
        steps: [
          { type: 'identify-note', strings: [4, 3, 2], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'find-note', strings: [4, 3, 2], minFret: 1, maxFret: 12, pool: 'chromatic' },
          { type: 'find-interval', rootStrings: [4, 3], intervalIds: ['3', 'b7', '7', '8ve'], requireWarp: true },
          { type: 'identify-chord', familyId: 'drop2', stringSets: ['4-3-2-1', '5-4-3-2'], qualities: ['maj7', 'dom7', 'min7', 'min7b5'], inversions: [0, 1, 2, 3] },
          { type: 'identify-inversion', familyId: 'triads', stringSets: ['4-3-2', '3-2-1'], qualities: ['maj', 'min'], inversions: [0, 1, 2] },
          { type: 'build-chord', familyId: 'drop2', stringSets: ['4-3-2-1'], qualities: ['maj7', 'dom7', 'min7'], inversions: [0, 1, 2, 3] },
          { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3', '3-2'] },
          { type: 'target-tone', subtype: 'pentatonic' },
        ],
      },
    ],
  },
];

export function getAllLessons() {
  const list = [];
  for (const unit of CURRICULUM_UNITS) {
    for (const lesson of unit.lessons) {
      list.push({ ...lesson, unitTitle: unit.title, unitNumber: unit.number });
    }
  }
  return list;
}

export function getLessonById(lessonId) {
  for (const unit of CURRICULUM_UNITS) {
    const found = unit.lessons.find((l) => l.id === lessonId);
    if (found) {
      return { ...found, unitTitle: unit.title, unitNumber: unit.number };
    }
  }
  return null;
}

export function getNextRecommendedLesson(completedLessons = {}) {
  const all = getAllLessons();
  for (const lesson of all) {
    if (!completedLessons[lesson.id] || !completedLessons[lesson.id].completions) {
      return lesson;
    }
  }
  return all[all.length - 1] || null;
}

/* ---------------- Question Builders ---------------- */

function buildIdentifyNoteQuestion(step, { id, rng, seenKeys, masteryData }) {
  const strings = step.strings || [4, 3, 2];
  const minFret = step.minFret ?? 0;
  const maxFret = step.maxFret ?? 12;
  const naturalOnly = step.pool === 'natural';

  const pool = [];
  for (const sNum of strings) {
    for (let f = minFret; f <= maxFret; f++) {
      const pc = getPitchClassAt(sNum, f);
      if (naturalOnly && !NATURAL_PCS.includes(pc)) continue;
      pool.push({
        stringNum: sNum,
        fret: f,
        midi: getMidiAt(sNum, f),
        pc,
      });
    }
  }

  const unseen = pool.filter((c) => !seenKeys.has(`id:${c.stringNum}-${c.fret}`));
  const source = unseen.length > 0 ? unseen : pool;
  const chosen = weightedPick(
    source,
    (c) => getMasteryWeight(masteryData, c.stringNum, c.fret),
    rng
  );
  seenKeys.add(`id:${chosen.stringNum}-${chosen.fret}`);

  return {
    id,
    type: 'identify-note',
    badge: 'Note ID',
    stringNum: chosen.stringNum,
    fret: chosen.fret,
    midi: chosen.midi,
    pc: chosen.pc,
    fretRange: [minFret, maxFret],
    activeStrings: strings,
  };
}

function buildFindNoteQuestion(step, { id, rng, seenKeys, masteryData }) {
  const strings = step.strings || [4, 3, 2];
  const minFret = step.minFret ?? 0;
  const maxFret = step.maxFret ?? 12;
  const naturalOnly = step.pool === 'natural';

  const pool = [];
  for (const sNum of strings) {
    const seenPcsOnStr = new Set();
    for (let f = minFret; f <= maxFret; f++) {
      const pc = getPitchClassAt(sNum, f);
      if (naturalOnly && !NATURAL_PCS.includes(pc)) continue;
      if (seenPcsOnStr.has(pc)) continue;
      seenPcsOnStr.add(pc);
      pool.push({ stringNum: sNum, pc, sampleFret: f });
    }
  }

  const unseen = pool.filter((c) => !seenKeys.has(`find:${c.stringNum}-${c.pc}`));
  const source = unseen.length > 0 ? unseen : pool;
  const chosen = weightedPick(
    source,
    (c) => getMasteryWeight(masteryData, c.stringNum, c.sampleFret),
    rng
  );
  seenKeys.add(`find:${chosen.stringNum}-${chosen.pc}`);

  const validPositions = getAllPositionsForPitchClass(chosen.pc, {
    strings: [chosen.stringNum],
    minFret,
    maxFret,
  });

  return {
    id,
    type: 'find-note',
    badge: 'Find on Neck',
    stringNum: chosen.stringNum,
    pc: chosen.pc,
    validPositions,
    fretRange: [minFret, maxFret],
  };
}

function buildFindIntervalQuestion(step, { id, rng, seenKeys, notation }) {
  const rootStrings = step.rootStrings || [6, 5, 4];
  const intervalIds = step.intervalIds || ['3', '5', 'b7'];
  const requireWarp = Boolean(step.requireWarp);
  const minRootFret = step.minFret ?? 2;
  const maxRootFret = step.maxFret ?? 10;

  const pool = [];
  for (const rootString of rootStrings) {
    for (let rootFret = minRootFret; rootFret <= maxRootFret; rootFret++) {
      for (const intervalId of intervalIds) {
        const solved = solveIntervalTargets({
          rootString,
          rootFret,
          intervalId,
          notation,
          maxFret: 15,
        });
        const targets = requireWarp
          ? solved.targets.filter((t) => t.crossesGBWarp)
          : solved.targets;
        if (targets.length === 0) continue;
        pool.push({ solved, targets });
      }
    }
  }

  const unseen = pool.filter(
    (item) =>
      !seenKeys.has(`iv:${item.solved.rootString}-${item.solved.spec.id}-${item.solved.rootPc}`)
  );
  const source = unseen.length > 0 ? unseen : pool;
  const chosen = pick(source, rng);
  const { solved, targets } = chosen;
  seenKeys.add(`iv:${solved.rootString}-${solved.spec.id}-${solved.rootPc}`);

  const activeStrings = Array.from(
    new Set([solved.rootString, ...targets.map((t) => t.stringNum)])
  );

  return {
    id,
    type: 'find-interval',
    badge: requireWarp ? 'G→B Warp' : 'Interval Sprint',
    rootString: solved.rootString,
    rootFret: solved.rootFret,
    rootMidi: solved.rootMidi,
    rootPc: solved.rootPc,
    intervalId: solved.spec.id,
    spec: solved.spec,
    targetMidi: solved.targetMidi,
    targetPc: solved.targetPc,
    targets,
    activeStrings,
    requireWarp,
  };
}

function pickVoicingForStep(step, { rng, seenKeys, notation, keyPrefix }) {
  const familyId = step.familyId || 'triads';
  const family = getFamily(familyId);
  const stringSets = step.stringSets || family.stringSets.map((s) => s.id);
  const qualities = step.qualities || family.qualities;
  const inversions = step.inversions || family.inversions.map((i) => i.idx);

  const candidates = [];
  for (let attempt = 0; attempt < 28; attempt++) {
    const stringSetId = pick(stringSets, rng);
    const qualityId = pick(qualities, rng);
    const inversionIdx = pick(inversions, rng);
    const rootPc = Math.floor(rng() * 12);

    const k = `${keyPrefix}:${familyId}:${qualityId}:${rootPc}:${stringSetId}:${inversionIdx}`;
    if (seenKeys.has(k) && attempt < 20) continue;

    const validVoicings = solveVoicingPositions({
      familyId,
      qualityId,
      rootPc,
      stringSetId,
      inversionIdx,
      notation,
      maxFret: 15,
    });
    if (validVoicings.length === 0) continue;

    const midNeck = validVoicings.filter((v) => v.minFret >= 1 && v.maxFret <= 11);
    const voicing = midNeck.length > 0 ? pick(midNeck, rng) : validVoicings[0];
    candidates.push({ k, familyId, stringSetId, qualityId, inversionIdx, rootPc, voicing, validVoicings });
    if (candidates.length >= 1) break;
  }

  if (candidates.length === 0) {
    const validVoicings = solveVoicingPositions({
      familyId,
      qualityId: qualities[0],
      rootPc: 0,
      stringSetId: stringSets[0],
      inversionIdx: inversions[0],
      notation,
      maxFret: 15,
    });
    return {
      k: `${keyPrefix}:fallback`,
      familyId,
      stringSetId: stringSets[0],
      qualityId: qualities[0],
      inversionIdx: inversions[0],
      rootPc: 0,
      voicing: validVoicings[0],
      validVoicings,
    };
  }

  seenKeys.add(candidates[0].k);
  return candidates[0];
}

function buildIdentifyChordQuestion(step, { id, rng, seenKeys, notation }) {
  const picked = pickVoicingForStep(step, { rng, seenKeys, notation, keyPrefix: 'idch' });
  const family = getFamily(picked.familyId);
  const altQualities = shuffle(
    family.qualities.filter((q) => q !== picked.qualityId),
    rng
  );

  const rawChoices = [
    { rootPc: picked.rootPc, qualityId: picked.qualityId, isCorrect: true },
  ];
  const usedSymbols = new Set([
    `${getKeySpec(picked.rootPc, notation).name}${CHORD_QUALITIES[picked.qualityId].symbol}`,
  ]);

  for (const qId of altQualities) {
    if (rawChoices.length >= 3) break;
    const sym = `${getKeySpec(picked.rootPc, notation).name}${CHORD_QUALITIES[qId].symbol}`;
    if (usedSymbols.has(sym)) continue;
    usedSymbols.add(sym);
    rawChoices.push({ rootPc: picked.rootPc, qualityId: qId, isCorrect: false });
  }

  const rootOffsets = shuffle([2, 10, 5, 7, 3, 9, 1], rng);
  for (const off of rootOffsets) {
    if (rawChoices.length >= 4) break;
    const altRoot = normalizePc(picked.rootPc + off);
    const altQ = altQualities.length > 0 && rawChoices.length === 3 ? picked.qualityId : picked.qualityId;
    const sym = `${getKeySpec(altRoot, notation).name}${CHORD_QUALITIES[altQ].symbol}`;
    if (usedSymbols.has(sym)) continue;
    usedSymbols.add(sym);
    rawChoices.push({ rootPc: altRoot, qualityId: altQ, isCorrect: false });
  }

  const options = shuffle(rawChoices, rng).map((c, idx) => ({
    id: `opt-${idx}`,
    rootPc: c.rootPc,
    qualityId: c.qualityId,
    isCorrect: c.isCorrect,
  }));

  return {
    id,
    type: 'identify-chord',
    badge: 'Chord Reading',
    voicing: picked.voicing,
    familyId: picked.familyId,
    qualityId: picked.qualityId,
    rootPc: picked.rootPc,
    stringSetId: picked.stringSetId,
    inversionIdx: picked.inversionIdx,
    options,
  };
}

function buildIdentifyInversionQuestion(step, { id, rng, seenKeys, notation }) {
  const picked = pickVoicingForStep(step, { rng, seenKeys, notation, keyPrefix: 'idinv' });
  const family = getFamily(picked.familyId);
  const options = family.inversions.map((inv) => ({
    inversionIdx: inv.idx,
    label: inv.label,
    shortLabel: inv.shortLabel,
    isCorrect: inv.idx === picked.inversionIdx,
  }));

  return {
    id,
    type: 'identify-inversion',
    badge: 'Inversion ID',
    voicing: picked.voicing,
    familyId: picked.familyId,
    qualityId: picked.qualityId,
    rootPc: picked.rootPc,
    stringSetId: picked.stringSetId,
    inversionIdx: picked.inversionIdx,
    options,
  };
}

function buildBuildChordQuestion(step, { id, rng, seenKeys, notation }) {
  const picked = pickVoicingForStep(step, { rng, seenKeys, notation, keyPrefix: 'bld' });
  const stringSet = getStringSet(picked.familyId, picked.stringSetId);
  const requiredStrings = [...stringSet.strings];
  const v = picked.voicing;
  const windowRange = [Math.max(0, v.minFret - 1), Math.min(15, v.maxFret + 1)];

  return {
    id,
    type: 'build-chord',
    badge: 'Build Shape',
    voicing: v,
    validVoicings: picked.validVoicings,
    familyId: picked.familyId,
    qualityId: picked.qualityId,
    rootPc: picked.rootPc,
    stringSetId: picked.stringSetId,
    inversionIdx: picked.inversionIdx,
    requiredStrings,
    mutedStrings: v.mutedStrings,
    windowRange,
  };
}

function buildGuideToneTargetQuestion(step, { id, rng, seenKeys, notation }) {
  const pairs = step.pairs || ['4-3', '3-2'];
  const keys = [0, 2, 5, 7, 9, 10];
  const progIds = ['ii-V-I-maj', 'ii-V-i-min'];

  const transitions = [];
  for (const progId of progIds) {
    for (const keyPc of keys) {
      const chords = PROGRESSIONS[progId].getChords(keyPc);
      for (const stringPair of pairs) {
        for (const startOption of [0, 1]) {
          const lines = solveGuideToneLines({ chords, stringPair, startOption, notation });
          for (let i = 1; i < lines.length; i++) {
            const prevStep = lines[i - 1];
            const nextStep = lines[i];
            const movingIndices = [];
            nextStep.movements.forEach((m, idx) => {
              if (m.delta !== 0) movingIndices.push(idx);
            });
            if (movingIndices.length !== 1) continue;
            const moveIdx = movingIndices[0];
            const commonIdx = moveIdx === 0 ? 1 : 0;
            transitions.push({
              key: `gt:${progId}:${keyPc}:${stringPair}:${i}`,
              stringPair,
              fromChordSymbol: prevStep.chordSymbol,
              toChordSymbol: nextStep.chordSymbol,
              fromNotes: prevStep.notes,
              toNotes: nextStep.notes,
              movingFromNote: prevStep.notes[moveIdx],
              movingToNote: nextStep.notes[moveIdx],
              commonNote: nextStep.notes[commonIdx],
              delta: nextStep.movements[moveIdx].delta,
            });
          }
        }
      }
    }
  }

  const unseen = transitions.filter((t) => !seenKeys.has(t.key));
  const source = unseen.length > 0 ? unseen : transitions;
  const chosen = pick(source, rng);
  seenKeys.add(chosen.key);

  const allFrets = [...chosen.fromNotes, ...chosen.toNotes].map((n) => n.fret);
  const windowRange = [Math.max(0, Math.min(...allFrets) - 1), Math.min(15, Math.max(...allFrets) + 1)];
  const activeStrings = chosen.stringPair === '3-2' ? [3, 2] : [4, 3];

  return {
    id,
    type: 'target-tone',
    subtype: 'guide-tone',
    badge: 'Guide Tone',
    stringPair: chosen.stringPair,
    fromChordSymbol: chosen.fromChordSymbol,
    toChordSymbol: chosen.toChordSymbol,
    fromNotes: chosen.fromNotes,
    toNotes: chosen.toNotes,
    movingFromNote: chosen.movingFromNote,
    movingToNote: chosen.movingToNote,
    commonNote: chosen.commonNote,
    delta: chosen.delta,
    activeStrings,
    windowRange,
  };
}

function buildPentatonicTargetQuestion(step, { id, rng, seenKeys, notation }) {
  const unseenSetups = PENTATONIC_TARGET_SETUPS.filter(
    (s) => !seenKeys.has(`pent:${s.keyPc}:${s.boxIdx}:${s.chordRootPc}`)
  );
  const chosenSetup = pick(unseenSetups.length > 0 ? unseenSetups : PENTATONIC_TARGET_SETUPS, rng);
  seenKeys.add(`pent:${chosenSetup.keyPc}:${chosenSetup.boxIdx}:${chosenSetup.chordRootPc}`);

  const overlay = analyzePentatonicChordOverlay({
    ...chosenSetup,
    showExtensions: false,
    notation,
    maxFret: 15,
  });

  const guideOuts = overlay.outsideSpecs.filter((s) => s.degree === '3' || s.degree === 'b7');
  const pool = guideOuts.length > 0 ? guideOuts : overlay.outsideSpecs;
  const targetSpec = pick(pool, rng);

  const validPositions = overlay.chordTones.filter((t) => t.pc === targetSpec.pc);

  return {
    id,
    type: 'target-tone',
    subtype: 'pentatonic',
    badge: 'Outside Target',
    keyPc: chosenSetup.keyPc,
    mode: chosenSetup.mode,
    boxIdx: chosenSetup.boxIdx,
    chordRootPc: chosenSetup.chordRootPc,
    chordQualityId: chosenSetup.chordQualityId,
    targetSpec,
    validPositions,
    pentatonicPositions: overlay.pentatonicPositions,
    windowRange: overlay.windowRange,
  };
}

function buildQuestionForStep(step, ctx) {
  switch (step.type) {
    case 'identify-note':
      return buildIdentifyNoteQuestion(step, ctx);
    case 'find-note':
      return buildFindNoteQuestion(step, ctx);
    case 'find-interval':
      return buildFindIntervalQuestion(step, ctx);
    case 'identify-chord':
      return buildIdentifyChordQuestion(step, ctx);
    case 'identify-inversion':
      return buildIdentifyInversionQuestion(step, ctx);
    case 'build-chord':
      return buildBuildChordQuestion(step, ctx);
    case 'target-tone':
      return step.subtype === 'pentatonic'
        ? buildPentatonicTargetQuestion(step, ctx)
        : buildGuideToneTargetQuestion(step, ctx);
    default:
      return buildIdentifyNoteQuestion(step, ctx);
  }
}

export function generateLessonQuiz(
  lessonId,
  { notation = 'flats', seed = null, masteryData = {} } = {}
) {
  const lesson = getLessonById(lessonId) || getAllLessons()[0];
  const resolvedSeed = seed || `${lesson.id}:${Date.now()}:${Math.random()}`;
  const rng = createRng(resolvedSeed);
  const seenKeys = new Set();

  const questions = lesson.steps.map((step, idx) =>
    buildQuestionForStep(step, {
      id: `${lesson.id}-q${idx + 1}`,
      rng,
      seenKeys,
      notation,
      masteryData,
    })
  );

  return {
    id: lesson.id,
    title: lesson.title,
    subtitle: lesson.subtitle,
    unitTitle: `Unit ${lesson.unitNumber} · ${lesson.unitTitle}`,
    isDailyQuiz: false,
    baseXp: lesson.baseXp,
    questions,
  };
}

/**
 * Generates a deterministic 8-question mixed Daily Workout seeded by dateKey ('YYYY-MM-DD').
 */
export function buildDailyChallenge({
  dateKey,
  completedLessons = {},
  notation = 'flats',
  masteryData = {},
} = {}) {
  const safeDateKey = dateKey || '2026-01-01';
  const rng = createRng(`fretlab-daily-${safeDateKey}`);
  const seenKeys = new Set();

  const completedCount = Object.keys(completedLessons || {}).length;

  const dailySteps = [
    { type: 'identify-note', strings: [4, 3, 2], minFret: 0, maxFret: 12, pool: completedCount >= 2 ? 'chromatic' : 'natural' },
    { type: 'find-note', strings: [4, 3, 2], minFret: 0, maxFret: 12, pool: 'natural' },
    { type: 'find-interval', rootStrings: [6, 5, 4, 3], intervalIds: ['b3', '3', '5', 'b7', '7', '8ve'] },
    { type: 'find-interval', rootStrings: [4, 3], intervalIds: ['3', '5', 'b7', '7', '8ve'], requireWarp: true },
    {
      type: 'identify-chord',
      familyId: rng() > 0.45 ? 'drop2' : 'triads',
      stringSets: null,
      qualities: null,
      inversions: null,
    },
    {
      type: 'identify-inversion',
      familyId: 'triads',
      stringSets: ['4-3-2', '3-2-1'],
      qualities: ['maj', 'min'],
      inversions: [0, 1, 2],
    },
    {
      type: 'build-chord',
      familyId: completedCount >= 6 ? 'drop2' : 'triads',
      stringSets: completedCount >= 6 ? ['4-3-2-1'] : ['4-3-2', '3-2-1'],
      qualities: completedCount >= 6 ? ['maj7', 'dom7', 'min7'] : ['maj', 'min'],
      inversions: [0, 1, 2],
    },
    rng() > 0.5
      ? { type: 'target-tone', subtype: 'guide-tone', pairs: ['4-3', '3-2'] }
      : { type: 'target-tone', subtype: 'pentatonic' },
  ];

  const questions = dailySteps.map((step, idx) =>
    buildQuestionForStep(step, {
      id: `daily-${safeDateKey}-q${idx + 1}`,
      rng,
      seenKeys,
      notation,
      masteryData,
    })
  );

  return {
    id: `daily-${safeDateKey}`,
    dateKey: safeDateKey,
    title: 'Today’s Daily Mix',
    subtitle: '8 curated drills across notes, intervals, chords & jazz targets.',
    unitTitle: `Daily Workout · ${safeDateKey}`,
    isDailyQuiz: true,
    baseXp: 30,
    questions,
  };
}

/**
 * Checks whether user-placed fretboard pins match any valid voicing octave position.
 * Accepts either a plain { [stringNum]: fret } object or a Map.
 */
export function checkBuiltChordAnswer(question, placedMap) {
  if (!question || !question.validVoicings || !question.requiredStrings) return false;
  const entries =
    placedMap instanceof Map
      ? Array.from(placedMap.entries()).map(([s, f]) => [Number(s), Number(f)])
      : Object.entries(placedMap || {}).map(([s, f]) => [Number(s), Number(f)]);

  if (entries.length !== question.requiredStrings.length) return false;
  const userByStr = new Map(entries);
  for (const sNum of question.requiredStrings) {
    if (!userByStr.has(sNum) || !Number.isFinite(userByStr.get(sNum))) {
      return false;
    }
  }

  return question.validVoicings.some((voicing) =>
    voicing.notes.every((n) => userByStr.get(n.stringNum) === n.fret)
  );
}
