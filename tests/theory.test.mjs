import {
  STRINGS,
  formatNoteName,
  formatNoteWithOctave,
  getAllPositionsForPitchClass,
  getMidiAt,
  getPitchClassAt,
  spellChordTone,
} from '../src/theory/music.js';

import {
  CHORD_QUALITIES,
  PROGRESSIONS,
  VOICING_FAMILIES,
  findNearestVoicing,
  mapQualityForFamily,
  solvePrimaryVoicing,
  solveProgressionInWindow,
  solveVoicingPositions,
  solveVoicingsInWindow,
} from '../src/theory/chords.js';

import {
  INTERVAL_SPECS,
  analyzePentatonicChordOverlay,
  getPentatonicPositions,
  solveGuideToneLines,
  solveIntervalTargets,
} from '../src/theory/scales.js';

import {
  CHART_PRESETS,
  parseChordChart,
  parseChordSymbol,
} from '../src/theory/chartParser.js';

import { detectPitchYin } from '../src/audio/micPitch.js';

import {
  CURRICULUM_UNITS,
  buildDailyChallenge,
  checkBuiltChordAnswer,
  generateLessonQuiz,
  getAllLessons,
  getNextRecommendedLesson,
} from '../src/theory/curriculum.js';

import {
  getDailyStatus,
  getLocalDateKey,
  recordDailySession,
  resetDailyProgress,
  setDailyGoalXp,
  shiftDateKey,
} from '../src/state/storage.js';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed++;
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
  passed++;
}

function assertEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failed++;
    throw new Error(`ASSERTION FAILED: ${msg}\n  expected: ${e}\n  actual:   ${a}`);
  }
  passed++;
}

// 1. Standard tuning & fretboard pitch mappings (frets 0..15)
assertEqual(STRINGS.length, 6, '6 guitar strings');
assertEqual(getMidiAt(6, 0), 40, 'String 6 open E2 = MIDI 40');
assertEqual(getMidiAt(5, 0), 45, 'String 5 open A2 = MIDI 45');
assertEqual(getMidiAt(4, 0), 50, 'String 4 open D3 = MIDI 50');
assertEqual(getMidiAt(3, 0), 55, 'String 3 open G3 = MIDI 55');
assertEqual(getMidiAt(2, 0), 59, 'String 2 open B3 = MIDI 59');
assertEqual(getMidiAt(1, 0), 64, 'String 1 open E4 = MIDI 64');

assertEqual(formatNoteWithOctave(getMidiAt(6, 0)), 'E2', 'E2 formatting');
assertEqual(formatNoteWithOctave(getMidiAt(4, 5)), 'G3', 'String 4 Fret 5 is G3');
assertEqual(formatNoteWithOctave(getMidiAt(3, 8), 'flats'), 'Eb4', 'String 3 Fret 8 flats is Eb4');
assertEqual(formatNoteWithOctave(getMidiAt(3, 8), 'sharps'), 'D#4', 'String 3 Fret 8 sharps is D#4');

for (const s of STRINGS) {
  for (let f = 0; f <= 15; f++) {
    const pc = getPitchClassAt(s.num, f);
    assert(pc >= 0 && pc <= 11, `Valid pc at string ${s.num} fret ${f}`);
  }
  assertEqual(
    getPitchClassAt(s.num, 12),
    getPitchClassAt(s.num, 0),
    `12th fret matches open string ${s.num}`
  );
}

const gPositions = getAllPositionsForPitchClass(7, { minFret: 0, maxFret: 12 });
assert(gPositions.length >= 6, 'At least 6 G positions in frets 0..12');

// 2. Chord tone spelling
const cm7b5 = CHORD_QUALITIES.min7b5.intervals.map((semi, i) =>
  spellChordTone(0, semi, CHORD_QUALITIES.min7b5.steps[i], 'flats')
);
assertEqual(cm7b5, ['C', 'Eb', 'Gb', 'Bb'], 'Cm7b5 spelling');

const bbmaj7 = CHORD_QUALITIES.maj7.intervals.map((semi, i) =>
  spellChordTone(10, semi, CHORD_QUALITIES.maj7.steps[i], 'flats')
);
assertEqual(bbmaj7, ['Bb', 'D', 'F', 'A'], 'Bbmaj7 spelling');

const fSharpMin7 = CHORD_QUALITIES.min7.intervals.map((semi, i) =>
  spellChordTone(6, semi, CHORD_QUALITIES.min7.steps[i], 'sharps')
);
assertEqual(fSharpMin7, ['F#', 'A', 'C#', 'E'], 'F#m7 spelling');

// 3. Exhaustive check: 12 keys x all qualities x all string sets x all inversions
let totalVoicingCombos = 0;
const over15Reports = [];

for (const [familyId, family] of Object.entries(VOICING_FAMILIES)) {
  for (const qualityId of family.qualities) {
    const quality = CHORD_QUALITIES[qualityId];
    for (const stringSet of family.stringSets) {
      for (const inv of family.inversions) {
        for (let rootPc = 0; rootPc < 12; rootPc++) {
          totalVoicingCombos++;
          const positions = solveVoicingPositions({
            familyId,
            qualityId,
            rootPc,
            stringSetId: stringSet.id,
            inversionIdx: inv.idx,
            notation: 'flats',
            maxFret: 15,
          });

          assert(
            positions.length >= 1,
            `At least 1 voicing for ${familyId} ${formatNoteName(rootPc)} ${qualityId} on ${stringSet.id} inv ${inv.label}`
          );

          const primary = solvePrimaryVoicing({
            familyId,
            qualityId,
            rootPc,
            stringSetId: stringSet.id,
            inversionIdx: inv.idx,
            notation: 'flats',
            maxFret: 15,
          });
          assert(primary !== null, `Primary voicing exists for ${familyId} ${rootPc} ${qualityId}`);

          for (const pos of positions) {
            if (pos.maxFret > 15) {
              over15Reports.push(
                `${familyId} ${pos.chordSymbol} ${stringSet.id} ${inv.label} maxFret=${pos.maxFret}`
              );
            }
            assert(pos.span <= 4, `Span <= 4 for ${pos.id} (got ${pos.span})`);

            // Strictly ascending pitch from bass to treble
            for (let k = 1; k < pos.notes.length; k++) {
              assert(
                pos.notes[k].midi > pos.notes[k - 1].midi,
                `Ascending MIDI in ${pos.id}: ${pos.notes[k - 1].midi} -> ${pos.notes[k].midi}`
              );
            }

            // Every note belongs to expected chord pitch classes
            const expectedPcs = new Set(quality.intervals.map((i) => (rootPc + i) % 12));
            for (const note of pos.notes) {
              assert(
                expectedPcs.has(note.pc),
                `Note pc ${note.pc} valid in ${pos.id}`
              );
            }

            // Exact inversion order for algorithmic families
            if (familyId !== 'caged') {
              const expectedOrder = familyId === 'shell' ? stringSet.order : inv.order;
              assertEqual(
                pos.notes.length,
                expectedOrder.length,
                `Note count matches order in ${pos.id}`
              );
              for (let k = 0; k < expectedOrder.length; k++) {
                const expectedToneIdx = expectedOrder[k];
                const expectedPc = (rootPc + quality.intervals[expectedToneIdx]) % 12;
                assertEqual(
                  pos.notes[k].pc,
                  expectedPc,
                  `Tone ${k} pc in ${pos.id}`
                );
              }
            }
          }
        }
      }
    }
  }
}

// 4. Voice-leading test: Dm7 -> G7 -> Cmaj7 Drop 2 on 4-3-2-1 and 5-4-3-2
for (const stringSetId of ['4-3-2-1', '5-4-3-2']) {
  const startInv = stringSetId === '4-3-2-1' ? 2 : 0;
  const dm7 = solveVoicingPositions({
    familyId: 'drop2',
    qualityId: 'min7',
    rootPc: 2,
    stringSetId,
    inversionIdx: startInv,
    notation: 'flats',
    maxFret: 15,
  }).find((v) => v.minFret >= 3 && v.maxFret <= 10);

  assert(Boolean(dm7), `Found mid-neck Dm7 Drop 2 on ${stringSetId}`);

  const step1 = findNearestVoicing(dm7, {
    familyId: 'drop2',
    qualityId: 'dom7',
    rootPc: 7,
    stringSetId,
    notation: 'flats',
  });
  assert(Boolean(step1.voicing), `Found nearest G7 on ${stringSetId}`);

  const avgDelta1 =
    step1.movements.reduce((s, m) => s + Math.abs(m.delta ?? 0), 0) / step1.movements.length;
  assert(
    avgDelta1 <= 1.5,
    `Dm7 -> G7 avg fret delta <= 1.5 on ${stringSetId} (got ${avgDelta1})`
  );

  const step2 = findNearestVoicing(step1.voicing, {
    familyId: 'drop2',
    qualityId: 'maj7',
    rootPc: 0,
    stringSetId,
    notation: 'flats',
  });
  assert(Boolean(step2.voicing), `Found nearest Cmaj7 on ${stringSetId}`);

  const avgDelta2 =
    step2.movements.reduce((s, m) => s + Math.abs(m.delta ?? 0), 0) / step2.movements.length;
  assert(
    avgDelta2 <= 1.5,
    `G7 -> Cmaj7 avg fret delta <= 1.5 on ${stringSetId} (got ${avgDelta2})`
  );
}

// 5. Progressions & quality fallback across all families
for (const [progId, prog] of Object.entries(PROGRESSIONS)) {
  const chords = prog.getChords(5, 'dom7');
  assert(chords.length >= 3, `Progression ${progId} has chords`);
  for (const familyId of Object.keys(VOICING_FAMILIES)) {
    for (const c of chords) {
      const mappedQ = mapQualityForFamily(c.qualityId, familyId);
      const v = solvePrimaryVoicing({
        familyId,
        qualityId: mappedQ,
        rootPc: c.rootPc,
        stringSetId: VOICING_FAMILIES[familyId].stringSets[0].id,
        inversionIdx: 0,
      });
      assert(v !== null, `${progId} chord ${c.rootPc}:${c.qualityId} solves in ${familyId}`);
    }
  }
}

// 6. Pentatonic boxes (12 keys x minor/major x 5 boxes)
for (const mode of ['minor', 'major']) {
  for (let keyPc = 0; keyPc < 12; keyPc++) {
    for (let boxIdx = 1; boxIdx <= 5; boxIdx++) {
      const pent = getPentatonicPositions({ keyPc, mode, boxIdx, maxFret: 15 });
      assertEqual(
        pent.positions.length,
        12,
        `Pentatonic ${mode} key ${keyPc} box ${boxIdx} yields 12 notes (2/string)`
      );
      assert(
        pent.windowRange[0] >= 0 && pent.windowRange[1] <= 15,
        `Pentatonic box ${boxIdx} fits in 0..15`
      );
    }
  }
}

// 7. Pentatonic + chord tone overlay (G7 over A minor pentatonic highlights B & F outside)
const g7Overlay = analyzePentatonicChordOverlay({
  keyPc: 9,
  mode: 'minor',
  boxIdx: 1,
  chordRootPc: 7,
  chordQualityId: 'dom7',
  notation: 'flats',
});
const outsideDegrees = g7Overlay.outsideSpecs.map((s) => s.degree).sort();
assertEqual(outsideDegrees, ['3', 'b7'], 'G7 outside A minor pentatonic = 3 (B) and b7 (F)');

// 8. Guide-tone lines across ii-V-I and Autumn Leaves on 4-3 and 3-2
for (const pair of ['4-3', '3-2']) {
  const iiVI = PROGRESSIONS['ii-V-I-maj'].getChords(0);
  const lines = solveGuideToneLines({ chords: iiVI, stringPair: pair, notation: 'flats' });
  assertEqual(lines.length, 3, `Guide-tone ii-V-I solved 3 chords on ${pair}`);
  for (let i = 1; i < lines.length; i++) {
    const avgD =
      lines[i].movements.reduce((s, m) => s + Math.abs(m.delta), 0) / lines[i].movements.length;
    assert(avgD <= 1.2, `Guide-tone voice-leading delta <= 1.2 on ${pair} (got ${avgD})`);
  }

  const autumn = PROGRESSIONS['autumn-leaves'].getChords();
  const autLines = solveGuideToneLines({ chords: autumn, stringPair: pair, notation: 'flats' });
  assertEqual(autLines.length, 7, `Guide-tone Autumn Leaves solved 7 chords on ${pair}`);
}

// 9. Cross-string interval sprint targets (strings 6..3, frets 2..11, all 8 intervals)
for (const rootString of [6, 5, 4, 3]) {
  for (let rootFret = 2; rootFret <= 11; rootFret++) {
    for (const spec of INTERVAL_SPECS) {
      const res = solveIntervalTargets({ rootString, rootFret, intervalId: spec.id });
      assert(
        res.targets.length >= 1,
        `Interval ${spec.id} from str ${rootString} fr ${rootFret} has target`
      );
      for (const t of res.targets) {
        assertEqual(
          t.midi - res.rootMidi,
          spec.semitones,
          `Interval ${spec.id} semitone match`
        );
        assertEqual(
          t.crossesGBWarp,
          rootString >= 3 && t.stringNum <= 2,
          `G->B warp flag accurate`
        );
      }
    }
  }
}

// 10. Position-lock window solver
const iiVIWindow = solveProgressionInWindow({
  chords: PROGRESSIONS['ii-V-I-maj'].getChords(0),
  familyId: 'triads',
  minFret: 5,
  maxFret: 8,
});
assertEqual(iiVIWindow.length, 3, 'Position-lock triads solved ii-V-I in frets 5-8');
const drop2Window = solveVoicingsInWindow({
  familyId: 'drop2',
  qualityId: 'maj7',
  rootPc: 5,
  minFret: 7,
  maxFret: 10,
});
assert(drop2Window.length >= 1, 'Fmaj7 Drop 2 fits near frets 7-10');

// 11. Chord chart parser & presets
assertEqual(parseChordSymbol('Dm7')?.qualityId, 'min7', 'Parse Dm7');
assertEqual(parseChordSymbol('G7b9')?.qualityId, 'dom7', 'Parse G7b9');
assertEqual(parseChordSymbol('BbΔ7')?.rootPc, 10, 'Parse BbΔ7 root');
assertEqual(parseChordSymbol('BbΔ7')?.qualityId, 'maj7', 'Parse BbΔ7 quality');
assertEqual(parseChordSymbol('F#m7b5')?.rootPc, 6, 'Parse F#m7b5 root');
assertEqual(parseChordSymbol('Aø7')?.qualityId, 'min7b5', 'Parse Aø7');
assertEqual(parseChordSymbol('B°7')?.qualityId, 'dim7', 'Parse B°7');
assertEqual(parseChordSymbol('invalid_xyz'), null, 'Reject invalid chord symbol');

const repeatedChart = parseChordChart('| Cm7 | % | Fm7 | G7b9 |');
assertEqual(repeatedChart.chords.length, 4, 'Chart % repeat works');
assertEqual(repeatedChart.errors.length, 0, 'Chart has 0 parse errors');

for (const preset of CHART_PRESETS) {
  const res = parseChordChart(preset.chart);
  assert(res.chords.length >= 4 && res.errors.length === 0, `Preset ${preset.id} parses cleanly`);
}

// 12. YIN pitch detector on synthetic guitar sine waves (E2..E5)
const guitarTestPitches = [
  { midi: 40, freq: 82.41 },
  { midi: 45, freq: 110.0 },
  { midi: 50, freq: 146.83 },
  { midi: 55, freq: 196.0 },
  { midi: 59, freq: 246.94 },
  { midi: 64, freq: 329.63 },
  { midi: 69, freq: 440.0 },
  { midi: 76, freq: 659.25 },
];
const sr = 44100;
for (const tp of guitarTestPitches) {
  const buf = new Float32Array(4096);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = 0.4 * Math.sin((2 * Math.PI * tp.freq * i) / sr);
  }
  const detected = detectPitchYin(buf, sr);
  assert(detected !== null, `YIN detects ${tp.freq} Hz`);
  assertEqual(detected.midi, tp.midi, `YIN MIDI matches ${tp.midi}`);
  assert(Math.abs(detected.cents) <= 15, `YIN cents within ±15 (got ${detected.cents})`);
}
assertEqual(detectPitchYin(new Float32Array(4096), sr), null, 'YIN ignores silence');

// 13. Duolingo-style Curriculum & Quiz Generator
assertEqual(CURRICULUM_UNITS.length, 5, '5 curriculum units');
const allLessons = getAllLessons();
assertEqual(allLessons.length, 15, '15 structured lessons across units');
const uniqueLessonIds = new Set(allLessons.map((l) => l.id));
assertEqual(uniqueLessonIds.size, 15, 'All lesson IDs unique');

for (const lesson of allLessons) {
  for (const notation of ['flats', 'sharps']) {
    const quiz = generateLessonQuiz(lesson.id, {
      notation,
      seed: `test-${lesson.id}-${notation}`,
    });
    assertEqual(
      quiz.questions.length,
      lesson.steps.length,
      `Lesson ${lesson.id} (${notation}) generates exact step count`
    );

    for (const q of quiz.questions) {
      if (q.type === 'identify-note') {
        assert(q.fret >= 0 && q.fret <= 15, `${q.id} fret in 0..15`);
        assert(q.stringNum >= 1 && q.stringNum <= 6, `${q.id} valid string`);
      } else if (q.type === 'find-note') {
        assert(q.validPositions.length >= 1, `${q.id} has find target`);
        for (const p of q.validPositions) {
          assertEqual(p.pc, q.pc, `${q.id} find target pc matches`);
        }
      } else if (q.type === 'find-interval') {
        assert(q.targets.length >= 1, `${q.id} has interval target`);
        if (lesson.id === 'u2-gb-warp') {
          assert(
            q.targets.every((t) => t.crossesGBWarp),
            `${q.id} strictly tests G->B warp`
          );
        }
      } else if (q.type === 'identify-chord') {
        assertEqual(q.options.length, 4, `${q.id} has 4 chord options`);
        assertEqual(
          q.options.filter((o) => o.isCorrect).length,
          1,
          `${q.id} has exactly 1 correct chord option`
        );
        const symbols = new Set(
          q.options.map((o) => `${o.rootPc}:${o.qualityId}`)
        );
        assertEqual(symbols.size, 4, `${q.id} chord options strictly unique`);
      } else if (q.type === 'identify-inversion') {
        assert(q.options.length >= 3, `${q.id} has inversion options`);
        assertEqual(
          q.options.filter((o) => o.isCorrect).length,
          1,
          `${q.id} has exactly 1 correct inversion`
        );
      } else if (q.type === 'build-chord') {
        assert(q.validVoicings.length >= 1, `${q.id} has build target voicing`);
        const exactPins = {};
        for (const n of q.voicing.notes) {
          exactPins[n.stringNum] = n.fret;
        }
        assert(checkBuiltChordAnswer(q, exactPins), `${q.id} accepts exact built voicing`);
        const wrongPins = { ...exactPins };
        const firstStr = q.requiredStrings[0];
        wrongPins[firstStr] = wrongPins[firstStr] === 15 ? 14 : wrongPins[firstStr] + 1;
        assert(!checkBuiltChordAnswer(q, wrongPins), `${q.id} rejects shifted wrong voicing`);
      } else if (q.type === 'target-tone') {
        if (q.subtype === 'guide-tone') {
          assert(
            q.movingToNote.fret !== q.movingFromNote.fret,
            `${q.id} guide tone actually resolves`
          );
        } else {
          assert(q.validPositions.length >= 1, `${q.id} has pentatonic outside target`);
        }
      }
    }
  }
}

// 14. Deterministic Daily Challenge Builder
const dailyA = buildDailyChallenge({ dateKey: '2026-11-29', notation: 'flats' });
const dailyB = buildDailyChallenge({ dateKey: '2026-11-29', notation: 'flats' });
const dailyNext = buildDailyChallenge({ dateKey: '2026-11-30', notation: 'flats' });
assertEqual(dailyA.questions.length, 8, 'Daily mix has 8 questions');
assertEqual(
  dailyA.questions.map((q) => q.type),
  dailyB.questions.map((q) => q.type),
  'Daily mix deterministic for same date'
);
assert(
  new Set(dailyA.questions.map((q) => q.type)).size >= 4,
  'Daily mix covers at least 4 distinct question types'
);
assert(
  JSON.stringify(dailyA.questions.map((q) => q.pc ?? q.rootPc ?? q.keyPc)) !==
    JSON.stringify(dailyNext.questions.map((q) => q.pc ?? q.rootPc ?? q.keyPc)),
  'Daily mix rotates on subsequent calendar date'
);

// 15. Daily XP, Goal & Streak Persistence
resetDailyProgress();
const d1 = getLocalDateKey(new Date(2026, 10, 25)); // 2026-11-25
const d2 = shiftDateKey(d1, 1); // 2026-11-26
const d4 = shiftDateKey(d1, 3); // 2026-11-28 (skipped d3)

setDailyGoalXp(50);
let res = recordDailySession({
  lessonId: 'u1-d-string',
  xpEarned: 20,
  accuracyPct: 100,
  todayKey: d1,
});
assertEqual(res.status.effectiveStreak, 1, 'Day 1 starts streak at 1');
assertEqual(res.status.todayXp, 20, 'Day 1 XP = 20');
assertEqual(res.status.dailyGoalMet, false, '20/50 XP not yet met');
assertEqual(
  getNextRecommendedLesson(res.progress.completedLessons).id,
  'u1-g-string',
  'Next recommended lesson advances after completing lesson 1'
);

res = recordDailySession({
  isDailyQuiz: true,
  xpEarned: 30,
  accuracyPct: 90,
  todayKey: d1,
});
assertEqual(res.streakIncremented, false, 'Same-day second session does not double-increment streak');
assertEqual(res.status.effectiveStreak, 1, 'Streak remains 1 on Day 1');
assertEqual(res.status.todayXp, 50, 'Day 1 XP reaches 50');
assertEqual(res.goalJustMet, true, 'Goal met trigger fires cleanly');
assertEqual(res.status.dailyQuizDoneToday, true, 'Daily quiz recorded for Day 1');

res = recordDailySession({
  lessonId: 'u1-g-string',
  xpEarned: 25,
  accuracyPct: 86,
  todayKey: d2,
});
assertEqual(res.streakIncremented, true, 'Consecutive day increments streak');
assertEqual(res.status.effectiveStreak, 2, 'Streak is 2 on Day 2');

const skippedStatus = getDailyStatus(res.progress, d4);
assertEqual(skippedStatus.effectiveStreak, 0, 'Skipped day resets active streak readout');
assertEqual(skippedStatus.bestStreakDays, 2, 'Best streak remains preserved');

res = recordDailySession({
  lessonId: 'u1-b-string',
  xpEarned: 25,
  accuracyPct: 100,
  todayKey: d4,
});
assertEqual(res.status.effectiveStreak, 1, 'Practicing after gap restarts streak at 1');
assertEqual(res.status.bestStreakDays, 2, 'Best streak still 2');

resetDailyProgress();
assertEqual(getDailyStatus().progress.xp, 0, 'resetDailyProgress zeroes XP cleanly');

print(
  `THEORY TESTS PASSED: ${passed} assertions across ${totalVoicingCombos} voicing combos. Over-15 fallbacks: ${over15Reports.length}`
);
if (over15Reports.length > 0) {
  print(`Fallback details:\n${over15Reports.join('\n')}`);
}
