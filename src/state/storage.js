/**
 * Namespaced localStorage persistence for settings and per-fret mastery tracking.
 */

const SETTINGS_KEY = 'fretlab_v1_settings';
const MASTERY_KEY = 'fretlab_v1_mastery';

const DEFAULT_SETTINGS = {
  activeMode: 'fretboard',
  notation: 'flats',
  muted: false,
  tone: 'jazz',
  savedCharts: [],
  fretboardFilters: {
    strings: [4, 3, 2],
    minFret: 0,
    maxFret: 12,
    notePool: 'natural',
    focusWeak: true,
    showHeatmap: true,
    showOctaveAnchors: true,
  },
};

let memorySettings = null;
let memoryMastery = null;

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

export function loadSettings() {
  const store = getStorage();
  if (!store) {
    return memorySettings ? { ...DEFAULT_SETTINGS, ...memorySettings } : { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      fretboardFilters: {
        ...DEFAULT_SETTINGS.fretboardFilters,
        ...(parsed.fretboardFilters || {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const current = loadSettings();
  const next = {
    ...current,
    ...partial,
    fretboardFilters: {
      ...current.fretboardFilters,
      ...(partial.fretboardFilters || {}),
    },
  };
  memorySettings = next;
  const store = getStorage();
  if (store) {
    try {
      store.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function loadMastery() {
  const store = getStorage();
  if (!store) {
    return memoryMastery ? { ...memoryMastery } : {};
  }
  try {
    const raw = store.getItem(MASTERY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveMastery(data) {
  memoryMastery = data;
  const store = getStorage();
  if (store) {
    try {
      store.setItem(MASTERY_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors
    }
  }
}

export function cellKey(stringNum, fret) {
  return `${stringNum}-${fret}`;
}

export function getCellStats(stringNum, fret) {
  const mastery = loadMastery();
  return mastery[cellKey(stringNum, fret)] || null;
}

export function recordAttempt(stringNum, fret, isCorrect, elapsedMs = 2500) {
  const mastery = loadMastery();
  const key = cellKey(stringNum, fret);
  const prev = mastery[key] || { attempts: 0, correct: 0, totalMs: 0, lastPracticed: 0 };
  const clampedMs = Math.max(200, Math.min(15000, Number(elapsedMs) || 2500));

  mastery[key] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (isCorrect ? 1 : 0),
    totalMs: prev.totalMs + clampedMs,
    lastPracticed: Date.now(),
  };

  saveMastery(mastery);
  return mastery[key];
}

/**
 * Returns null if unpracticed, or 0..1 mastery score combining accuracy and recall speed.
 */
export function getMasteryScore(stats) {
  if (!stats || !stats.attempts) return null;
  const accuracy = stats.correct / stats.attempts;
  const avgMs = stats.totalMs / stats.attempts;
  // Speed bonus: <= 1.5s full credit (1.0), >= 6s (0.55)
  const speedFactor = Math.max(0.55, Math.min(1, 1 - (avgMs - 1500) / 10000));
  // Confidence ramp for very first 1-2 attempts so 1 lucky guess doesn't hit 100% instantly
  const confidence = Math.min(1, 0.65 + stats.attempts * 0.12);
  return Math.max(0, Math.min(1, accuracy * speedFactor * confidence));
}

export function getSummaryStats(totalCells = 96) {
  const mastery = loadMastery();
  const entries = Object.values(mastery);
  let attempts = 0;
  let correct = 0;
  let practicedCells = 0;
  let masteredCells = 0;

  for (const s of entries) {
    if (!s || !s.attempts) continue;
    practicedCells++;
    attempts += s.attempts;
    correct += s.correct;
    const score = getMasteryScore(s);
    if (score !== null && score >= 0.78 && s.attempts >= 2) {
      masteredCells++;
    }
  }

  return {
    attempts,
    correct,
    accuracyPct: attempts > 0 ? Math.round((correct / attempts) * 100) : null,
    practicedCells,
    masteredCells,
    totalCells,
  };
}

export function pickWeightedTarget(candidates, focusWeak = true, excludeKey = null) {
  if (!candidates || candidates.length === 0) return null;
  const filtered =
    candidates.length > 1 && excludeKey
      ? candidates.filter((c) => cellKey(c.stringNum, c.fret) !== excludeKey)
      : candidates;

  if (!focusWeak) {
    return filtered[Math.floor(Math.random() * filtered.length)];
  }

  const mastery = loadMastery();
  const weights = filtered.map((c) => {
    const stats = mastery[cellKey(c.stringNum, c.fret)];
    const score = getMasteryScore(stats);
    if (score === null) return 3.2; // Unpracticed cells prioritized gently
    return Math.max(0.35, Math.pow(1.15 - score, 2) * 5.0);
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < filtered.length; i++) {
    r -= weights[i];
    if (r <= 0) return filtered[i];
  }
  return filtered[filtered.length - 1];
}

export function resetMastery() {
  saveMastery({});
}
