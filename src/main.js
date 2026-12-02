/**
 * FretLab application bootstrap: global settings popover, live mic pitch detector,
 * 3-tab studio switching (Fretboard, Chords, Improv), and scoped shortcuts.
 */

import { GuitarSynth } from './audio/guitarSynth.js';
import { MicPitchDetector } from './audio/micPitch.js';
import { formatNoteWithOctave } from './theory/music.js';
import { loadSettings, saveSettings } from './state/storage.js';
import { FretboardTrainer } from './modes/fretboardTrainer.js';
import { ChordLab } from './modes/chordLab.js';
import { ImprovStudio } from './modes/improvStudio.js';
import { DailyPath } from './modes/dailyPath.js';

const appRoot = document.getElementById('app');
const navTabs = document.querySelectorAll('.primary-nav .nav-tab');
const btnMic = document.getElementById('btn-mic');
const micBtnLabel = document.getElementById('mic-btn-label');
const micStatusBar = document.getElementById('mic-status-bar');

const btnSettings = document.getElementById('btn-settings');
const settingsPopover = document.getElementById('settings-popover');
const btnNotation = document.getElementById('btn-notation');
const btnTone = document.getElementById('btn-tone');
const btnMute = document.getElementById('btn-mute');
const btnInstallApp = document.getElementById('btn-install-app');
const btnHelp = document.getElementById('btn-help');
const helpModal = document.getElementById('help-modal');
const btnCloseHelp = document.getElementById('btn-close-help');

let settings = loadSettings();
const synth = new GuitarSynth({ muted: settings.muted, tone: settings.tone });
let activeController = null;
let lastMicReading = null;
let micErrorTimer = null;
let deferredInstallPrompt = null;

const fretboardSession = { attempts: 0, correct: 0, streak: 0, bestStreak: 0 };
const chordSession = { sessionCorrect: 0, sessionAttempts: 0 };
const improvSession = { attempts: 0, correct: 0 };

const mic = new MicPitchDetector({
  onReading: (reading) => {
    lastMicReading = reading;
    renderMicBanner(reading);
  },
  onStableNote: (reading) => {
    if (activeController && typeof activeController.onMicNote === 'function') {
      activeController.onMicNote(reading);
    }
  },
  onStateChange: (active) => {
    btnMic.classList.toggle('is-active', active);
    btnMic.setAttribute('aria-pressed', String(active));
    if (!active) {
      micBtnLabel.textContent = 'Mic';
      lastMicReading = null;
      if (!micErrorTimer) {
        micStatusBar.classList.add('hidden');
        micStatusBar.innerHTML = '';
      }
    } else {
      micBtnLabel.textContent = 'Listening';
      renderMicBanner(null);
    }
    if (activeController && typeof activeController.setMicActive === 'function') {
      activeController.setMicActive(active);
    }
  },
  onError: (msg) => {
    showMicError(msg);
  },
});

function showMicError(msg) {
  if (micErrorTimer) clearTimeout(micErrorTimer);
  micStatusBar.classList.remove('hidden');
  micStatusBar.classList.add('is-error');
  micStatusBar.innerHTML = `<span>${msg}</span><button type="button" class="btn-ghost btn-xs" id="mic-err-close">Dismiss</button>`;
  const closeBtn = micStatusBar.querySelector('#mic-err-close');
  if (closeBtn) {
    closeBtn.onclick = () => {
      if (micErrorTimer) clearTimeout(micErrorTimer);
      micErrorTimer = null;
      micStatusBar.classList.add('hidden');
      micStatusBar.classList.remove('is-error');
    };
  }
  micErrorTimer = setTimeout(() => {
    micErrorTimer = null;
    if (!mic.isActive()) {
      micStatusBar.classList.add('hidden');
      micStatusBar.classList.remove('is-error');
    }
  }, 6000);
}

function renderMicBanner(reading) {
  if (!mic.isActive()) return;
  micStatusBar.classList.remove('hidden', 'is-error');

  if (!reading) {
    micBtnLabel.textContent = 'Listening';
    micStatusBar.innerHTML = `<span class="mic-live-dot"></span><span>Real-guitar mic active — play a single note cleanly</span>`;
    return;
  }

  const noteStr = formatNoteWithOctave(reading.midi, settings.notation);
  const centsStr = reading.cents === 0 ? 'in tune' : `${reading.cents > 0 ? '+' : ''}${reading.cents}c`;
  micBtnLabel.textContent = noteStr;
  micStatusBar.innerHTML = `
    <span class="mic-live-dot"></span>
    <span>Heard <strong>${noteStr}</strong> (${Math.round(reading.freq)} Hz · ${centsStr})</span>
  `;
}

function syncTopControls() {
  btnNotation.textContent = settings.notation === 'sharps' ? 'Sharps (♯)' : 'Flats (♭)';
  btnTone.textContent = settings.tone === 'acoustic' ? 'Acoustic' : 'Jazz';
  btnMute.textContent = settings.muted ? 'Muted' : 'On';
  btnMute.classList.toggle('is-off', settings.muted);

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

  const common = {
    synth,
    settings,
    micActive: mic.isActive(),
    onSettingsUpdate: (updated) => {
      settings = updated;
    },
  };

  if (modeId === 'daily') {
    activeController = new DailyPath(appRoot, common);
  } else if (modeId === 'chords') {
    activeController = new ChordLab(appRoot, { ...common, session: chordSession });
  } else if (modeId === 'improv') {
    activeController = new ImprovStudio(appRoot, { ...common, session: improvSession });
  } else {
    activeController = new FretboardTrainer(appRoot, {
      ...common,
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

btnMic.addEventListener('click', () => {
  if (mic.isActive()) {
    mic.stop();
  } else {
    mic.start();
  }
});

function setSettingsOpen(open) {
  settingsPopover.classList.toggle('hidden', !open);
  btnSettings.setAttribute('aria-expanded', String(open));
}

btnSettings.addEventListener('click', (e) => {
  e.stopPropagation();
  setSettingsOpen(settingsPopover.classList.contains('hidden'));
});

settingsPopover.addEventListener('click', (e) => {
  e.stopPropagation();
});

document.addEventListener('click', () => {
  setSettingsOpen(false);
});

btnNotation.addEventListener('click', () => {
  const next = settings.notation === 'flats' ? 'sharps' : 'flats';
  settings = saveSettings({ notation: next });
  syncTopControls();
  if (mic.isActive()) renderMicBanner(lastMicReading);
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

btnHelp.addEventListener('click', () => {
  setSettingsOpen(false);
  setHelpOpen(true);
});
btnCloseHelp.addEventListener('click', () => setHelpOpen(false));
helpModal.addEventListener('click', (e) => {
  if (e.target === helpModal) setHelpOpen(false);
});

document.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

  if (e.key === '?') {
    e.preventDefault();
    setSettingsOpen(false);
    setHelpOpen(helpModal.classList.contains('hidden'));
    return;
  }

  if (e.key === 'Escape') {
    if (!helpModal.classList.contains('hidden')) {
      e.preventDefault();
      setHelpOpen(false);
      return;
    }
    if (!settingsPopover.classList.contains('hidden')) {
      e.preventDefault();
      setSettingsOpen(false);
      return;
    }
  }

  if (!helpModal.classList.contains('hidden')) return;

  if (activeController && typeof activeController.handleKeyDown === 'function') {
    activeController.handleKeyDown(e);
  }
});

syncTopControls();
mountMode(
  ['daily', 'fretboard', 'chords', 'improv'].includes(settings.activeMode)
    ? settings.activeMode
    : 'daily'
);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallApp) btnInstallApp.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (btnInstallApp) btnInstallApp.classList.add('hidden');
});

if (btnInstallApp) {
  btnInstallApp.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    setSettingsOpen(false);
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch {
      // Ignore canceled prompt errors
    }
    deferredInstallPrompt = null;
    btnInstallApp.classList.add('hidden');
  });
}

if (
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}
