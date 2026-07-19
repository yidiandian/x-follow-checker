import * as storage from '../utils/storage.js';
import { t, getLanguage, setLanguage } from '../utils/i18n.js';
import { scrollToShowElement } from './scroll.js';
import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';
import { escapeHtml } from './formatters.js';
import { getErrorTitle, getErrorMessage } from './errors.js';
import { clearResultSearchValues } from './popup-state.js';
import { createPopupPersistence } from './popup-persistence.js';
import { createHistoryController } from './history-controller.js';
import { createAccountController } from './account-controller.js';
import { createErrorController } from './error-controller.js';
import { createTrackingController } from './tracking-controller.js';
import { createResultsController } from './results-controller.js';
import { createCheckController } from './check-controller.js';
import {
  openExternalUrl,
  detectUsername,
  startCheck,
  continueCheck,
  stopCheck,
  getStatus
} from './runtime-client.js';

function stateField(state, name) {
  return {
    get: () => state[name],
    set: (value) => {
      state[name] = value;
    }
  };
}

/**
 * Wire popup controllers + persistence against a shared state object.
 * Controllers are late-bound through the returned bag so circular deps stay safe.
 */
export function wirePopupControllers({
  state,
  elements,
  appWindow,
  pageDocument,
  appClassTarget,
  hideAllSections,
  showSection,
  setProgressResumeVisible,
  updateUI
}) {
  const bag = {
    historyController: null,
    accountController: null,
    errorController: null,
    trackingController: null,
    resultsController: null,
    checkController: null,
    popupPersistence: null
  };

  const fields = [
    'currentResults',
    'currentScanProgress',
    'currentFilter',
    'lastInputUsername',
    'lastErrorInfo',
    'currentAccount',
    'currentAccountError'
  ];

  const ctx = {
    elements,
    storage,
    t,
    getLanguage,
    setLanguage,
    normalizeUsername,
    setInputValue,
    updateInputClearState,
    escapeHtml,
    scrollToShowElement,
    getErrorTitle,
    getErrorMessage,
    appWindow,
    pageDocument,
    openExternalUrl,
    runtime: { detectUsername, startCheck, continueCheck, stopCheck, getStatus },
    isChecking: () => state.isChecking,
    setIsChecking: (value) => {
      state.isChecking = value;
    },
    isRestoringState: () => state.isRestoringState,
    setIsRestoringState: (value) => {
      state.isRestoringState = value;
    },
    isDetectingCurrentAccount: () => state.isDetectingCurrentAccount,
    setIsDetectingCurrentAccount: (value) => {
      state.isDetectingCurrentAccount = value;
    },
    getResultSearchValue: (filter) => state.resultSearchValues[filter] || '',
    setResultSearchValue: (filter, value) => {
      state.resultSearchValues[filter] = value;
    },
    clearResultSearchValues: () => clearResultSearchValues(state),
    getScrollHost: () => elements.content,
    getAppClassTarget: () => appClassTarget,
    showSection,
    hideAllSections,
    setProgressResumeVisible,
    updateUI,
    setScreenNameValue: (value, options) => bag.historyController?.setScreenNameValue(value, options),
    handleUsernameInputChange: (value) => bag.historyController?.handleUsernameInputChange(value),
    hideRecentDropdown: () => bag.historyController?.hideRecentDropdown(),
    setRecentUsernames: (value) => bag.historyController?.setRecentUsernames(value),
    getRecentUsernames: () => bag.historyController?.getRecentUsernames() || [],
    setFilter: (value) => bag.resultsController?.setFilter(value),
    syncResultsSearchState: () => bag.resultsController?.syncResultsSearchState(),
    showResultsIfCached: (username) => bag.resultsController?.showResultsIfCached(username),
    showResults: () => bag.resultsController?.showResults(),
    refreshCurrentResultsWithTracking: () => bag.trackingController?.refreshCurrentResultsWithTracking(),
    updateStartButtonAvailability: () => bag.accountController?.updateStartButtonAvailability(),
    detectCurrentAccount: (options) => bag.accountController?.detectCurrentAccount(options),
    hideDetectTip: () => bag.accountController?.hideDetectTip(),
    showDetectTip: (type) => bag.accountController?.showDetectTip(type),
    getCurrentAccountUsername: () => (
      state.currentResults?.user?.screenName
      || elements.screenNameInput?.value?.trim?.().replace('@', '')
      || ''
    ),
    showError: (...args) => bag.errorController?.showError(...args),
    openConfirmDialog: (...args) => bag.errorController?.openConfirmDialog(...args),
    closeConfirmDialog: (...args) => bag.errorController?.closeConfirmDialog(...args),
    renderConfirmDialog: () => bag.errorController?.renderConfirmDialog(),
    handleStartCheck: (...args) => bag.checkController?.handleStartCheck(...args),
    schedulePopupStateSave: () => bag.popupPersistence?.schedulePopupStateSave()
  };

  for (const name of fields) {
    const access = stateField(state, name);
    const suffix = name[0].toUpperCase() + name.slice(1);
    ctx[`get${suffix}`] = access.get;
    ctx[`set${suffix}`] = access.set;
  }

  bag.historyController = createHistoryController(ctx);
  bag.accountController = createAccountController(ctx);
  bag.trackingController = createTrackingController({ ...ctx, openExternalUrl });
  bag.resultsController = createResultsController({
    ...ctx,
    trackingController: bag.trackingController,
    openExternalUrl
  });
  bag.errorController = createErrorController({
    ...ctx,
    openExternalUrl,
    handleStartCheck: () => bag.checkController?.handleStartCheck()
  });
  bag.checkController = createCheckController({
    ...ctx,
    openConfirmDialog: (...args) => bag.errorController.openConfirmDialog(...args),
    showError: (...args) => bag.errorController.showError(...args)
  });

  bag.popupPersistence = createPopupPersistence({
    storage,
    getScreenNameValue: () => elements.screenNameInput?.value?.trim?.().replace('@', '') || '',
    getCurrentFilter: () => state.currentFilter,
    getScrollTop: () => elements.content?.scrollTop || 0,
    getScrollHost: () => elements.content,
    setScreenNameValue: (value, options) => bag.historyController.setScreenNameValue(value, options),
    updateInputClearState,
    showResultsIfCached: (username) => bag.resultsController.showResultsIfCached(username),
    hasRestoredResults: () => Boolean(state.currentResults),
    setFilter: (filter) => bag.resultsController.setFilter(filter),
    hideAllSections,
    showSection,
    emptyState: elements.emptyState,
    inputGroup: elements.inputGroup,
    screenNameInput: elements.screenNameInput,
    isChecking: () => state.isChecking,
    isRestoringState: () => state.isRestoringState,
    setIsRestoringState: (value) => {
      state.isRestoringState = value;
    },
    clearResultSearchValues: () => clearResultSearchValues(state)
  });

  return bag;
}
