/**
 * Namespaced localStorage persistence for settings, per-fret mastery, and daily learning streak/XP.
 */

const SETTINGS_KEY = 'fretlab_v1_settings';
const MASTERY_KEY = 'fretlab_v1_mastery';
const DAILY_KEY = 'fretlab_v1_daily';

const DEFAULT_SETTINGS = {
  activeMode: 'daily',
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

const DEFAULT_DAILY = {
  xp: 0,
  dailyGoalXp: 50,
  streakDays: 0,
  bestStreakDays: 0,
  lastPracticeDate: null,
  xpByDate: {},
  completedLessons: {},
  dailyQuizDates: [],
};

const ALLOWED_GOAL_XPS = [30, 50, 80];

let memorySettings = null;
let memoryMastery = null;
let memoryDaily = null;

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

/* ---------------- Daily Path, XP & Streak Persistence ---------------- */

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getLocalDateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function normalizeDailyProgress(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const goal = ALLOWED_GOAL_XPS.includes(Number(src.dailyGoalXp)) ? Number(src.dailyGoalXp) : 50;
  return {
    xp: Math.max(0, Number(src.xp) || 0),
    dailyGoalXp: goal,
    streakDays: Math.max(0, Number(src.streakDays) || 0),
    bestStreakDays: Math.max(0, Number(src.bestStreakDays) || 0),
    lastPracticeDate: typeof src.lastPracticeDate === 'string' ? src.lastPracticeDate : null,
    xpByDate: src.xpByDate && typeof src.xpByDate === 'object' ? { ...src.xpByDate } : {},
    completedLessons:
      src.completedLessons && typeof src.completedLessons === 'object'
        ? { ...src.completedLessons }
        : {},
    dailyQuizDates: Array.isArray(src.dailyQuizDates) ? [...src.dailyQuizDates] : [],
  };
}

export function loadDailyProgress() {
  const store = getStorage();
  if (!store) {
    return normalizeDailyProgress(memoryDaily);
  }
  try {
    const raw = store.getItem(DAILY_KEY);
    if (!raw) return normalizeDailyProgress(null);
    return normalizeDailyProgress(JSON.parse(raw));
  } catch {
    return normalizeDailyProgress(null);
  }
}

export function saveDailyProgress(data) {
  const normalized = normalizeDailyProgress(data);
  memoryDaily = normalized;
  const store = getStorage();
  if (store) {
    try {
      store.setItem(DAILY_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota errors
    }
  }
  return normalized;
}

export function resetDailyProgress() {
  return saveDailyProgress(DEFAULT_DAILY);
}

export function setDailyGoalXp(goalXp) {
  const progress = loadDailyProgress();
  const valid = ALLOWED_GOAL_XPS.includes(Number(goalXp)) ? Number(goalXp) : 50;
  return saveDailyProgress({ ...progress, dailyGoalXp: valid });
}

export function getDailyStatus(progress = loadDailyProgress(), todayKey = getLocalDateKey()) {
  const norm = normalizeDailyProgress(progress);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const practicedToday = norm.lastPracticeDate === todayKey;
  const streakAlive = practicedToday || norm.lastPracticeDate === yesterdayKey;
  const effectiveStreak = streakAlive ? norm.streakDays : 0;
  const todayXp = norm.xpByDate[todayKey] || 0;
  const dailyGoalXp = norm.dailyGoalXp || 50;
  const dailyGoalMet = todayXp >= dailyGoalXp;
  const dailyQuizDoneToday = norm.dailyQuizDates.includes(todayKey);

  const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const weekDays = [];
  for (let offset = -6; offset <= 0; offset++) {
    const dk = shiftDateKey(todayKey, offset);
    const [y, m, d] = dk.split('-').map(Number);
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const xp = norm.xpByDate[dk] || 0;
    weekDays.push({
      dateKey: dk,
      shortDay: dayLetters[utcDay],
      xp,
      practiced: xp > 0,
      isToday: offset === 0,
    });
  }

  return {
    progress: norm,
    todayKey,
    effectiveStreak,
    bestStreakDays: norm.bestStreakDays,
    practicedToday,
    todayXp,
    dailyGoalXp,
    dailyGoalMet,
    dailyQuizDoneToday,
    weekDays,
  };
}

export function recordDailySession({
  lessonId = null,
  isDailyQuiz = false,
  xpEarned = 20,
  accuracyPct = 100,
  todayKey = getLocalDateKey(),
} = {}) {
  const progress = loadDailyProgress();
  const prevTodayXp = progress.xpByDate[todayKey] || 0;
  const yesterdayKey = shiftDateKey(todayKey, -1);

  let nextStreak = 1;
  let streakIncremented = true;
  if (progress.lastPracticeDate === todayKey) {
    nextStreak = Math.max(1, progress.streakDays);
    streakIncremented = false;
  } else if (progress.lastPracticeDate === yesterdayKey) {
    nextStreak = progress.streakDays + 1;
    streakIncremented = true;
  }

  const cutoffKey = shiftDateKey(todayKey, -60);
  const nextXpByDate = {};
  for (const [k, v] of Object.entries(progress.xpByDate)) {
    if (k >= cutoffKey) nextXpByDate[k] = v;
  }
  const safeXp = Math.max(0, Number(xpEarned) || 0);
  nextXpByDate[todayKey] = prevTodayXp + safeXp;

  const nextCompletedLessons = { ...progress.completedLessons };
  if (lessonId) {
    const prev = nextCompletedLessons[lessonId] || { completions: 0, bestAccuracy: 0, stars: 0, lastAt: 0 };
    const acc = Math.max(0, Math.min(100, Math.round(accuracyPct)));
    const earnedStars = acc >= 95 ? 3 : acc >= 80 ? 2 : 1;
    nextCompletedLessons[lessonId] = {
      completions: prev.completions + 1,
      bestAccuracy: Math.max(prev.bestAccuracy, acc),
      stars: Math.max(prev.stars, earnedStars),
      lastAt: Date.now(),
    };
  }

  let nextDailyQuizDates = progress.dailyQuizDates.filter((d) => d >= cutoffKey);
  if (isDailyQuiz && !nextDailyQuizDates.includes(todayKey)) {
    nextDailyQuizDates.push(todayKey);
  }

  const next = saveDailyProgress({
    ...progress,
    xp: progress.xp + safeXp,
    streakDays: nextStreak,
    bestStreakDays: Math.max(progress.bestStreakDays, nextStreak),
    lastPracticeDate: todayKey,
    xpByDate: nextXpByDate,
    completedLessons: nextCompletedLessons,
    dailyQuizDates: nextDailyQuizDates,
  });

  const goalJustMet =
    prevTodayXp < next.dailyGoalXp && nextXpByDate[todayKey] >= next.dailyGoalXp;

  return {
    progress: next,
    status: getDailyStatus(next, todayKey),
    streakIncremented,
    goalJustMet,
    xpEarned: safeXp,
  };
}
