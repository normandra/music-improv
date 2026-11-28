# FretLab — Guitar Fretboard & Chord Inversion Studio

Live app: **https://normandra.github.io/music-improv/**

A focused, zero-dependency guitar practice studio designed to move beyond shape memorization and low-E/A string anchors toward true full-neck note fluency and chord inversion mastery.

## Features

### 1. Fretboard Notes Trainer
- **Identify Note**: Name highlighted frets via a piano-aligned 12-note pad or keyboard shortcuts, with optional **Octave Anchors** flashing matching low-E/A landmarks after each answer.
- **Find on Neck**: Locate notes on a single target string or sweep across all selected strings, with directional fret hints.
- **Hands-Free Drill**: Real-guitar tempo flashcard mode with configurable countdown timer (`2s–10s` or manual `Space`), optional metronome click, and reference pitch reveal.
- **Explore & Mastery Heatmap**: Click any fret to hear its pitch and highlight all octaves across the neck. Your accuracy and recall speed per fret are persisted locally in `localStorage` and can drive the **Focus Weak Spots** sampler and **Mastery Heatmap** overlay.
- **Targeted Presets**: One-click **Middle Strings (D-G-B)** preset (plus Treble, Bass, All 6, individual string toggles, and fret range selectors).

### 2. Chords & Inversions Lab
- **Voicing Families**:
  - **Close Triads** (`Major`, `Minor`, `Dim`, `Aug`) across all 4 string sets and all 3 inversions.
  - **Drop 2 Seventh Chords** (`Maj7`, `7`, `m7`, `m7b5`, `dim7`) across all 3 adjacent 4-string sets and all 4 inversions.
  - **Drop 3 Seventh Chords** (`Maj7`, `7`, `m7`, `m7b5`) across both string sets and all 4 inversions.
  - **Shell Voicings** (`R-7-3` and `R-3-7` across strings `6-4-3`, `5-4-3`, `5-3-2`, `4-3-2`).
  - **CAGED Movable Shapes** (`Major` & `Minor` C, A, G, E, D forms).
- **Explore & Voice-Lead**: Toggle marker labels (`Notes + Degrees`, `Degrees`, `Notes`), enable **Neck Map** to see sibling inversions, or **Cycle Up Neck** to hear inversions ascend in tempo.
- **Practice & Drill**:
  - **Build the Voicing**: Construct requested chords and inversions directly on the fretboard with per-string feedback.
  - **Identify Shape**: Recognize root, quality, and inversion by fretboard geometry (with optional note hints).
  - **Hands-Free Changes**: Real-guitar workout over **ii–V–I (Major/Minor)**, **Cycle of 4ths**, **Autumn Leaves**, **Rhythm Changes**, **Jazz Blues in F**, or random chords, with **Auto Voice-Leading (Nearest Inversion)** showing per-string fret movement.

### Audio & Notation
- Built-in Web Audio API Karplus-Strong plucked guitar synthesizer (`Clean Jazz` and `Warm Acoustic` tones) — zero audio downloads required.
- Instant toggle between **Jazz Flats (`Bb Eb Ab`)** and **Sharps (`C# F# G#`)**.

## Local Development

No build step or Node dependencies required. Serve the repo root with any static HTTP server:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765/`.

### Running Music Theory Tests (macOS)

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/theory.test.mjs
```

## Project Layout

- `index.html` / `styles.css` — App shell and dark studio styling
- `src/theory/music.js` — Standard tuning, pitch math, and diatonic chord-tone spelling
- `src/theory/chords.js` — Algorithmic voicing solver, CAGED shapes, voice-leading matcher, and jazz progressions
- `src/audio/guitarSynth.js` — Web Audio Karplus-Strong synth & metronome
- `src/state/storage.js` — LocalStorage persistence & weighted weak-spot sampling
- `src/components/fretboard.js` — Interactive SVG horizontal fretboard (`0–15` frets)
- `src/modes/fretboardTrainer.js` — Fretboard notes trainer controller
- `src/modes/chordLab.js` — Chords & inversions lab controller
- `src/main.js` — App bootstrap and keyboard shortcuts
- `tests/theory.test.mjs` — Exhaustive music-theory verification suite
