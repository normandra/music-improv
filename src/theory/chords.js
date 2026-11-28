/**
 * Chord definitions, voicing families (Triads, Drop 2, Drop 3, Shell, CAGED),
 * voice-leading solver, and standard jazz progression presets.
 * Zero DOM dependencies.
 */

import {
  getKeySpec,
  getMidiAt,
  getStringInfo,
  normalizePc,
  spellChordTone,
} from './music.js';

export const CHORD_QUALITIES = {
  maj: {
    id: 'maj',
    name: 'Major',
    symbol: '',
    intervals: [0, 4, 7],
    degrees: ['R', '3', '5'],
    steps: [0, 2, 4],
    roles: ['root', 'third', 'fifth'],
    group: 'triad',
  },
  min: {
    id: 'min',
    name: 'Minor',
    symbol: 'm',
    intervals: [0, 3, 7],
    degrees: ['R', 'b3', '5'],
    steps: [0, 2, 4],
    roles: ['root', 'third', 'fifth'],
    group: 'triad',
  },
  dim: {
    id: 'dim',
    name: 'Diminished',
    symbol: 'dim',
    intervals: [0, 3, 6],
    degrees: ['R', 'b3', 'b5'],
    steps: [0, 2, 4],
    roles: ['root', 'third', 'fifth'],
    group: 'triad',
  },
  aug: {
    id: 'aug',
    name: 'Augmented',
    symbol: 'aug',
    intervals: [0, 4, 8],
    degrees: ['R', '3', '#5'],
    steps: [0, 2, 4],
    roles: ['root', 'third', 'fifth'],
    group: 'triad',
  },
  maj7: {
    id: 'maj7',
    name: 'Major 7',
    symbol: 'maj7',
    intervals: [0, 4, 7, 11],
    degrees: ['R', '3', '5', '7'],
    steps: [0, 2, 4, 6],
    roles: ['root', 'third', 'fifth', 'seventh'],
    group: 'seventh',
  },
  dom7: {
    id: 'dom7',
    name: 'Dominant 7',
    symbol: '7',
    intervals: [0, 4, 7, 10],
    degrees: ['R', '3', '5', 'b7'],
    steps: [0, 2, 4, 6],
    roles: ['root', 'third', 'fifth', 'seventh'],
    group: 'seventh',
  },
  min7: {
    id: 'min7',
    name: 'Minor 7',
    symbol: 'm7',
    intervals: [0, 3, 7, 10],
    degrees: ['R', 'b3', '5', 'b7'],
    steps: [0, 2, 4, 6],
    roles: ['root', 'third', 'fifth', 'seventh'],
    group: 'seventh',
  },
  min7b5: {
    id: 'min7b5',
    name: 'Half-Dim (m7b5)',
    symbol: 'm7b5',
    intervals: [0, 3, 6, 10],
    degrees: ['R', 'b3', 'b5', 'b7'],
    steps: [0, 2, 4, 6],
    roles: ['root', 'third', 'fifth', 'seventh'],
    group: 'seventh',
  },
  dim7: {
    id: 'dim7',
    name: 'Diminished 7',
    symbol: 'dim7',
    intervals: [0, 3, 6, 9],
    degrees: ['R', 'b3', 'b5', 'bb7'],
    steps: [0, 2, 4, 6],
    roles: ['root', 'third', 'fifth', 'seventh'],
    group: 'seventh',
  },
};

const CAGED_TEMPLATES = {
  maj: [
    { id: 'c', label: 'C Shape', shortLabel: 'C', baseRootPc: 0, frets: [null, 3, 2, 0, 1, 0] },
    { id: 'a', label: 'A Shape', shortLabel: 'A', baseRootPc: 9, frets: [null, 0, 2, 2, 2, 0] },
    { id: 'g', label: 'G Shape', shortLabel: 'G', baseRootPc: 7, frets: [3, 2, 0, 0, 0, 3] },
    { id: 'e', label: 'E Shape', shortLabel: 'E', baseRootPc: 4, frets: [0, 2, 2, 1, 0, 0] },
    { id: 'd', label: 'D Shape', shortLabel: 'D', baseRootPc: 2, frets: [null, null, 0, 2, 3, 2] },
  ],
  min: [
    { id: 'c', label: 'Cm Shape', shortLabel: 'Cm', baseRootPc: 0, frets: [null, 3, 1, 0, 1, null] },
    { id: 'a', label: 'Am Shape', shortLabel: 'Am', baseRootPc: 9, frets: [null, 0, 2, 2, 1, 0] },
    { id: 'g', label: 'Gm Shape', shortLabel: 'Gm', baseRootPc: 7, frets: [3, 1, 0, 0, null, null] },
    { id: 'e', label: 'Em Shape', shortLabel: 'Em', baseRootPc: 4, frets: [0, 2, 2, 0, 0, 0] },
    { id: 'd', label: 'Dm Shape', shortLabel: 'Dm', baseRootPc: 2, frets: [null, null, 0, 2, 3, 1] },
  ],
};

export const VOICING_FAMILIES = {
  triads: {
    id: 'triads',
    name: 'Close Triads',
    shortName: 'Triads',
    description: '3-note close-voiced triads across adjacent string sets',
    qualities: ['maj', 'min', 'dim', 'aug'],
    stringSets: [
      { id: '3-2-1', label: 'Strings 3-2-1 (G-B-e)', shortLabel: '3-2-1', strings: [3, 2, 1] },
      { id: '4-3-2', label: 'Strings 4-3-2 (D-G-B)', shortLabel: '4-3-2', strings: [4, 3, 2] },
      { id: '5-4-3', label: 'Strings 5-4-3 (A-D-G)', shortLabel: '5-4-3', strings: [5, 4, 3] },
      { id: '6-5-4', label: 'Strings 6-5-4 (E-A-D)', shortLabel: '6-5-4', strings: [6, 5, 4] },
    ],
    inversions: [
      { idx: 0, id: 'root', label: 'Root Pos', shortLabel: 'Root', order: [0, 1, 2] },
      { idx: 1, id: '1st', label: '1st Inv', shortLabel: '1st', order: [1, 2, 0] },
      { idx: 2, id: '2nd', label: '2nd Inv', shortLabel: '2nd', order: [2, 0, 1] },
    ],
  },
  drop2: {
    id: 'drop2',
    name: 'Drop 2 Chords',
    shortName: 'Drop 2',
    description: 'Essential 4-note jazz voicings on 4 adjacent strings',
    qualities: ['maj7', 'dom7', 'min7', 'min7b5', 'dim7'],
    stringSets: [
      { id: '4-3-2-1', label: 'Strings 4-3-2-1 (D-G-B-e)', shortLabel: '4-3-2-1', strings: [4, 3, 2, 1] },
      { id: '5-4-3-2', label: 'Strings 5-4-3-2 (A-D-G-B)', shortLabel: '5-4-3-2', strings: [5, 4, 3, 2] },
      { id: '6-5-4-3', label: 'Strings 6-5-4-3 (E-A-D-G)', shortLabel: '6-5-4-3', strings: [6, 5, 4, 3] },
    ],
    inversions: [
      { idx: 0, id: 'root', label: 'Root Pos', shortLabel: 'Root', order: [0, 2, 3, 1] },
      { idx: 1, id: '1st', label: '1st Inv', shortLabel: '1st', order: [1, 3, 0, 2] },
      { idx: 2, id: '2nd', label: '2nd Inv', shortLabel: '2nd', order: [2, 0, 1, 3] },
      { idx: 3, id: '3rd', label: '3rd Inv', shortLabel: '3rd', order: [3, 1, 2, 0] },
    ],
  },
  drop3: {
    id: 'drop3',
    name: 'Drop 3 Chords',
    shortName: 'Drop 3',
    description: 'Warm, spacious 4-note voicings skipping string 5 or 4',
    qualities: ['maj7', 'dom7', 'min7', 'min7b5'],
    stringSets: [
      { id: '5-3-2-1', label: 'Strings 5-3-2-1 (A-G-B-e)', shortLabel: '5-3-2-1', strings: [5, 3, 2, 1] },
      { id: '6-4-3-2', label: 'Strings 6-4-3-2 (E-D-G-B)', shortLabel: '6-4-3-2', strings: [6, 4, 3, 2] },
    ],
    inversions: [
      { idx: 0, id: 'root', label: 'Root Pos', shortLabel: 'Root', order: [0, 3, 1, 2] },
      { idx: 1, id: '1st', label: '1st Inv', shortLabel: '1st', order: [1, 0, 2, 3] },
      { idx: 2, id: '2nd', label: '2nd Inv', shortLabel: '2nd', order: [2, 1, 3, 0] },
      { idx: 3, id: '3rd', label: '3rd Inv', shortLabel: '3rd', order: [3, 2, 0, 1] },
    ],
  },
  shell: {
    id: 'shell',
    name: 'Shell Voicings',
    shortName: 'Shell',
    description: '3-note R-3-7 & R-7-3 guide-tone voicings (5th omitted)',
    qualities: ['maj7', 'dom7', 'min7', 'min7b5'],
    stringSets: [
      { id: 'e-r73', label: '6-4-3 (E-root R-7-3)', shortLabel: '6-4-3', strings: [6, 4, 3], order: [0, 3, 1] },
      { id: 'a-r37', label: '5-4-3 (A-root R-3-7)', shortLabel: '5-4-3', strings: [5, 4, 3], order: [0, 1, 3] },
      { id: 'a-r73', label: '5-3-2 (A-root R-7-3)', shortLabel: '5-3-2', strings: [5, 3, 2], order: [0, 3, 1] },
      { id: 'd-r37', label: '4-3-2 (D-root R-3-7)', shortLabel: '4-3-2', strings: [4, 3, 2], order: [0, 1, 3] },
    ],
    inversions: [
      { idx: 0, id: 'root', label: 'Shell Voicing', shortLabel: 'Shell', order: null },
    ],
  },
  caged: {
    id: 'caged',
    name: 'CAGED Shapes',
    shortName: 'CAGED',
    description: '5 movable full-neck shapes bridging barre chords to triads',
    qualities: ['maj', 'min'],
    stringSets: [
      { id: 'all', label: 'Full Neck (CAGED)', shortLabel: 'CAGED', strings: [6, 5, 4, 3, 2, 1] },
    ],
    inversions: [
      { idx: 0, id: 'c', label: 'C Shape', shortLabel: 'C' },
      { idx: 1, id: 'a', label: 'A Shape', shortLabel: 'A' },
      { idx: 2, id: 'g', label: 'G Shape', shortLabel: 'G' },
      { idx: 3, id: 'e', label: 'E Shape', shortLabel: 'E' },
      { idx: 4, id: 'd', label: 'D Shape', shortLabel: 'D' },
    ],
  },
};

export function getFamily(familyId) {
  const family = VOICING_FAMILIES[familyId];
  if (!family) throw new Error(`Unknown voicing family: ${familyId}`);
  return family;
}

export function getStringSet(familyId, stringSetId) {
  const family = getFamily(familyId);
  return family.stringSets.find((s) => s.id === stringSetId) || family.stringSets[0];
}

export function mapQualityForFamily(qualityId, familyId) {
  const family = getFamily(familyId);
  if (family.qualities.includes(qualityId)) return qualityId;

  const triadFallback = {
    maj7: 'maj',
    dom7: 'maj',
    min7: 'min',
    min7b5: 'dim',
    dim7: 'dim',
  };
  if (familyId === 'triads' || familyId === 'caged') {
    const mapped = triadFallback[qualityId];
    if (mapped && family.qualities.includes(mapped)) return mapped;
  }

  if (qualityId === 'dim7' && family.qualities.includes('min7b5')) {
    return 'min7b5';
  }
  if (qualityId === 'dim' && family.qualities.includes('min7b5')) {
    return 'min7b5';
  }
  if (qualityId === 'maj' && family.qualities.includes('maj7')) return 'maj7';
  if (qualityId === 'min' && family.qualities.includes('min7')) return 'min7';

  return family.qualities[0];
}

function buildVoicingMetadata({
  familyId,
  quality,
  rootKey,
  stringSetId,
  inversionIdx,
  inversionLabel,
  notes,
  notation,
}) {
  const frets = notes.map((n) => n.fret);
  const minFret = Math.min(...frets);
  const maxFret = Math.max(...frets);
  const fretted = frets.filter((f) => f > 0);
  const span = fretted.length > 0 ? Math.max(...fretted) - Math.min(...fretted) : 0;
  const avgFret = frets.reduce((sum, f) => sum + f, 0) / frets.length;
  const usedStrings = new Set(notes.map((n) => n.stringNum));
  const mutedStrings = [6, 5, 4, 3, 2, 1].filter((s) => !usedStrings.has(s));

  return {
    id: `${familyId}:${quality.id}:${rootKey.pc}:${stringSetId}:${inversionIdx}:${frets.join('-')}`,
    familyId,
    qualityId: quality.id,
    qualityName: quality.name,
    rootPc: rootKey.pc,
    rootName: rootKey.name,
    chordSymbol: `${rootKey.name}${quality.symbol}`,
    stringSetId,
    inversionIdx,
    inversionLabel,
    notes,
    mutedStrings,
    minFret,
    maxFret,
    span,
    avgFret,
    bassNote: notes[0],
    topNote: notes[notes.length - 1],
    notation,
  };
}

function solveCagedPositions({ qualityId, rootPc, inversionIdx, notation, maxFret }) {
  const family = VOICING_FAMILIES.caged;
  const mappedQualityId = family.qualities.includes(qualityId) ? qualityId : 'maj';
  const quality = CHORD_QUALITIES[mappedQualityId];
  const rootKey = getKeySpec(rootPc, notation);
  const templates = CAGED_TEMPLATES[mappedQualityId];
  const idx = Math.max(0, Math.min(templates.length - 1, Number(inversionIdx) || 0));
  const tpl = templates[idx];

  const baseShift = normalizePc(rootPc - tpl.baseRootPc);
  const shifts = [baseShift, baseShift + 12];
  const results = [];

  for (const shift of shifts) {
    const rawFrets = tpl.frets.map((f) => (f === null ? null : f + shift));
    const valid = rawFrets.every((f) => f === null || (f >= 0 && f <= maxFret));
    if (!valid) continue;

    // Build bass-to-treble notes (strings 6 -> 1)
    const notes = [];
    for (let i = 0; i < 6; i++) {
      const fret = rawFrets[i];
      if (fret === null) continue;
      const stringNum = 6 - i;
      const midi = getMidiAt(stringNum, fret);
      const pc = normalizePc(midi);
      const semi = normalizePc(pc - rootKey.pc);
      const toneIdx = quality.intervals.indexOf(semi);
      if (toneIdx === -1) continue;

      const noteName = spellChordTone(rootKey, quality.intervals[toneIdx], quality.steps[toneIdx], notation);
      notes.push({
        stringNum,
        fret,
        midi,
        pc,
        noteName,
        degree: quality.degrees[toneIdx],
        role: quality.roles[toneIdx],
      });
    }

    if (notes.length > 0) {
      results.push(
        buildVoicingMetadata({
          familyId: 'caged',
          quality,
          rootKey,
          stringSetId: 'all',
          inversionIdx: idx,
          inversionLabel: tpl.label,
          notes,
          notation,
        })
      );
    }
  }

  return results.sort((a, b) => a.avgFret - b.avgFret);
}

function isPlayableVoicing(frets) {
  const minFret = Math.min(...frets);
  const maxFret = Math.max(...frets);
  const fretted = frets.filter((f) => f > 0);
  if (fretted.length === 0) return true;
  const maxFretted = Math.max(...fretted);
  const minFretted = Math.min(...fretted);
  if (minFret === 0) {
    return maxFretted <= 4;
  }
  return maxFretted - minFretted <= 4 && maxFret - minFret <= 4;
}

function solveAlgorithmicPositions({
  familyId,
  qualityId,
  rootPc,
  stringSetId,
  inversionIdx,
  notation,
  maxFret,
}) {
  const family = getFamily(familyId);
  const mappedQualityId = mapQualityForFamily(qualityId, familyId);
  const quality = CHORD_QUALITIES[mappedQualityId];
  const rootKey = getKeySpec(rootPc, notation);
  const stringSet = getStringSet(familyId, stringSetId);
  const strings = stringSet.strings; // bass -> treble

  const safeInvIdx = Math.max(0, Math.min(family.inversions.length - 1, Number(inversionIdx) || 0));
  const invSpec = family.inversions[safeInvIdx];
  const toneOrder = familyId === 'shell' ? stringSet.order : invSpec.order;

  const bassToneIdx = toneOrder[0];
  const bassPc = normalizePc(rootKey.pc + quality.intervals[bassToneIdx]);
  const bassString = strings[0];
  const bassOpenMidi = getStringInfo(bassString).openMidi;

  const results = [];

  for (let bassFret = 0; bassFret <= maxFret; bassFret++) {
    const bassMidi = bassOpenMidi + bassFret;
    if (normalizePc(bassMidi) !== bassPc) continue;

    const notes = [
      {
        stringNum: bassString,
        fret: bassFret,
        midi: bassMidi,
        pc: bassPc,
        noteName: spellChordTone(rootKey, quality.intervals[bassToneIdx], quality.steps[bassToneIdx], notation),
        degree: quality.degrees[bassToneIdx],
        role: quality.roles[bassToneIdx],
      },
    ];

    let prevMidi = bassMidi;
    let failed = false;

    for (let i = 1; i < strings.length; i++) {
      const sNum = strings[i];
      const openMidi = getStringInfo(sNum).openMidi;
      const tIdx = toneOrder[i];
      const targetPc = normalizePc(rootKey.pc + quality.intervals[tIdx]);

      // Smallest MIDI strictly above prevMidi that has targetPc
      const minCandidateMidi = prevMidi + 1;
      const deltaPc = normalizePc(targetPc - normalizePc(minCandidateMidi));
      const targetMidi = minCandidateMidi + deltaPc;
      const fret = targetMidi - openMidi;

      if (fret < 0 || fret > maxFret) {
        failed = true;
        break;
      }

      notes.push({
        stringNum: sNum,
        fret,
        midi: targetMidi,
        pc: targetPc,
        noteName: spellChordTone(rootKey, quality.intervals[tIdx], quality.steps[tIdx], notation),
        degree: quality.degrees[tIdx],
        role: quality.roles[tIdx],
      });
      prevMidi = targetMidi;
    }

    if (failed) continue;

    const frets = notes.map((n) => n.fret);
    if (!isPlayableVoicing(frets)) continue;

    results.push(
      buildVoicingMetadata({
        familyId,
        quality,
        rootKey,
        stringSetId: stringSet.id,
        inversionIdx: safeInvIdx,
        inversionLabel: familyId === 'shell' ? stringSet.shortLabel : invSpec.label,
        notes,
        notation,
      })
    );
  }

  return results.sort((a, b) => a.avgFret - b.avgFret);
}

export function solveVoicingPositions({
  familyId,
  qualityId,
  rootPc,
  stringSetId,
  inversionIdx = 0,
  notation = 'flats',
  maxFret = 15,
}) {
  if (familyId === 'caged') {
    const res = solveCagedPositions({ qualityId, rootPc, inversionIdx, notation, maxFret });
    if (res.length > 0 || maxFret >= 17) return res;
    return solveCagedPositions({ qualityId, rootPc, inversionIdx, notation, maxFret: 17 });
  }

  const res = solveAlgorithmicPositions({
    familyId,
    qualityId,
    rootPc,
    stringSetId,
    inversionIdx,
    notation,
    maxFret,
  });

  if (res.length > 0 || maxFret >= 17) return res;

  return solveAlgorithmicPositions({
    familyId,
    qualityId,
    rootPc,
    stringSetId,
    inversionIdx,
    notation,
    maxFret: 17,
  });
}

export function solvePrimaryVoicing(params) {
  const candidates = solveVoicingPositions(params);
  if (candidates.length === 0) return null;

  // Prefer comfortable mid-neck position (maxFret <= 12) when multiple octaves exist,
  // avoiding unnecessary open-string stretch if a crisp mid-neck shape is available,
  // while keeping lowest playable position first.
  const midNeck = candidates.filter((c) => c.maxFret <= 12);
  return midNeck.length > 0 ? midNeck[0] : candidates[0];
}

export function solveAllInversions({
  familyId,
  qualityId,
  rootPc,
  stringSetId,
  notation = 'flats',
  maxFret = 15,
}) {
  const family = getFamily(familyId);
  const all = [];
  for (const inv of family.inversions) {
    const positions = solveVoicingPositions({
      familyId,
      qualityId,
      rootPc,
      stringSetId,
      inversionIdx: inv.idx,
      notation,
      maxFret,
    });
    for (const pos of positions) {
      all.push(pos);
    }
  }
  return all.sort((a, b) => a.avgFret - b.avgFret || a.inversionIdx - b.inversionIdx);
}

export function findNearestVoicing(
  prevVoicing,
  { familyId, qualityId, rootPc, stringSetId, notation = 'flats', maxFret = 15 }
) {
  const allCandidates = solveAllInversions({
    familyId,
    qualityId,
    rootPc,
    stringSetId,
    notation,
    maxFret,
  });

  if (allCandidates.length === 0) {
    return { voicing: null, movements: [] };
  }

  if (!prevVoicing || !prevVoicing.notes || prevVoicing.notes.length === 0) {
    const preferred =
      allCandidates.find((c) => c.minFret >= 2 && c.maxFret <= 11) || allCandidates[0];
    return { voicing: preferred, movements: [] };
  }

  const prevByString = new Map(prevVoicing.notes.map((n) => [n.stringNum, n]));

  let bestVoicing = allCandidates[0];
  let bestScore = Infinity;

  for (const cand of allCandidates) {
    let totalDelta = 0;
    let matchedCount = 0;

    for (const note of cand.notes) {
      const prev = prevByString.get(note.stringNum);
      if (prev) {
        totalDelta += Math.abs(note.fret - prev.fret);
        matchedCount++;
      }
    }

    if (matchedCount === 0) {
      totalDelta = Math.abs(cand.avgFret - prevVoicing.avgFret) * cand.notes.length;
    }

    // Mild tie-breaker favoring frets 2..12
    const rangePenalty =
      Math.max(0, cand.maxFret - 12) * 0.2 +
      (cand.minFret === 0 ? 0.15 : 0) +
      Math.abs(cand.avgFret - 6.5) * 0.02;

    const score = totalDelta + rangePenalty;
    if (score < bestScore) {
      bestScore = score;
      bestVoicing = cand;
    }
  }

  const movements = bestVoicing.notes.map((note) => {
    const prev = prevByString.get(note.stringNum);
    if (!prev) {
      return {
        stringNum: note.stringNum,
        fromFret: null,
        toFret: note.fret,
        delta: null,
        fromNote: null,
        toNote: note.noteName,
        label: `fret ${note.fret}`,
      };
    }
    const delta = note.fret - prev.fret;
    return {
      stringNum: note.stringNum,
      fromFret: prev.fret,
      toFret: note.fret,
      delta,
      fromNote: prev.noteName,
      toNote: note.noteName,
      label: delta === 0 ? 'common' : delta > 0 ? `+${delta}` : `${delta}`,
    };
  });

  return { voicing: bestVoicing, movements };
}

/**
 * Find voicings of a given chord/family locked within a fret window [minFret, maxFret].
 */
export function solveVoicingsInWindow({
  familyId,
  qualityId,
  rootPc,
  minFret = 5,
  maxFret = 8,
  notation = 'flats',
  prevVoicing = null,
}) {
  const family = getFamily(familyId);
  const mappedQ = mapQualityForFamily(qualityId, familyId);
  const strict = [];
  const near = [];
  const center = (minFret + maxFret) / 2;

  for (const ss of family.stringSets) {
    for (const inv of family.inversions) {
      const candidates = solveVoicingPositions({
        familyId,
        qualityId: mappedQ,
        rootPc,
        stringSetId: ss.id,
        inversionIdx: inv.idx,
        notation,
        maxFret: 15,
      });

      for (const c of candidates) {
        if (c.minFret >= minFret && c.maxFret <= maxFret) {
          strict.push({ ...c, isStrictWindow: true });
        } else if (
          c.minFret >= Math.max(0, minFret - 1) &&
          c.maxFret <= Math.min(15, maxFret + 1)
        ) {
          near.push({ ...c, isStrictWindow: false });
        }
      }
    }
  }

  const pool = strict.length > 0 ? strict : near;
  if (pool.length === 0) return [];

  return pool.sort((a, b) => {
    let scoreA = Math.abs(a.avgFret - center) * 0.5;
    let scoreB = Math.abs(b.avgFret - center) * 0.5;
    if (prevVoicing) {
      const sameSetA = a.stringSetId === prevVoicing.stringSetId ? -1.5 : 0;
      const sameSetB = b.stringSetId === prevVoicing.stringSetId ? -1.5 : 0;
      scoreA += sameSetA + Math.abs(a.avgFret - prevVoicing.avgFret);
      scoreB += sameSetB + Math.abs(b.avgFret - prevVoicing.avgFret);
    }
    return scoreA - scoreB;
  });
}

export function solveProgressionInWindow({
  chords,
  familyId = 'triads',
  minFret = 5,
  maxFret = 8,
  notation = 'flats',
}) {
  const results = [];
  let prev = null;
  for (const c of chords) {
    const options = solveVoicingsInWindow({
      familyId,
      qualityId: c.qualityId,
      rootPc: c.rootPc,
      minFret,
      maxFret,
      notation,
      prevVoicing: prev,
    });
    const chosen = options[0] || null;
    if (chosen) {
      results.push({ chord: c, voicing: chosen });
      prev = chosen;
    }
  }
  return results;
}

export const PROGRESSIONS = {
  'ii-V-I-maj': {
    id: 'ii-V-I-maj',
    name: 'ii – V – I (Major)',
    supportsKey: true,
    getChords(keyPc = 0) {
      return [
        { rootPc: normalizePc(keyPc + 2), qualityId: 'min7', roman: 'ii7' },
        { rootPc: normalizePc(keyPc + 7), qualityId: 'dom7', roman: 'V7' },
        { rootPc: normalizePc(keyPc), qualityId: 'maj7', roman: 'Imaj7' },
      ];
    },
  },
  'ii-V-i-min': {
    id: 'ii-V-i-min',
    name: 'ii – V – i (Minor)',
    supportsKey: true,
    getChords(keyPc = 0) {
      return [
        { rootPc: normalizePc(keyPc + 2), qualityId: 'min7b5', roman: 'ii7b5' },
        { rootPc: normalizePc(keyPc + 7), qualityId: 'dom7', roman: 'V7' },
        { rootPc: normalizePc(keyPc), qualityId: 'min7', roman: 'im7' },
      ];
    },
  },
  'cycle-4ths': {
    id: 'cycle-4ths',
    name: 'Cycle of 4ths (12 Keys)',
    supportsKey: false,
    getChords(_keyPc = 0, cycleQuality = 'dom7') {
      const order = [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7];
      return order.map((pc, idx) => ({
        rootPc: pc,
        qualityId: cycleQuality,
        roman: `#${idx + 1}`,
      }));
    },
  },
  'autumn-leaves': {
    id: 'autumn-leaves',
    name: 'Autumn Leaves (A section in Gm)',
    supportsKey: false,
    getChords() {
      return [
        { rootPc: 0, qualityId: 'min7', roman: 'iv7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'bVII7' },
        { rootPc: 10, qualityId: 'maj7', roman: 'bIIImaj7' },
        { rootPc: 3, qualityId: 'maj7', roman: 'bVImaj7' },
        { rootPc: 9, qualityId: 'min7b5', roman: 'ii7b5' },
        { rootPc: 2, qualityId: 'dom7', roman: 'V7' },
        { rootPc: 7, qualityId: 'min7', roman: 'im7' },
      ];
    },
  },
  'rhythm-changes': {
    id: 'rhythm-changes',
    name: 'Rhythm Changes (A section in Bb)',
    supportsKey: false,
    getChords() {
      return [
        { rootPc: 10, qualityId: 'maj7', roman: 'Imaj7' },
        { rootPc: 7, qualityId: 'dom7', roman: 'VI7' },
        { rootPc: 0, qualityId: 'min7', roman: 'ii7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'V7' },
        { rootPc: 2, qualityId: 'min7', roman: 'iii7' },
        { rootPc: 7, qualityId: 'dom7', roman: 'VI7' },
        { rootPc: 0, qualityId: 'min7', roman: 'ii7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'V7' },
      ];
    },
  },
  'jazz-blues-f': {
    id: 'jazz-blues-f',
    name: 'Jazz Blues in F (12 bars)',
    supportsKey: false,
    getChords() {
      return [
        { rootPc: 5, qualityId: 'dom7', roman: 'I7' },
        { rootPc: 10, qualityId: 'dom7', roman: 'IV7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'I7' },
        { rootPc: 0, qualityId: 'min7', roman: 'v7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'I7' },
        { rootPc: 10, qualityId: 'dom7', roman: 'IV7' },
        { rootPc: 11, qualityId: 'dim7', roman: '#IVdim7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'I7' },
        { rootPc: 2, qualityId: 'dom7', roman: 'VI7' },
        { rootPc: 7, qualityId: 'min7', roman: 'ii7' },
        { rootPc: 0, qualityId: 'dom7', roman: 'V7' },
        { rootPc: 5, qualityId: 'dom7', roman: 'I7' },
      ];
    },
  },
};
