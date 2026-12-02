# FretLab — Guitar Study Bench

Live app: **https://normandra.github.io/music-improv/**

A focused, zero-dependency guitar practice bench built for moving past shape memorization and E/A string anchors toward complete fretboard fluency, chord inversions, and jazz improvisation.

## Modules

### 0. Daily (Guided Learning Path & Quizzes)
- **Today's Daily Mix**: Deterministic 8-question daily workout blending middle-string notes, G→B warp intervals, triad/Drop 2 inversions, shape building, and jazz guide-tone targets.
- **5-Unit Curriculum Path**: 15 structured lessons progressing from Middle-String Fluency (D/G/B) through Cross-String Intervals, Close Triads & Inversions, Shells & Drop 2, and Playing Over Jazz Changes.
- **Streaks, XP & Spaced Review**: Tracks daily XP goals (`30 / 50 / 80 XP`), practice streaks, 7-day cadence, focus hearts (with Practice Shield), and end-of-lesson spaced mistake retries.

### 1. Fretboard
- **Identify**: Name highlighted frets via a piano-aligned 12-note keybed, keyboard shortcuts, or **live microphone pitch detection**, with optional **Octave Anchors** on strings 6 & 5.
- **Find**: Locate single-string or multi-string positions across the neck with directional fret hints.
- **Intervals**: Sprint-drill cross-string interval shapes (`b3`, `3`, `4`, `b5`, `5`, `b7`, `7`, `8ve`) from strings 6–3 — including the `G → B` string `+1` fret shift — or explore interval shapes around any root.
- **Hands-Free**: Timed flashcard loop (`2s–10s` or manual `Space`) with optional metronome and pitch reveal.
- **Explore**: Hear any fret, highlight all matching octaves, view ghost note overlays, and track per-fret mastery in the local **Mastery Heatmap**.
- **Customize ▾**: Collapsible filter drawer (closed by default) with string presets (**Middle D–G–B** highlighted), fret ranges, natural/chromatic pool, and weak-spot weighting.

### 2. Chords
- **Explore**: Clean dropdown selectors for Root Key, Quality, Voicing Family (**Close Triads**, **Drop 2**, **Drop 3**, **Shell**, **CAGED**), and String Set, paired with inline Inversion pills, **Strum**, and an **Options ▾** menu (**Arpeggiate**, **Cycle Up Neck**, **Neck Map**, **Label Mode**).
- **Practice**: **Build Voicing** on the neck, **Identify Shape**, and **Changes Flow** with automatic nearest-inversion voice-leading.
- **Position Lock**: Lock your fretting hand inside a single 4-fret window (`1–4`, `4–7`, `5–8`, `7–10`, `9–12`) across `ii–V–I`, `Autumn Leaves`, `Rhythm Changes`, or `Jazz Blues`.

### 3. Improv
- **Pentatonic + Targets**: Overlay minor/major pentatonic boxes (`Box 1–5` or `Full Neck`) beneath active chord tones (`R`, `3`, `5`, `7`, plus optional `9` & `13`), highlighting outside-the-box target notes with gold halos.
- **Guide-Tone Lines**: Walk `3rd & 7th` dyads on strings `4–3` or `3–2` across progressions with next-chord ghost resolution rings, self-quiz mode, and live mic verification.
- **Chart & Backing Loop**: Enter or load jazz standards (`| Cm7 | F7 | Bbmaj7 |`), save custom charts in `localStorage`, and loop with a synthesized **Walking Bass + Swung Ride Cymbal + Guitar Comp** (`Mixer ▾` for BPM, beats per chord, and track toggles).

### Live Microphone, Audio & Offline App Install (PWA)
- **Mic**: Browser `getUserMedia` + YIN autocorrelation pitch detection works hands-free in `Daily` quizzes, `Identify`, `Find`, `Intervals`, `Hands-Free`, and `Guide-Tone Lines`.
- **Synth Audio**: Built-in Web Audio Karplus-Strong guitar synth (`Jazz` & `Acoustic` tones) plus `Flats (♭)` / `Sharps (♯)` notation under the `⚙` settings menu.
- **Installable App (PWA)**: Includes `manifest.webmanifest`, PNG icons (`192`, `512`, maskable, and Apple touch), and offline caching via `sw.js` so Android/iOS/desktop browsers can install FretLab to the home screen and run offline.

## Local Development

No build step or Node dependencies required. Serve the repository root over HTTP:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765/`.

### Running Unit Tests (macOS)

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc -m tests/theory.test.mjs
```
