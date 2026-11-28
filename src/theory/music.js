/**
 * Core pitch, fretboard geometry, and enharmonic spelling helpers.
 * Zero DOM dependencies so it runs cleanly in both browser ES modules and jsc tests.
 */

export const STRINGS = [
  { num: 1, name: 'e', label: '1 (e)', fullName: 'String 1 (High e)', openMidi: 64, gauge: 1.0 },
  { num: 2, name: 'B', label: '2 (B)', fullName: 'String 2 (B)', openMidi: 59, gauge: 1.3 },
  { num: 3, name: 'G', label: '3 (G)', fullName: 'String 3 (G)', openMidi: 55, gauge: 1.7 },
  { num: 4, name: 'D', label: '4 (D)', fullName: 'String 4 (D)', openMidi: 50, gauge: 2.2 },
  { num: 5, name: 'A', label: '5 (A)', fullName: 'String 5 (A)', openMidi: 45, gauge: 2.8 },
  { num: 6, name: 'E', label: '6 (E)', fullName: 'String 6 (Low E)', openMidi: 40, gauge: 3.4 },
];

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const NATURAL_PCS = [0, 2, 4, 5, 7, 9, 11];

const LETTER_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export const JAZZ_KEYS = [
  { pc: 0, letterIndex: 0, acc: 0, name: 'C', sharpName: 'C', flatName: 'C' },
  { pc: 1, letterIndex: 1, acc: -1, name: 'Db', sharpName: 'C#', flatName: 'Db' },
  { pc: 2, letterIndex: 1, acc: 0, name: 'D', sharpName: 'D', flatName: 'D' },
  { pc: 3, letterIndex: 2, acc: -1, name: 'Eb', sharpName: 'D#', flatName: 'Eb' },
  { pc: 4, letterIndex: 2, acc: 0, name: 'E', sharpName: 'E', flatName: 'E' },
  { pc: 5, letterIndex: 3, acc: 0, name: 'F', sharpName: 'F', flatName: 'F' },
  { pc: 6, letterIndex: 4, acc: -1, name: 'Gb', sharpName: 'F#', flatName: 'Gb' },
  { pc: 7, letterIndex: 4, acc: 0, name: 'G', sharpName: 'G', flatName: 'G' },
  { pc: 8, letterIndex: 5, acc: -1, name: 'Ab', sharpName: 'G#', flatName: 'Ab' },
  { pc: 9, letterIndex: 5, acc: 0, name: 'A', sharpName: 'A', flatName: 'A' },
  { pc: 10, letterIndex: 6, acc: -1, name: 'Bb', sharpName: 'A#', flatName: 'Bb' },
  { pc: 11, letterIndex: 6, acc: 0, name: 'B', sharpName: 'B', flatName: 'B' },
];

const SHARP_KEY_SPECS = [
  { pc: 0, letterIndex: 0, acc: 0, name: 'C' },
  { pc: 1, letterIndex: 0, acc: 1, name: 'C#' },
  { pc: 2, letterIndex: 1, acc: 0, name: 'D' },
  { pc: 3, letterIndex: 1, acc: 1, name: 'D#' },
  { pc: 4, letterIndex: 2, acc: 0, name: 'E' },
  { pc: 5, letterIndex: 3, acc: 0, name: 'F' },
  { pc: 6, letterIndex: 3, acc: 1, name: 'F#' },
  { pc: 7, letterIndex: 4, acc: 0, name: 'G' },
  { pc: 8, letterIndex: 4, acc: 1, name: 'G#' },
  { pc: 9, letterIndex: 5, acc: 0, name: 'A' },
  { pc: 10, letterIndex: 5, acc: 1, name: 'A#' },
  { pc: 11, letterIndex: 6, acc: 0, name: 'B' },
];

const STRING_MAP = new Map(STRINGS.map((s) => [s.num, s]));

export function normalizePc(pc) {
  return ((pc % 12) + 12) % 12;
}

export function getStringInfo(stringNum) {
  const info = STRING_MAP.get(Number(stringNum));
  if (!info) {
    throw new Error(`Invalid guitar string number: ${stringNum}`);
  }
  return info;
}

export function getMidiAt(stringNum, fret) {
  return getStringInfo(stringNum).openMidi + Number(fret);
}

export function getPitchClassAt(stringNum, fret) {
  return normalizePc(getMidiAt(stringNum, fret));
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function formatNoteName(pc, notation = 'flats') {
  const idx = normalizePc(pc);
  if (notation === 'sharps') return SHARP_NAMES[idx];
  if (notation === 'both') {
    const f = FLAT_NAMES[idx];
    const s = SHARP_NAMES[idx];
    return f === s ? f : `${f}/${s}`;
  }
  return FLAT_NAMES[idx];
}

export function formatNoteWithOctave(midi, notation = 'flats') {
  const pc = normalizePc(midi);
  const octave = Math.floor(midi / 12) - 1;
  return `${formatNoteName(pc, notation)}${octave}`;
}

export function getKeySpec(rootPc, notation = 'flats') {
  const idx = normalizePc(rootPc);
  if (notation === 'sharps') {
    return SHARP_KEY_SPECS[idx];
  }
  return JAZZ_KEYS[idx];
}

/**
 * Spell a chord tone using its diatonic letter step above rootKey when clean
 * (<= 1 accidental). Falls back to clean single-accidental enharmonic if
 * double-sharp/double-flat would occur (keeps fretboard markers readable).
 */
export function spellChordTone(rootKey, semitones, diatonicStep, notation = 'flats') {
  const resolvedRoot =
    typeof rootKey === 'number'
      ? getKeySpec(rootKey, notation)
      : rootKey && typeof rootKey.letterIndex === 'number'
        ? rootKey
        : getKeySpec(0, notation);

  const targetPc = normalizePc(resolvedRoot.pc + semitones);
  const targetLetterIndex = (resolvedRoot.letterIndex + diatonicStep) % 7;
  const naturalPc = LETTER_SEMITONES[targetLetterIndex];

  let acc = targetPc - naturalPc;
  if (acc > 6) acc -= 12;
  if (acc < -6) acc += 12;

  if (Math.abs(acc) <= 1) {
    const suffix = acc === 1 ? '#' : acc === -1 ? 'b' : '';
    return `${LETTER_NAMES[targetLetterIndex]}${suffix}`;
  }

  return formatNoteName(targetPc, notation === 'both' ? 'flats' : notation);
}

export function getAllPositionsForPitchClass(
  pc,
  { strings = [1, 2, 3, 4, 5, 6], minFret = 0, maxFret = 15 } = {}
) {
  const targetPc = normalizePc(pc);
  const positions = [];
  for (const sNum of strings) {
    for (let fret = minFret; fret <= maxFret; fret++) {
      const midi = getMidiAt(sNum, fret);
      if (normalizePc(midi) === targetPc) {
        positions.push({ stringNum: sNum, fret, midi, pc: targetPc });
      }
    }
  }
  return positions;
}

export function getEnharmonicHint(pc) {
  const idx = normalizePc(pc);
  const flat = FLAT_NAMES[idx];
  const sharp = SHARP_NAMES[idx];
  return flat === sharp ? flat : `${flat} / ${sharp}`;
}
