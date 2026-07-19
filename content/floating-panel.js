// Floating panel orchestrator — wires modules, messages, lifecycle.

import {
  ROOT_ID,
  LANGUAGE_STORAGE_KEY,
  FLOATING_UI_TEXT
} from './constants.js';
import {
  getCurrentUserScreenName,
  getCsrfToken,
  isLoggedIn
} from './page-info.js';
import { clampPanelSize, clampPosition } from './geometry.js';
import {
  createDefaultUiState,
  restoreUiState,
  createStateSaver
} from './floating-state.js';
import { createPopupMounter } from './popup-mount.js';
import { createFloatingUiShell } from './floating-ui.js';
import { createFloatingInteractions } from './floating-interactions.js';

let uiState = createDefaultUiState();
let root = null;
let shadow = null;
let launcher = null;
let panel = null;
let panelToolbar = null;
let panelTitle = null;
let collapseButton = null;
let closeButton = null;
let resizeHandle = null;
let appHost = null;
let loadingPlaceholder = null;
let suppressLauncherClick = false;
let globalEventsBound = false;
let languageListenerBound = false;
let currentLanguage = 'zh';
let messageListenerBound = false;

const stateSaver = createStateSaver(() => uiState);
const popupMounter = createPopupMounter({
  getAppHost: () => appHost,
  onCollapse: () => collapsePanel()
});

const interactions = createFloatingInteractions({
  getUiState: () => uiState,
  patchUiState: (patch) => {
    uiState = { ...uiState, ...patch };
  },
  resolvePosition: () => clampPosition(uiState.x, uiState.y, uiState.open, uiState.width, uiState.height),
  getPanelSize: () => clampPanelSize(uiState.width, uiState.height),
  applyState: () => applyState(),
  scheduleSave: () => stateSaver.scheduleStateSave(),
  syncInteraction: (dragging, resizing, source) => {
    if (panel) {
      panel.classList.toggle('is-dragging', dragging);
      panel.classList.toggle('is-resizing', resizing);
    }
    if (launcher) {
      launcher.classList.toggle('is-dragging', dragging && source === 'launcher');
    }
  },
  setSuppressLauncherClick: (value) => {
    suppressLauncherClick = value;
  }
});

function normalizeLanguage(value) {
  const language = String(value || '').trim();
  const lower = language.toLowerCase();
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant') return 'zh-TW';
  if (lower.startsWith('zh')) return 'zh';
  return 'en';
}

function getFloatingUiText(language = currentLanguage) {
  return FLOATING_UI_TEXT[normalizeLanguage(language)] || FLOATING_UI_TEXT.en;
}

async function getStoredLanguage() {
  try {
    const stored = await chrome.storage.local.get(LANGUAGE_STORAGE_KEY);
    return normalizeLanguage(stored?.[LANGUAGE_STORAGE_KEY] || navigator.language);
  } catch {
    return normalizeLanguage(navigator.language);
  }
}

function applyFloatingUiLanguage(language) {
  currentLanguage = normalizeLanguage(language);
  const copy = getFloatingUiText(currentLanguage);
  if (launcher) {
    launcher.setAttribute('aria-label', copy.launcherLabel);
    launcher.title = copy.launcherLabel;
  }
  if (panel) panel.setAttribute('aria-label', copy.panelLabel);
  if (panelTitle) panelTitle.textContent = copy.title;
  if (collapseButton) {
    collapseButton.setAttribute('aria-label', copy.collapseLabel);
    collapseButton.title = copy.collapseLabel;
  }
  if (closeButton) {
    closeButton.setAttribute('aria-label', copy.closeLabel);
    closeButton.title = copy.closeLabel;
  }
  if (resizeHandle) resizeHandle.title = copy.resizeLabel;
  if (loadingPlaceholder) loadingPlaceholder.textContent = copy.loadingText;
}

function bindLanguageUpdates() {
  if (languageListenerBound || !chrome?.storage?.onChanged) return;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[LANGUAGE_STORAGE_KEY]) return;
    applyFloatingUiLanguage(changes[LANGUAGE_STORAGE_KEY].newValue);
  });
  languageListenerBound = true;
}

function assignRefs(refs) {
  root = refs.root;
  shadow = refs.shadow;
  launcher = refs.launcher;
  panel = refs.panel;
  panelToolbar = refs.panelToolbar;
  panelTitle = refs.panelTitle;
  collapseButton = refs.collapseButton;
  closeButton = refs.closeButton;
  resizeHandle = refs.resizeHandle;
  appHost = refs.appHost;
  loadingPlaceholder = refs.loadingPlaceholder;
}

function createFloatingUi() {
  if (root?.isConnected && shadow && launcher && panel && appHost) return;
  const refs = createFloatingUiShell({
    existingRoot: root,
    onBeforeCreate: () => popupMounter.resetMountPromise()
  });
  assignRefs(refs);
  applyFloatingUiLanguage(currentLanguage);
}

function updatePanelGeometry() {
  if (!panel) return;
  const size = clampPanelSize(uiState.width, uiState.height);
  panel.style.width = `${size.width}px`;
  panel.style.height = `${size.height}px`;
}

function ensureFloatingUiReady() {
  createFloatingUi();
  bindEvents();
}

function applyState() {
  if (!launcher || !panel) return;
  const clamped = clampPosition(uiState.x, uiState.y, uiState.open, uiState.width, uiState.height);
  uiState.x = clamped.x;
  uiState.y = clamped.y;
  updatePanelGeometry();
  launcher.style.left = `${uiState.x}px`;
  launcher.style.top = `${uiState.y}px`;
  panel.style.left = `${uiState.x}px`;
  panel.style.top = `${uiState.y}px`;
  if (uiState.open) {
    launcher.classList.add('xfc-hidden');
    panel.classList.remove('xfc-hidden');
  } else {
    panel.classList.add('xfc-hidden');
    launcher.classList.remove('xfc-hidden');
  }
}

function openPanel() {
  ensureFloatingUiReady();
  uiState.open = true;
  applyState();
  stateSaver.scheduleStateSave();
  popupMounter.ensurePopupAppMounted().catch(() => {});
}

function collapsePanel() {
  if (!launcher || !panel) {
    uiState.open = false;
    stateSaver.scheduleStateSave();
    return;
  }
  uiState.open = false;
  applyState();
  stateSaver.scheduleStateSave();
}

function togglePanel() {
  if (!document.getElementById(ROOT_ID)) {
    openPanel();
    return;
  }
  if (uiState.open) collapsePanel();
  else openPanel();
}

function onLauncherClick(event) {
  if (suppressLauncherClick) {
    suppressLauncherClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  openPanel();
}

function closeFloatingUi() {
  uiState.open = false;
  interactions.clearDragState();
  suppressLauncherClick = false;
  popupMounter.resetMountPromise();
  stateSaver.clearScheduledSave();
  if (root?.isConnected) root.remove();
  root = shadow = launcher = panel = panelToolbar = panelTitle = null;
  collapseButton = closeButton = resizeHandle = appHost = loadingPlaceholder = null;
  stateSaver.scheduleStateSave();
}

function bindEvents() {
  if (!root || !launcher || !panel || !panelToolbar || !collapseButton || !closeButton || !resizeHandle) return;

  if (!root.__xfcElementEventsBound) {
    launcher.addEventListener('click', onLauncherClick);
    launcher.addEventListener('mousedown', (event) => interactions.beginDrag(event, 'launcher'), true);
    panelToolbar.addEventListener('mousedown', (event) => interactions.beginDrag(event, 'panel'), true);
    collapseButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      collapsePanel();
    });
    closeButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeFloatingUi();
    });
    resizeHandle.addEventListener('mousedown', interactions.beginResize, true);
    root.__xfcElementEventsBound = true;
  }

  if (!globalEventsBound) {
    document.addEventListener('mousemove', interactions.onPointerMove, true);
    document.addEventListener('mouseup', interactions.endDrag, true);
    window.addEventListener('blur', interactions.endDrag);
    window.addEventListener('resize', () => {
      applyState();
      stateSaver.scheduleStateSave();
    });
    globalEventsBound = true;
  }
}

function bindMessageListener() {
  if (messageListenerBound || !chrome?.runtime?.onMessage) return;
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.type === 'GET_PAGE_INFO') {
      sendResponse({
        screenName: getCurrentUserScreenName(),
        csrfToken: getCsrfToken(),
        isLoggedIn: isLoggedIn(),
        url: window.location.href
      });
      return true;
    }
    if (request.type === 'TOGGLE_FLOATING_PANEL') {
      togglePanel();
      sendResponse({ success: true, open: uiState.open });
      return true;
    }
    return true;
  });
  messageListenerBound = true;
}

async function init() {
  ensureFloatingUiReady();
  bindLanguageUpdates();
  bindMessageListener();
  applyFloatingUiLanguage(await getStoredLanguage());
  uiState = await restoreUiState(uiState);
  applyState();
  popupMounter.ensurePopupAppMounted().catch(() => {});
  if (isLoggedIn()) {
    chrome.runtime.sendMessage({
      type: 'USER_LOGGED_IN',
      screenName: getCurrentUserScreenName()
    }).catch(() => {});
  }
}

export function bootstrapFloatingPanel() {
  return init().catch((error) => {
    console.error('[Content] Failed to initialize floating panel:', error);
  });
}
