/**
 * Pentatonic box geometry, pentatonic-to-chord-tone overlay analyzer,
 * 2-note guide-tone line voice-leading solver, and cross-string interval solver.
 * Zero DOM dependencies.
 */

import {
  getKeySpec,
  getMidiAt,
  getPitchClassAt,
  getStringInfo,
  normalizePc,
  spellChordTone,
} from './music.js';
import { CHORD_QUALITIES } from './chords.js';

const MINOR_PENT_INTERVALS = [0, 3, 5, 7, 10];
const MAJOR_PENT_INTERVALS = [0, 2, 4, 7, 9];

export const PENTATONIC_BOXES = [
  { id: 0, label: 'Full Neck', shortLabel: 'Full' },
  { id: 1, label: 'Box 1 (E-shape)', shortLabel: 'Box 1', degOffset: 0, minRel: 0, maxRel: 3 },
  { id: 2, label: 'Box 2 (D-shape)', shortLabel: 'Box 2', degOffset: 3, minRel: -1, maxRel: 2 },
  { id: 3, label: 'Box 3 (C-shape)', shortLabel: 'Box 3', degOffset: 5, minRel: -1, maxRel: 3 },
  { id: 4, label: 'Box 4 (A-shape)', shortLabel: 'Box 4', degOffset: 7, minRel: 0, maxRel: 3 },
  { id: 5, label: 'Box 5 (G-shape)', shortLabel: 'Box 5', degOffset: 10, minRel: -1, maxRel: 2 },
];

export function getPentatonicWindow({ keyPc, mode = 'minor', boxIdx = 1, maxFret = 15 }) {
  if (!boxIdx || boxIdx === 0) {
    return [0, maxFret];
  }
  const box = PENTATONIC_BOXES.find((b) => b.id === Number(boxIdx)) || PENTATONIC_BOXES[1];
  const minorRootPc = mode === 'major' ? normalizePc(keyPc + 9) : normalizePc(keyPc);
  const str6AnchorPc = normalizePc(minorRootPc + box.degOffset);
  const baseFret = normalizePc(str6AnchorPc - getStringInfo(6).openMidi % 12);

  const candidates = [baseFret, baseFret + 12, baseFret - 12].map((anchor) => [
    anchor + box.minRel,
    anchor + box.maxRel,
  ]);

  const valid = candidates.filter(([lo, hi]) => lo >= 0 && hi <= maxFret);
  if (valid.length > 0) {
    // Prefer comfortable mid-neck position around frets 2..12 when multiple octaves fit
    valid.sort((a, b) => Math.abs((a[0] + a[1]) / 2 - 6.5) - Math.abs((b[0] + b[1]) / 2 - 6.5));
    return valid[0];
  }

  return [Math.max(0, baseFret + box.minRel), Math.min(maxFret, baseFret + box.maxRel)];
}

export function getPentatonicPositions({
  keyPc,
  mode = 'minor',
  boxIdx = 0,
  notation = 'flats',
  maxFret = 15,
}) {
  const normRoot = normalizePc(keyPc);
  const intervals = mode === 'major' ? MAJOR_PENT_INTERVALS : MINOR_PENT_INTERVALS;
  const scalePcs = new Set(intervals.map((i) => normalizePc(normRoot + i)));
  const windowRange = getPentatonicWindow({ keyPc: normRoot, mode, boxIdx, maxFret });
  const [minF, maxF] = windowRange;

  const positions = [];
  for (let sNum = 1; sNum <= 6; sNum++) {
    for (let fret = minF; fret <= maxF; fret++) {
      const pc = getPitchClassAt(sNum, fret);
      if (!scalePcs.has(pc)) continue;
      positions.push({
        stringNum: sNum,
        fret,
        midi: getMidiAt(sNum, fret),
        pc,
        noteName: formatScaleToneName(pc, normRoot, notation),
        isRoot: pc === normRoot,
      });
    }
  }

  return {
    positions,
    windowRange: boxIdx === 0 ? null : windowRange,
    scalePcs,
  };
}

function formatScaleToneName(pc, rootPc, notation) {
  const spec = getKeySpec(rootPc, notation);
  const semi = normalizePc(pc - spec.pc);
  const stepMap = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 7: 4, 9: 5, 10: 6 };
  const step = stepMap[semi];
  if (step === undefined) return getKeySpec(pc, notation).name;
  return spellChordTone(spec, semi, step, notation);
}

/**
 * Overlay a chord's guide tones & extensions onto a pentatonic box,
 * highlighting which chord tones already live inside the box vs "outside" target notes.
 */
export function analyzePentatonicChordOverlay({
  keyPc,
  mode = 'minor',
  boxIdx = 1,
  chordRootPc,
  chordQualityId,
  showExtensions = false,
  notation = 'flats',
  maxFret = 15,
}) {
  const pent = getPentatonicPositions({ keyPc, mode, boxIdx, notation, maxFret });
  const [winMin, winMax] = pent.windowRange || [0, maxFret];
  const searchMin = boxIdx === 0 ? 0 : Math.max(0, winMin - 1);
  const searchMax = boxIdx === 0 ? maxFret : Math.min(maxFret, winMax + 1);

  const quality = CHORD_QUALITIES[chordQualityId] || CHORD_QUALITIES.maj7;
  const chordRootKey = getKeySpec(chordRootPc, notation);

  const toneSpecs = quality.intervals.map((semi, idx) => ({
    semi,
    degree: quality.degrees[idx],
    step: quality.steps[idx],
    role: quality.roles[idx],
    pc: normalizePc(chordRootKey.pc + semi),
    isExtension: false,
  }));

  if (showExtensions && quality.group === 'seventh') {
    toneSpecs.push({
      semi: 2,
      degree: '9',
      step: 1,
      role: 'fifth',
      pc: normalizePc(chordRootKey.pc + 2),
      isExtension: true,
    });
    if (quality.id !== 'min7b5' && quality.id !== 'dim7') {
      toneSpecs.push({
        semi: 9,
        degree: '13',
        step: 5,
        role: 'seventh',
        pc: normalizePc(chordRootKey.pc + 9),
        isExtension: true,
      });
    }
  }

  const byPc = new Map();
  for (const spec of toneSpecs) {
    if (!byPc.has(spec.pc)) {
      byPc.set(spec.pc, {
        ...spec,
        noteName: spellChordTone(chordRootKey, spec.semi, spec.step, notation),
        inPentatonic: pent.scalePcs.has(spec.pc),
      });
    }
  }

  const chordTones = [];
  for (let sNum = 1; sNum <= 6; sNum++) {
    for (let fret = searchMin; fret <= searchMax; fret++) {
      const pc = getPitchClassAt(sNum, fret);
      const spec = byPc.get(pc);
      if (!spec) continue;
      chordTones.push({
        stringNum: sNum,
        fret,
        midi: getMidiAt(sNum, fret),
        pc,
        noteName: spec.noteName,
        degree: spec.degree,
        role: spec.role,
        inPentatonic: spec.inPentatonic,
        isExtension: spec.isExtension,
      });
    }
  }

  const outsideSpecs = [...byPc.values()].filter((t) => !t.inPentatonic && !t.isExtension);
  const chordSymbol = `${chordRootKey.name}${quality.symbol}`;
  const scaleLabel = `${getKeySpec(keyPc, notation).name} ${mode === 'major' ? 'Maj' : 'Min'} Pent`;

  let tip = `All ${chordSymbol} tones fit inside ${scaleLabel}.`;
  if (outsideSpecs.length > 0) {
    const listed = outsideSpecs.map((t) => `${t.noteName} (${t.degree})`).join(' & ');
    tip = `Outside ${scaleLabel}: target ${listed} for ${chordSymbol}`;
  }

  return {
    chordSymbol,
    scaleLabel,
    pentatonicPositions: pent.positions,
    windowRange: pent.windowRange,
    chordTones,
    outsideSpecs,
    tip,
  };
}

/**
 * Solve smooth 2-note guide-tone (3rd & 7th) voice-leading across string pairs 4-3 or 3-2.
 */
export function solveGuideToneLines({
  chords,
  stringPair = '4-3',
  startOption = 0,
  notation = 'flats',
  maxFret = 15,
}) {
  if (!chords || chords.length === 0) return [];
  const [lowStr, highStr] = stringPair === '3-2' ? [3, 2] : [4, 3];
  const lowOpen = getStringInfo(lowStr).openMidi;
  const highOpen = getStringInfo(highStr).openMidi;

  function buildDyadsForChord(chord) {
    const q = CHORD_QUALITIES[chord.qualityId] || CHORD_QUALITIES.maj7;
    const rootKey = getKeySpec(chord.rootPc, notation);
    const guideIndices = q.intervals.length >= 4 ? [1, 3] : [1, 2];

    const tA = {
      idx: guideIndices[0],
      pc: normalizePc(rootKey.pc + q.intervals[guideIndices[0]]),
      degree: q.degrees[guideIndices[0]],
      role: q.roles[guideIndices[0]],
      noteName: spellChordTone(rootKey, q.intervals[guideIndices[0]], q.steps[guideIndices[0]], notation),
    };
    const tB = {
      idx: guideIndices[1],
      pc: normalizePc(rootKey.pc + q.intervals[guideIndices[1]]),
      degree: q.degrees[guideIndices[1]],
      role: q.roles[guideIndices[1]],
      noteName: spellChordTone(rootKey, q.intervals[guideIndices[1]], q.steps[guideIndices[1]], notation),
    };

    const dyads = [];
    for (const [lowTone, highTone] of [
      [tA, tB],
      [tB, tA],
    ]) {
      for (let f1 = 0; f1 <= maxFret; f1++) {
        const m1 = lowOpen + f1;
        if (normalizePc(m1) !== lowTone.pc) continue;

        // Smallest pitch on highStr strictly above m1 matching highTone.pc
        const minM2 = m1 + 1;
        const delta = normalizePc(highTone.pc - normalizePc(minM2));
        const m2 = minM2 + delta;
        const f2 = m2 - highOpen;
        if (f2 < 0 || f2 > maxFret || Math.abs(f2 - f1) > 3) continue;

        dyads.push({
          notes: [
            {
              stringNum: lowStr,
              fret: f1,
              midi: m1,
              pc: lowTone.pc,
              noteName: lowTone.noteName,
              degree: lowTone.degree,
              role: lowTone.role,
            },
            {
              stringNum: highStr,
              fret: f2,
              midi: m2,
              pc: highTone.pc,
              noteName: highTone.noteName,
              degree: highTone.degree,
              role: highTone.role,
            },
          ],
          avgFret: (f1 + f2) / 2,
          minFret: Math.min(f1, f2),
          maxFret: Math.max(f1, f2),
        });
      }
    }

    return {
      chordSymbol: `${rootKey.name}${q.symbol}`,
      dyads: dyads.sort((a, b) => a.avgFret - b.avgFret),
    };
  }

  const firstSpec = buildDyadsForChord(chords[0]);
  const midFirst = firstSpec.dyads.filter((d) => d.minFret >= 2 && d.maxFret <= 11);
  const startPool = midFirst.length > 0 ? midFirst : firstSpec.dyads;
  if (startPool.length === 0) return [];

  const firstDyad = startPool[startOption % startPool.length];
  const result = [
    {
      chord: chords[0],
      chordSymbol: firstSpec.chordSymbol,
      notes: firstDyad.notes,
      movements: [],
    },
  ];

  let prev = firstDyad;
  for (let i = 1; i < chords.length; i++) {
    const spec = buildDyadsForChord(chords[i]);
    if (spec.dyads.length === 0) continue;

    let best = spec.dyads[0];
    let bestScore = Infinity;
    for (const cand of spec.dyads) {
      const d1 = Math.abs(cand.notes[0].fret - prev.notes[0].fret);
      const d2 = Math.abs(cand.notes[1].fret - prev.notes[1].fret);
      const rangeBias =
        (cand.maxFret > 12 ? 0.4 : 0) +
        (cand.minFret === 0 ? 0.2 : 0) +
        Math.abs(cand.avgFret - 6.5) * 0.02;
      const score = d1 + d2 + rangeBias;
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    const movements = best.notes.map((n, idx) => {
      const p = prev.notes[idx];
      const delta = n.fret - p.fret;
      return {
        stringNum: n.stringNum,
        fromFret: p.fret,
        toFret: n.fret,
        delta,
        label: delta === 0 ? 'common' : delta > 0 ? `+${delta}` : `${delta}`,
      };
    });

    result.push({
      chord: chords[i],
      chordSymbol: spec.chordSymbol,
      notes: best.notes,
      movements,
    });
    prev = best;
  }

  return result;
}

export const INTERVAL_SPECS = [
  { id: 'b3', label: 'Minor 3rd (b3)', shortLabel: 'b3', semitones: 3, step: 2, role: 'third' },
  { id: '3', label: 'Major 3rd (3)', shortLabel: '3', semitones: 4, step: 2, role: 'third' },
  { id: '4', label: 'Perfect 4th (4)', shortLabel: '4', semitones: 5, step: 3, role: 'fifth' },
  { id: 'b5', label: 'Tritone (b5)', shortLabel: 'b5', semitones: 6, step: 4, role: 'fifth' },
  { id: '5', label: 'Perfect 5th (5)', shortLabel: '5', semitones: 7, step: 4, role: 'fifth' },
  { id: 'b7', label: 'Minor 7th (b7)', shortLabel: 'b7', semitones: 10, step: 6, role: 'seventh' },
  { id: '7', label: 'Major 7th (7)', shortLabel: '7', semitones: 11, step: 6, role: 'seventh' },
  { id: '8ve', label: 'Octave (8ve)', shortLabel: '8ve', semitones: 12, step: 0, role: 'root' },
];

export function solveIntervalTargets({
  rootString,
  rootFret,
  intervalId,
  notation = 'flats',
  maxFret = 15,
}) {
  const spec = INTERVAL_SPECS.find((i) => i.id === intervalId) || INTERVAL_SPECS[0];
  const rootMidi = getMidiAt(rootString, rootFret);
  const rootPc = normalizePc(rootMidi);
  const rootKey = getKeySpec(rootPc, notation);
  const targetMidi = rootMidi + spec.semitones;
  const targetPc = normalizePc(targetMidi);
  const targetName = spellChordTone(rootKey, spec.semitones, spec.step, notation);

  const candidateStrings = [rootString - 1, rootString - 2].filter((s) => s >= 1);
  const targets = [];

  for (const sNum of candidateStrings) {
    const fret = targetMidi - getStringInfo(sNum).openMidi;
    if (fret < 0 || fret > maxFret) continue;
    const fretDelta = fret - rootFret;
    if (fretDelta < -4 || fretDelta > 4) continue;

    targets.push({
      stringNum: sNum,
      fret,
      midi: targetMidi,
      pc: targetPc,
      noteName: targetName,
      degree: spec.shortLabel,
      role: spec.role,
      fretDelta,
      crossesGBWarp: rootString >= 3 && sNum <= 2,
    });
  }

  // Fallback to same string if no adjacent upper string fits in 0..maxFret
  if (targets.length === 0) {
    const sameFret = targetMidi - getStringInfo(rootString).openMidi;
    if (sameFret >= 0 && sameFret <= maxFret) {
      targets.push({
        stringNum: rootString,
        fret: sameFret,
        midi: targetMidi,
        pc: targetPc,
        noteName: targetName,
        degree: spec.shortLabel,
        role: spec.role,
        fretDelta: sameFret - rootFret,
        crossesGBWarp: false,
      });
    }
  }

  return {
    spec,
    rootString,
    rootFret,
    rootMidi,
    rootPc,
    rootName: rootKey.name,
    targetMidi,
    targetPc,
    targetName,
    targets,
  };
}
