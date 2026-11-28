/**
 * Chord chart parser supporting standard jazz/lead-sheet shorthand
 * (e.g. Dm7, G7b9, BbΔ7, F#m7b5, Aø7, B°7, %, | barlines).
 * Zero DOM dependencies.
 */

import { normalizePc } from './music.js';

const ROOT_BASE_PCS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parseChordSymbol(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const cleaned = rawToken.trim().replace(/^[\[\(|]+|[\]\),;]+$/g, '');
  if (!cleaned) return null;

  // Strip slash bass note for harmonic lookup while keeping original displaySymbol
  const [mainPart] = cleaned.split('/');
  const match = /^([A-Ga-g])([#b♯♭]?)(.*)$/.exec(mainPart);
  if (!match) return null;

  const letter = match[1].toUpperCase();
  const accRaw = match[2];
  let suffix = (match[3] || '').trim();

  let pc = ROOT_BASE_PCS[letter];
  if (accRaw === '#' || accRaw === '♯') pc = normalizePc(pc + 1);
  if (accRaw === 'b' || accRaw === '♭') pc = normalizePc(pc - 1);

  const normalizedAcc = accRaw === '♯' ? '#' : accRaw === '♭' ? 'b' : accRaw;

  let qualityId = 'maj';
  const low = suffix.toLowerCase();

  if (
    /^(m7b5|min7b5|-7b5|m7-5|ø7?|ø|half-dim)/.test(low) ||
    /^(m|min|-)(9|11|13)?b5/.test(low)
  ) {
    qualityId = 'min7b5';
  } else if (/^(dim7|°7|o7)/.test(low)) {
    qualityId = 'dim7';
  } else if (/^(dim|°|o)/.test(low)) {
    qualityId = 'dim';
  } else if (/^(maj7|maj9|maj13|maj11|ma7|m7\+|Δ7?|△7?|M7)/.test(suffix) || /^(maj7|maj9|maj13|ma7)/.test(low)) {
    qualityId = 'maj7';
  } else if (/^maj$/i.test(suffix)) {
    qualityId = 'maj';
  } else if (/^(aug|\+)$/.test(low)) {
    qualityId = 'aug';
  } else if (/^(m7|min7|-7|m9|min9|-9|m11|min11|m13|min13|m6|min6|-6)/.test(low)) {
    qualityId = 'min7';
  } else if (/^(m|min|-)$/.test(low) || /^(m|min|-)(add9|6\/9)?$/.test(low)) {
    qualityId = 'min';
  } else if (/^(7|9|11|13|\+7|alt|sus|7sus|7b9|7#9|7#11|7b13|7b5|7#5)/.test(low) || /\d/.test(low)) {
    // Handles 6 vs 7/9/13 cleanly: treat 6 or 6/9 as maj, 7/9/11/13/alt as dom7
    if (/^(6|6\/9|add9|add2)$/.test(low)) {
      qualityId = 'maj';
    } else {
      qualityId = 'dom7';
    }
  } else if (suffix === '') {
    qualityId = 'maj';
  } else {
    return null;
  }

  return {
    raw: cleaned,
    rootPc: pc,
    qualityId,
    displaySymbol: `${letter}${normalizedAcc}${suffix}`,
  };
}

export function parseChordChart(text) {
  if (!text || typeof text !== 'string') {
    return { chords: [], errors: [] };
  }

  const tokens = text
    .replace(/[\|\n\r,;]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const chords = [];
  const errors = [];

  for (const tok of tokens) {
    if (tok === '%' || tok === '/') {
      if (chords.length > 0) {
        chords.push({ ...chords[chords.length - 1] });
      }
      continue;
    }
    const parsed = parseChordSymbol(tok);
    if (parsed) {
      chords.push(parsed);
    } else {
      errors.push(tok);
    }
  }

  return { chords, errors };
}

export const CHART_PRESETS = [
  {
    id: 'ii-v-i-bb',
    name: 'ii–V–I in Bb',
    chart: '| Cm7 | F7 | Bbmaj7 | Bbmaj7 |',
    pentKeyPc: 7,
    pentMode: 'minor',
  },
  {
    id: 'autumn-leaves',
    name: 'Autumn Leaves (Gm)',
    chart: '| Cm7 | F7 | Bbmaj7 | Ebmaj7 | Am7b5 | D7b9 | Gm7 | Gm7 |',
    pentKeyPc: 7,
    pentMode: 'minor',
  },
  {
    id: 'blue-bossa',
    name: 'Blue Bossa',
    chart: '| Cm7 | Cm7 | Fm7 | Fm7 | Dm7b5 | G7b9 | Cm7 | Cm7 | Ebm7 | Ab7 | Dbmaj7 | Dbmaj7 | Dm7b5 | G7 | Cm7 | Dm7b5 G7 |',
    pentKeyPc: 0,
    pentMode: 'minor',
  },
  {
    id: 'attya-a',
    name: 'All the Things You Are (A)',
    chart: '| Fm7 | Bbm7 | Eb7 | Abmaj7 | Dbmaj7 | G7 | Cmaj7 | Cmaj7 |',
    pentKeyPc: 5,
    pentMode: 'minor',
  },
  {
    id: 'jazz-blues-f',
    name: 'Jazz Blues in F',
    chart: '| F7 | Bb7 | F7 | Cm7 F7 | Bb7 | Bdim7 | F7 | D7 | Gm7 | C7 | F7 D7 | Gm7 C7 |',
    pentKeyPc: 5,
    pentMode: 'minor',
  },
  {
    id: 'rhythm-changes',
    name: 'Rhythm Changes (A)',
    chart: '| Bbmaj7 G7 | Cm7 F7 | Dm7 G7 | Cm7 F7 | Fm7 Bb7 | Ebmaj7 Ab7 | Bbmaj7 G7 | Cm7 F7 |',
    pentKeyPc: 10,
    pentMode: 'major',
  },
];
