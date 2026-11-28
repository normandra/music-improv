/**
 * FretLab application bootstrap: manages global settings, audio synth,
 * top-level mode switching with timer cleanup, and scoped keyboard shortcuts.
 */

import { GuitarSynth } from './audio/guitarSynth.js';
import { loadSettings, saveSettings } from './state/storage.js';
import { FretboardTrainer } from './modes/fretboardTrainer.js';
import { ChordLab } from './modes/chordLab.js';

const appRoot = document.getElementById('app');
const navTabs = document.querySelectorAll('.primary-nav .nav-tab');
const btnNotation = document.getElementById('btn-notation');
const btnTone = document.getElementById('btn-tone');
const btnMute = document.getElementById('btn-mute');
const btnHelp = document.getElementById('btn-help');
const helpModal = document.getElementById('help-modal');
const btnCloseHelp = document.getElementById('btn-close-help');

let settings = loadSettings();
const synth = new GuitarSynth({ muted: settings.muted, tone: settings.tone });
let activeController = null;

const fretboardSession = { attempts: 0, correct: 0, streak: 0, bestStreak: 0 };
const chordSession = { sessionCorrect: 0, sessionAttempts: 0 };

function syncTopControls() {
  btnNotation.textContent = settings.notation === 'sharps' ? 'Sharps (♯)' : 'Flats (♭)';
  btnTone.textContent = settings.tone === 'acoustic' ? 'Tone: Acoustic' : 'Tone: Jazz';
  btnMute.textContent = settings.muted ? 'Audio: Muted' : 'Audio: On';
  btnMute.classList.toggle('is-muted', settings.muted);

  navTabs.forEach((tab) => {
    const active = tab.dataset.mode === settings.activeMode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
}

function mountMode(modeId) {
  if (activeController && typeof activeController.destroy === 'function') {
    activeController.destroy();
  }
  activeController = null;
  settings = saveSettings({ activeMode: modeId });
  syncTopControls();

  if (modeId === 'chords') {
    activeController = new ChordLab(appRoot, { synth, settings, session: chordSession });
  } else {
    activeController = new FretboardTrainer(appRoot, {
      synth,
      settings,
      session: fretboardSession,
      onSettingsChange: (fretboardFilters) => {
        settings = { ...settings, fretboardFilters };
      },
    });
  }
}

navTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const targetMode = tab.dataset.mode;
    if (targetMode && targetMode !== settings.activeMode) {
      mountMode(targetMode);
    }
  });
});

btnNotation.addEventListener('click', () => {
  const next = settings.notation === 'flats' ? 'sharps' : 'flats';
  settings = saveSettings({ notation: next });
  syncTopControls();
  if (activeController && typeof activeController.setNotation === 'function') {
    activeController.setNotation(next);
  }
});

btnTone.addEventListener('click', () => {
  const next = settings.tone === 'jazz' ? 'acoustic' : 'jazz';
  settings = saveSettings({ tone: next });
  synth.setTone(next);
  syncTopControls();
});

btnMute.addEventListener('click', () => {
  const next = !settings.muted;
  settings = saveSettings({ muted: next });
  synth.setMuted(next);
  syncTopControls();
});

function setHelpOpen(open) {
  helpModal.classList.toggle('hidden', !open);
}

btnHelp.addEventListener('click', () => setHelpOpen(helpModal.classList.contains('hidden')));
btnCloseHelp.addEventListener('click', () => setHelpOpen(false));
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) setHelpOpen(false);
});

document.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

  if (e.key === '?') {
    e.preventDefault();
    setHelpOpen(helpModal.classList.contains('hidden'));
    return;
  }

  if (e.key === 'Escape' && !helpModal.classList.contains('hidden')) {
    e.preventDefault();
    setHelpOpen(false);
    return;
  }

  if (!helpModal.classList.contains('hidden')) return;

  if (activeController && typeof activeController.handleKeyDown === 'function') {
    activeController.handleKeyDown(e);
  }
});

syncTopControls();
mountMode(settings.activeMode === 'chords' ? 'chords' : 'fretboard');
