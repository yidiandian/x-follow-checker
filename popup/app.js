// Popup bootstrap shell: mount surface, wire modules, run init sequence.
// Business logic lives in foundation modules and *-controller.js files.

import { t, setLanguage } from '../utils/i18n.js';
import * as storage from '../utils/storage.js';
import { normalizeUsername } from './input-utils.js';
import { createElements } from './dom.js';
import { createPopupState } from './popup-state.js';
import { wirePopupControllers } from './app-wiring.js';
import { bindAppEvents } from './app-events.js';
import { checkForUpdates } from './version-check.js';

const DEFAULT_FLOATING_MODE = new URLSearchParams(window.location.search).get('mode') === 'floating';

let pageDocument = document;
let appWindow = window;
let floatingMode = DEFAULT_FLOATING_MODE;
let appClassTarget = document.body;
let outsideClickTarget = document;
let closeCurrentSurface = () => appWindow.close();
let showSurfaceAlert = (message) => appWindow.alert(message);

let state = createPopupState();
let elements = null;
let dom = null;
let session = null;

function hideAllSections() {
  elements?.progressSection?.classList.add('hidden');
  elements?.errorSection?.classList.add('hidden');
  elements?.resultsSection?.classList.add('hidden');
  elements?.emptyState?.classList.add('hidden');
}

function showSection(section) {
  section?.classList.remove('hidden');
}

function setProgressResumeVisible(visible) {
  if (!elements?.progressActions) return;
  elements.progressActions.classList.toggle('hidden', !visible);
  if (elements.resumeCheckBtn) elements.resumeCheckBtn.disabled = false;
}

function refreshLimitWarningText() {
  elements?.limitWarning?.classList.add('hidden');
  elements?.continueCheckBtn?.classList.add('hidden');
}

async function updateUI() {
  if (state.isChecking) return;
  hideAllSections();
  const screenName = elements.screenNameInput?.value?.trim() || '';
  if (!screenName) {
    showSection(elements.emptyState);
  } else {
    await session?.resultsController?.showResultsIfCached(screenName);
  }
  session?.popupPersistence?.schedulePopupStateSave();
}

function updateTranslations() {
  dom?.queryAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  if (!floatingMode && pageDocument?.title !== undefined) {
    pageDocument.title = t('appTitle');
  }
  refreshLimitWarningText();
  session?.errorController?.refreshErrorText();
  session?.accountController?.renderCurrentAccountState();
  session?.errorController?.renderConfirmDialog();
  session?.resultsController?.syncResultsSearchState();
  if (state.currentResults && elements?.resultsSection && !elements.resultsSection.classList.contains('hidden')) {
    session?.resultsController?.renderUserList();
    session?.trackingController?.renderMutualTargetSections();
  }
}

async function initializeApp(appRoot) {
  try {
    session?.popupPersistence?.dispose?.();

    dom = createElements(appRoot);
    elements = dom.elements;
    session = wirePopupControllers({
      state,
      elements,
      appWindow,
      pageDocument,
      appClassTarget,
      hideAllSections,
      showSection,
      setProgressResumeVisible,
      updateUI
    });

    const savedLang = await storage.getLanguage();
    setLanguage(savedLang);
    if (elements.langSelect) elements.langSelect.value = savedLang;
    updateTranslations();

    await session.accountController.detectCurrentAccount({ quiet: true, loadCached: false });
    await session.checkController.loadCachedResults();

    bindAppEvents({
      elements,
      dom,
      state,
      t,
      floatingMode,
      outsideClickTarget,
      pageDocument,
      closeCurrentSurface,
      showSurfaceAlert,
      historyController: session.historyController,
      accountController: session.accountController,
      errorController: session.errorController,
      resultsController: session.resultsController,
      checkController: session.checkController,
      popupPersistence: session.popupPersistence,
      hideAllSections,
      showSection,
      updateUI,
      updateTranslations
    });

    const hasBackgroundStatus = await session.checkController.checkRunningStatus();
    if (!hasBackgroundStatus) {
      let restored = false;
      try {
        restored = await session.popupPersistence.restorePopupState();
      } catch (error) {
        console.warn('[PopupState] Failed to restore state during initialization:', error);
      }
      if (!restored) await updateUI();
    }

    state.lastInputUsername = normalizeUsername(elements.screenNameInput?.value || '');
    if (!floatingMode) {
      checkForUpdates({ elements, t });
    }
  } catch (error) {
    console.error('[Popup] Initialization error:', error);
  }
}

export async function mountPopupApp(options = {}) {
  const appRoot = options.root || document;
  pageDocument = options.document || document;
  appWindow = options.window || window;
  floatingMode = options.isFloatingMode ?? DEFAULT_FLOATING_MODE;
  appClassTarget = options.classTarget === undefined ? pageDocument.body : options.classTarget;
  outsideClickTarget = options.outsideClickTarget || pageDocument;
  closeCurrentSurface = options.closeSurface || (() => appWindow.close?.());
  showSurfaceAlert = options.showAlert || ((message) => appWindow.alert?.(message));
  state = createPopupState();
  await initializeApp(appRoot);
}
