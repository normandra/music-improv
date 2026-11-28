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
  solveVoicingPositions,
} from '../src/theory/chords.js';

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

print(
  `THEORY TESTS PASSED: ${passed} assertions across ${totalVoicingCombos} voicing combos. Over-15 fallbacks: ${over15Reports.length}`
);
if (over15Reports.length > 0) {
  print(`Fallback details:\n${over15Reports.join('\n')}`);
}
