// Popup UI logic for Twitter Assistant

import { t, setLanguage, getLanguage } from '../utils/i18n.js';
import * as storage from '../utils/storage.js';
import { saveQueryIds } from '../utils/api.js';
import { scrollToShowElement } from './scroll.js';
import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';
import { escapeHtml } from './formatters.js';
import { getErrorTitle, getErrorMessage } from './errors.js';
import { createElements } from './dom.js';
import {
  createPopupState,
  clearResultSearchValues as clearPopupStateSearchValues
} from './popup-state.js';
import { createPopupPersistence } from './popup-persistence.js';
import { createHistoryController } from './history-controller.js';
import { createAccountController } from './account-controller.js';
import { createErrorController } from './error-controller.js';
import { createTrackingController } from './tracking-controller.js';
import { createResultsController } from './results-controller.js';
import { createCheckController } from './check-controller.js';
import {
  openExternalUrl as runtimeOpenExternalUrl,
  detectUsername as runtimeDetectUsername,
  startCheck as runtimeStartCheck,
  continueCheck as runtimeContinueCheck,
  stopCheck as runtimeStopCheck,
  getStatus as runtimeGetStatus,
  toggleFloatingPanelOnActiveTab,
  subscribeProgress
} from './runtime-client.js';

const DEFAULT_FLOATING_MODE = new URLSearchParams(window.location.search).get('mode') === 'floating';
let appRoot = document;
let pageDocument = document;
let appWindow = window;
let floatingMode = DEFAULT_FLOATING_MODE;
let appClassTarget = document.body;
let outsideClickTarget = document;
let closeCurrentSurface = () => appWindow.close();
let showSurfaceAlert = (message) => appWindow.alert(message);
let runtimeMessageListenerRegistered = false;
let domHelpers = createElements(document);
let popupPersistence = null;
let historyController = null;
let accountController = null;
let errorController = null;
let trackingController = null;
let resultsController = null;
let checkController = null;

// DOM Elements
const elements = {
  langSelect: null,
  container: null,
  content: null,
  inputGroup: null,
  screenNameInput: null,
  clearInputBtn: null,
  currentAccountAvatar: null,
  currentAccountValue: null,
  currentAccountHandle: null,
  currentAccountSecondary: null,
  refreshAccountBtn: null,
  clearAllDataBtn: null,
  detectBtn: null,
  startBtn: null,
  recentDropdown: null,
  recentList: null,
  clearHistoryBtn: null,
  detectTip: null,
  progressSection: null,
  progressFill: null,
  progressText: null,
  progressActions: null,
  resumeCheckBtn: null,
  errorSection: null,
  errorTitle: null,
  errorMessage: null,
  errorHint: null,
  errorActionBtn: null,
  reportIssueBtn: null,
  confirmDialogBackdrop: null,
  confirmDialog: null,
  confirmDialogTitle: null,
  confirmDialogMessage: null,
  confirmDialogCancelBtn: null,
  confirmDialogConfirmBtn: null,
  resultsSection: null,
  limitWarning: null,
  limitWarningText: null,
  limitWarningLink: null,
  continueCheckBtn: null,
  stats: null,
  totalCount: null,
  mutualCount: null,
  notFollowingCount: null,
  resultsSearchSection: null,
  resultsSearchGroup: null,
  resultsSearchInput: null,
  resultsSearchClearBtn: null,
  filterTabsBar: null,
  filterTabs: null,
  userList: null,
  lastCheckInfo: null,
  emptyState: null,
  versionInfo: null,
  updateLink: null,
  updateMessage: null,
  openFloatingPanelBtn: null,
  mutualTargetsSection: null,
  trackedTargetCount: null,
  pendingTargetCount: null,
  cancelledTargetCount: null,
  trackedTargetsEmpty: null,
  trackedTargetsList: null,
  pendingTargetsList: null,
  cancelledTargetsList: null
};

// State
let currentResults = null;
let currentScanProgress = null;
let currentFilter = 'all';
let isChecking = false;
let lastInputUsername = '';
let isRestoringState = false;
let lastErrorInfo = null;
let currentAccount = null;
let currentAccountError = null;
let isDetectingCurrentAccount = false;
const DEFAULT_ACCOUNT_AVATAR = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22%23eef3f4%22/%3E%3Ccircle cx=%2240%22 cy=%2230%22 r=%2216%22 fill=%22%2399aab5%22/%3E%3Cpath d=%22M14 68c4-13 16-20 26-20s22 7 26 20%22 fill=%22%2399aab5%22/%3E%3C/svg%3E';
const popupStateModel = createPopupState();
const resultSearchValues = popupStateModel.resultSearchValues;
const RESULT_SEARCH_COPY = {
  en: {
    placeholder: 'Search by name or @handle',
    empty: 'No matching users found.',
    emptyList: 'No users in this list.',
    clear: 'Clear search'
  },
  zh: {
    placeholder: '搜索用户名或账号',
    empty: '没有找到匹配的用户。',
    emptyList: '当前列表暂无用户。',
    clear: '清空搜索'
  },
  'zh-TW': {
    placeholder: '搜尋用戶名稱或帳號',
    empty: '沒有找到相符的使用者。',
    emptyList: '目前清單中沒有使用者。',
    clear: '清除搜尋'
  }
};

function resolveCurrentAccountAvatar(profileImage) {
  return accountController?.resolveCurrentAccountAvatar(profileImage) || DEFAULT_ACCOUNT_AVATAR;
}

function query(selector) {
  return domHelpers.query(selector);
}

function queryAll(selector) {
  return domHelpers.queryAll(selector);
}

function getById(id) {
  return domHelpers.getById(id);
}

function isEventInsideSelector(event, selector) {
  return domHelpers.isEventInsideSelector(event, selector);
}

function clearResultSearchValues() {
  clearPopupStateSearchValues(popupStateModel);
}

function renderConfirmDialog() {
  return errorController?.renderConfirmDialog();
}

function closeConfirmDialog(confirmed = false) {
  return errorController?.closeConfirmDialog(confirmed);
}

function openConfirmDialog(options) {
  return errorController?.openConfirmDialog(options) || Promise.resolve(false);
}

async function initializeApp() {
  try {
    initElements();
    const controllerContext = {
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
      openExternalUrl: runtimeOpenExternalUrl,
      runtime: {
        detectUsername: runtimeDetectUsername,
        startCheck: runtimeStartCheck,
        continueCheck: runtimeContinueCheck,
        stopCheck: runtimeStopCheck,
        getStatus: runtimeGetStatus
      },
      getCurrentResults: () => currentResults,
      setCurrentResults: (value) => {
        currentResults = value;
      },
      getCurrentScanProgress: () => currentScanProgress,
      setCurrentScanProgress: (value) => {
        currentScanProgress = value;
      },
      getCurrentFilter: () => currentFilter,
      setCurrentFilter: (value) => {
        currentFilter = value;
      },
      setProgressResumeVisible: (visible) => {
        if (!elements.progressActions) return;
        elements.progressActions.classList.toggle('hidden', !visible);
        if (elements.resumeCheckBtn) {
          elements.resumeCheckBtn.disabled = false;
        }
      },
      isChecking: () => isChecking,
      setIsChecking: (value) => {
        isChecking = value;
      },
      getLastInputUsername: () => lastInputUsername,
      setLastInputUsername: (value) => {
        lastInputUsername = value;
      },
      isRestoringState: () => isRestoringState,
      setIsRestoringState: (value) => {
        isRestoringState = value;
      },
      getLastErrorInfo: () => lastErrorInfo,
      setLastErrorInfo: (value) => {
        lastErrorInfo = value;
      },
      getCurrentAccount: () => currentAccount,
      setCurrentAccount: (value) => {
        currentAccount = value;
      },
      getCurrentAccountError: () => currentAccountError,
      setCurrentAccountError: (value) => {
        currentAccountError = value;
      },
      isDetectingCurrentAccount: () => isDetectingCurrentAccount,
      setIsDetectingCurrentAccount: (value) => {
        isDetectingCurrentAccount = value;
      },
      getResultSearchCopy: () => RESULT_SEARCH_COPY[getLanguage()] || RESULT_SEARCH_COPY.en,
      getResultSearchValue: (filter) => resultSearchValues[filter] || '',
      setResultSearchValue: (filter, value) => {
        resultSearchValues[filter] = value;
      },
      clearResultSearchValues: () => {
        clearPopupStateSearchValues(popupStateModel);
      },
      getScrollHost: () => elements.content,
      getAppClassTarget: () => appClassTarget,
      showSection,
      hideAllSections,
      setScreenNameValue: (value, options = {}) => {
        setInputValue(elements.screenNameInput, value, options);
        updateInputClearState(elements.inputGroup, elements.screenNameInput);
      },
      handleUsernameInputChange: (value) => handleUsernameInputChange(value),
      setFilter: (value) => resultsController?.setFilter(value),
      syncResultsSearchState: () => resultsController?.syncResultsSearchState(),
      showResultsIfCached: (username) => resultsController?.showResultsIfCached(username),
      showResults: () => resultsController?.showResults(),
      refreshCurrentResultsWithTracking: () => trackingController?.refreshCurrentResultsWithTracking(),
      updateStartButtonAvailability: () => updateStartButtonAvailability(),
      detectCurrentAccount: (options) => detectCurrentAccount(options),
      hideRecentDropdown: () => hideRecentDropdown(),
      setRecentUsernames: (value) => {
        recentUsernames = Array.isArray(value) ? value.slice() : [];
      },
      getRecentUsernames: () => recentUsernames,
      setSelectedIndex: (value) => {
        selectedIndex = Number.isInteger(value) ? value : -1;
      },
      getSelectedIndex: () => selectedIndex,
      getCurrentAccountUsername: () => currentResults?.user?.screenName || elements.screenNameInput?.value?.trim?.().replace('@', '') || '',
      showError: (...args) => errorController?.showError(...args),
      openConfirmDialog: (...args) => openConfirmDialog(...args),
      closeConfirmDialog: (...args) => closeConfirmDialog(...args),
      renderConfirmDialog: () => renderConfirmDialog(),
      handleStartCheck: (...args) => checkController?.handleStartCheck(...args),
      schedulePopupStateSave: () => schedulePopupStateSave(),
      updateUI: () => updateUI(),
      hideDetectTip: () => hideDetectTip(),
      showDetectTip: (type) => showDetectTip(type)
    };

    historyController = createHistoryController(controllerContext);
    accountController = createAccountController(controllerContext);
    trackingController = createTrackingController({
      ...controllerContext,
      openExternalUrl: runtimeOpenExternalUrl
    });
    resultsController = createResultsController({
      ...controllerContext,
      trackingController,
      openExternalUrl: runtimeOpenExternalUrl
    });
    errorController = createErrorController({
      ...controllerContext,
      openExternalUrl: runtimeOpenExternalUrl,
      handleStartCheck: () => checkController?.handleStartCheck(),
      getLastErrorInfo: () => lastErrorInfo,
      setLastErrorInfo: (value) => {
        lastErrorInfo = value;
      }
    });
    checkController = createCheckController({
      ...controllerContext,
      openConfirmDialog: (...args) => errorController.openConfirmDialog(...args),
      showError: (...args) => errorController.showError(...args),
      getErrorTitle: (type) => getErrorTitle(type),
      getErrorMessage: (error) => getErrorMessage(error)
    });
    popupPersistence?.dispose?.();
    popupPersistence = createPopupPersistence({
      storage,
      getScreenNameValue: () => elements.screenNameInput?.value?.trim?.().replace('@', '') || '',
      getCurrentFilter: () => currentFilter,
      getScrollTop: () => (elements.content ? elements.content.scrollTop : 0),
      getScrollHost: () => elements.content,
      setScreenNameValue,
      updateInputClearState,
      showResultsIfCached: (username) => resultsController?.showResultsIfCached(username),
      hasRestoredResults: () => Boolean(currentResults),
      setFilter: (filter) => resultsController?.setFilter(filter),
      hideAllSections,
      showSection,
      emptyState: elements.emptyState,
      inputGroup: elements.inputGroup,
      screenNameInput: elements.screenNameInput,
      isChecking: () => isChecking,
      isRestoringState: () => isRestoringState,
      setIsRestoringState: (value) => {
        isRestoringState = value;
      },
      clearResultSearchValues
    });

    await initLanguage();

    await accountController.detectCurrentAccount({ quiet: true, loadCached: false });

    await checkController.loadCachedResults();

    setupEventListeners();

    const hasBackgroundStatus = await checkController.checkRunningStatus();

    if (!hasBackgroundStatus) {
      let restored = false;
      try {
        restored = await restorePopupState();
      } catch (error) {
        console.warn('[PopupState] Failed to restore state during initialization:', error);
      }
      if (!restored) {
        await updateUI();
      }
    }

    lastInputUsername = normalizeUsername(elements.screenNameInput.value);

    if (!floatingMode) {
      checkForUpdates();
    }
  } catch (error) {
    console.error('[Popup] Initialization error:', error);
  }
}

export async function mountPopupApp(options = {}) {
  appRoot = options.root || document;
  pageDocument = options.document || document;
  appWindow = options.window || window;
  floatingMode = options.isFloatingMode ?? DEFAULT_FLOATING_MODE;
  appClassTarget = options.classTarget === undefined ? pageDocument.body : options.classTarget;
  outsideClickTarget = options.outsideClickTarget || pageDocument;
  closeCurrentSurface = options.closeSurface || (() => appWindow.close?.());
  showSurfaceAlert = options.showAlert || ((message) => appWindow.alert?.(message));
  domHelpers = createElements(appRoot);

  isRestoringState = false;
  lastErrorInfo = null;
  lastInputUsername = '';
  clearResultSearchValues();

  await initializeApp();
}

function initElements() {
  elements.langSelect = getById('langSelect');
  elements.container = query('.container');
  elements.content = query('.content');
  elements.inputGroup = query('.input-group');
  elements.screenNameInput = getById('screenNameInput');
  elements.clearInputBtn = getById('clearInputBtn');
  elements.currentAccountAvatar = getById('currentAccountAvatar');
  elements.currentAccountValue = getById('currentAccountValue');
  elements.currentAccountHandle = getById('currentAccountHandle');
  elements.currentAccountSecondary = getById('currentAccountSecondary');
  elements.refreshAccountBtn = getById('refreshAccountBtn');
  elements.clearAllDataBtn = getById('clearAllDataBtn');
  elements.detectBtn = getById('detectBtn');
  elements.startBtn = getById('startBtn');
  elements.recentDropdown = getById('recentDropdown');
  elements.recentList = getById('recentList');
  elements.clearHistoryBtn = getById('clearHistoryBtn');
  elements.detectTip = getById('detectTip');
  elements.progressSection = getById('progressSection');
  elements.progressFill = getById('progressFill');
  elements.progressText = getById('progressText');
  elements.progressActions = getById('progressActions');
  elements.resumeCheckBtn = getById('resumeCheckBtn');
  elements.errorSection = getById('errorSection');
  elements.errorTitle = getById('errorTitle');
  elements.errorMessage = getById('errorMessage');
  elements.errorHint = getById('errorHint');
  elements.errorActionBtn = getById('errorActionBtn');
  elements.reportIssueBtn = getById('reportIssueBtn');
  elements.confirmDialogBackdrop = getById('confirmDialogBackdrop');
  elements.confirmDialog = getById('confirmDialog');
  elements.confirmDialogTitle = getById('confirmDialogTitle');
  elements.confirmDialogMessage = getById('confirmDialogMessage');
  elements.confirmDialogCancelBtn = getById('confirmDialogCancelBtn');
  elements.confirmDialogConfirmBtn = getById('confirmDialogConfirmBtn');
  elements.resultsSection = getById('resultsSection');
  elements.limitWarning = getById('limitWarning');
  elements.limitWarningText = getById('limitWarningText');
  elements.limitWarningLink = getById('limitWarningLink');
  elements.continueCheckBtn = getById('continueCheckBtn');
  elements.stats = query('.stats');
  elements.totalCount = getById('totalCount');
  elements.mutualCount = getById('mutualCount');
  elements.notFollowingCount = getById('notFollowingCount');
  elements.resultsSearchSection = getById('resultsSearchSection');
  elements.resultsSearchGroup = getById('resultsSearchGroup');
  elements.resultsSearchInput = getById('resultsSearchInput');
  elements.resultsSearchClearBtn = getById('resultsSearchClearBtn');
  elements.filterTabsBar = query('.filter-tabs');
  elements.filterTabs = queryAll('.filter-tab');
  elements.userList = getById('userList');
  elements.lastCheckInfo = getById('lastCheckInfo');
  elements.emptyState = getById('emptyState');
  elements.versionInfo = getById('versionInfo');
  elements.updateLink = getById('updateLink');
  elements.updateMessage = getById('updateMessage');
  elements.serverNotification = getById('serverNotification');
  elements.openFloatingPanelBtn = getById('openFloatingPanelBtn');
  elements.mutualTargetsSection = getById('mutualTargetsSection');
  elements.trackedTargetCount = getById('trackedTargetCount');
  elements.pendingTargetCount = getById('pendingTargetCount');
  elements.cancelledTargetCount = getById('cancelledTargetCount');
  elements.trackedTargetsEmpty = getById('trackedTargetsEmpty');
  elements.trackedTargetsList = getById('trackedTargetsList');
  elements.pendingTargetsList = getById('pendingTargetsList');
  elements.cancelledTargetsList = getById('cancelledTargetsList');
}

async function initLanguage() {
  const savedLang = await storage.getLanguage();
  setLanguage(savedLang);
  elements.langSelect.value = savedLang;
  updateTranslations();
}

function updateStartButtonAvailability() {
  return accountController?.updateStartButtonAvailability();
}

function renderCurrentAccountState() {
  return accountController?.renderCurrentAccountState();
}

function setCurrentAccountState(account, error = null) {
  return accountController?.setCurrentAccountState(account, error);
}

async function detectCurrentAccount({ quiet = false, loadCached = true } = {}) {
  return await accountController?.detectCurrentAccount({ quiet, loadCached });
}

function setupEventListeners() {
  // Language change
  elements.langSelect.addEventListener('change', async (e) => {
    const lang = e.target.value;
    setLanguage(lang);
    await storage.setLanguage(lang);
    updateTranslations();
  });

  // Detect username button
  elements.detectBtn.addEventListener('click', () => accountController?.handleDetectUsername());
  if (elements.refreshAccountBtn) {
    elements.refreshAccountBtn.addEventListener('click', async () => {
      await accountController?.detectCurrentAccount({ quiet: false, loadCached: true });
    });
  }
  if (elements.clearAllDataBtn) {
    elements.clearAllDataBtn.addEventListener('click', () => checkController?.handleClearAllData());
  }

  // Clear input button
  elements.clearInputBtn.addEventListener('click', async () => {
    setScreenNameValue('');
    hideRecentDropdown();
    handleUsernameInputChange('');
    await updateUI();
    elements.screenNameInput.focus();
    schedulePopupStateSave();
  });

  // Start check button
  elements.startBtn.addEventListener('click', () => checkController?.handleStartCheck());

  // Keyboard navigation for recent list
  elements.screenNameInput.addEventListener('keydown', (e) => {
    const dropdown = elements.recentDropdown;
    const isDropdownVisible = !dropdown.classList.contains('hidden');

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (isDropdownVisible) {
        navigateRecentList(1);
      } else {
        showRecentDropdown(elements.screenNameInput.value);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (isDropdownVisible) {
        navigateRecentList(-1);
      }
    } else if (e.key === 'Enter') {
      if (isDropdownVisible && historyController?.getSelectedIndex?.() >= 0) {
        e.preventDefault();
        selectCurrentItem();
      } else if (!isChecking) {
        hideRecentDropdown();
        checkController?.handleStartCheck();
      }
    } else if (e.key === 'Escape') {
      hideRecentDropdown();
    }
  });

  // Show recent dropdown on input focus
  elements.screenNameInput.addEventListener('focus', () => {
    showRecentDropdown(elements.screenNameInput.value);
  });

  // Filter recent list as user types, and update UI when input changes
  elements.screenNameInput.addEventListener('input', async (e) => {
    const rawValue = e.target.value;
    const inputValue = rawValue.trim();
    historyController?.handleUsernameInputChange(normalizeUsername(rawValue));
    showRecentDropdown(rawValue);
    updateInputClearState(elements.inputGroup, elements.screenNameInput);

    if (!inputValue) {
      // Hide results if input is cleared
      hideAllSections();
      showSection(elements.emptyState);
    } else {
      // Check if typed username matches cached results
      await resultsController?.showResultsIfCached(inputValue);
    }
    schedulePopupStateSave();
  });

  // Hide dropdown when clicking outside
  outsideClickTarget.addEventListener('click', (e) => {
    if (!isEventInsideSelector(e, '.input-wrapper')) {
      hideRecentDropdown();
    }
  });

  // Clear history button
  elements.clearHistoryBtn.addEventListener('click', () => checkController?.handleClearHistory());

  if (elements.confirmDialogCancelBtn) {
    elements.confirmDialogCancelBtn.addEventListener('click', () => {
      errorController?.closeConfirmDialog(false);
    });
  }

  if (elements.confirmDialogConfirmBtn) {
    elements.confirmDialogConfirmBtn.addEventListener('click', () => {
      errorController?.closeConfirmDialog(true);
    });
  }

  if (elements.confirmDialogBackdrop) {
    elements.confirmDialogBackdrop.addEventListener('click', (event) => {
      if (event.target === elements.confirmDialogBackdrop) {
        errorController?.closeConfirmDialog(false);
      }
    });
  }

  pageDocument.addEventListener('keydown', (event) => {
    if (!errorController?.hasOpenConfirmDialog?.()) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      errorController?.closeConfirmDialog(false);
      return;
    }

    if (event.key === 'Enter' && event.target !== elements.confirmDialogCancelBtn) {
      event.preventDefault();
      errorController?.closeConfirmDialog(true);
    }
  });

  if (elements.resultsSearchInput) {
    elements.resultsSearchInput.addEventListener('input', () => {
      resultsController?.setCurrentFilterSearchValue(elements.resultsSearchInput.value);
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      if (elements.userList) {
        elements.userList.scrollTop = 0;
      }
      resultsController?.renderUserList();
      schedulePopupStateSave();
    });

    elements.resultsSearchInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !elements.resultsSearchInput.value) {
        return;
      }

      event.preventDefault();
      resultsController?.setCurrentFilterSearchValue('');
      setInputValue(elements.resultsSearchInput, '', { moveCaret: false });
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      resultsController?.renderUserList();
      schedulePopupStateSave();
    });
  }

  if (elements.resultsSearchClearBtn) {
    elements.resultsSearchClearBtn.addEventListener('click', () => {
      resultsController?.setCurrentFilterSearchValue('');
      setInputValue(elements.resultsSearchInput, '', { moveCaret: false });
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      elements.resultsSearchInput.focus();
      if (elements.userList) {
        elements.userList.scrollTop = 0;
      }
      resultsController?.renderUserList();
      schedulePopupStateSave();
    });
  }

  if (elements.filterTabsBar) {
    elements.filterTabsBar.addEventListener('wheel', (event) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
        return;
      }

      if (elements.filterTabsBar.scrollWidth <= elements.filterTabsBar.clientWidth) {
        return;
      }

      event.preventDefault();
      elements.filterTabsBar.scrollLeft += event.deltaY;
    }, { passive: false });
  }

  // Floating panel button
  if (elements.openFloatingPanelBtn) {
    if (floatingMode) {
      elements.openFloatingPanelBtn.classList.add('hidden');
    } else {
      elements.openFloatingPanelBtn.addEventListener('click', async () => {
        try {
          const opened = await toggleFloatingPanelOnActiveTab();

          if (!opened) {
            showSurfaceAlert(t('floatingPanelOnPageOnly'));
            return;
          }

          closeCurrentSurface();
        } catch (error) {
          console.error('[Popup] Failed to open floating panel:', error);
          showSurfaceAlert(t('floatingPanelOpenFailed'));
        }
      });
    }
  }

  // Continue check button
  elements.continueCheckBtn.addEventListener('click', () => checkController?.handleContinueCheck());
  if (elements.resumeCheckBtn) {
    elements.resumeCheckBtn.addEventListener('click', () => checkController?.handleContinueCheck());
  }

  // Filter tabs
  elements.filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const filter = tab.dataset.filter;
      resultsController?.setFilter(filter);
    });
  });

  // Stats click -> filter + scroll to list
  const statItems = elements.stats ? elements.stats.querySelectorAll('.stat-item') : [];
  statItems.forEach(item => {
    item.addEventListener('click', (event) => {
      resultsController?.handleStatsClick(event);
    });
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        resultsController?.handleStatsClick(e);
      }
    });
  });

  // Listen for progress updates from background
  if (!runtimeMessageListenerRegistered) {
    subscribeProgress((message) => {
      checkController?.handleProgressUpdate(message);
    });
    runtimeMessageListenerRegistered = true;
  }

  // Save scroll position
  if (elements.content) {
    elements.content.addEventListener('scroll', schedulePopupStateSave);
  }
}

// Recent usernames state
let recentUsernames = [];
let selectedIndex = -1; // For keyboard navigation

async function loadRecentUsernames() {
  recentUsernames = await historyController.loadRecentUsernames();
  selectedIndex = historyController.getSelectedIndex();
  return recentUsernames;
}

function showRecentDropdown(filterText = '') {
  historyController.showRecentDropdown(filterText);
  recentUsernames = historyController.getRecentUsernames();
  selectedIndex = historyController.getSelectedIndex();
}

function hideRecentDropdown() {
  historyController.hideRecentDropdown();
  selectedIndex = historyController.getSelectedIndex();
}

function navigateRecentList(direction) {
  historyController.navigateRecentList(direction);
  selectedIndex = historyController.getSelectedIndex();
}

function selectCurrentItem() {
  historyController.selectCurrentItem();
  recentUsernames = historyController.getRecentUsernames();
  selectedIndex = historyController.getSelectedIndex();
}

function filterRecentUsernames(filterText) {
  return historyController?.filterRecentUsernames(filterText) || [];
}

function renderRecentList(usernames) {
  historyController?.renderRecentList(usernames);
  recentUsernames = historyController?.getRecentUsernames?.() || recentUsernames;
  selectedIndex = historyController?.getSelectedIndex?.() ?? selectedIndex;
}

function renderMutualTargetSections() {
  return trackingController?.renderMutualTargetSections?.();
}

function setScreenNameValue(value, options = {}) {
  historyController?.setScreenNameValue(value, options);
}

function handleUsernameInputChange(normalizedUsername) {
  historyController?.handleUsernameInputChange(normalizedUsername);
}

function resetViewForUsernameChange() {
  historyController?.resetViewForUsernameChange();
}

function schedulePopupStateSave() {
  popupPersistence?.schedulePopupStateSave();
}

async function restorePopupState() {
  return await popupPersistence?.restorePopupState();
}

async function handleClearHistory() {
  return await checkController?.handleClearHistory();
}

async function handleClearAllData() {
  return await checkController?.handleClearAllData();
}

function showDetectTip(type) {
  return accountController?.showDetectTip(type);
}

function hideDetectTip() {
  return accountController?.hideDetectTip();
}

function renderUserList() {
  return resultsController?.renderUserList();
}

/* Legacy renderUserList body retained temporarily during staged cleanup.
      <div class="user-actions">
        ${allowTrackingToggle ? `
          <button
            class="target-toggle-btn ${getTrackedTargetForUser(user, trackingTargets) ? 'is-tracked' : ''}"
            type="button"
            data-target-screen-name="${escapeHtml(user.screenName)}"
            data-target-user-id="${escapeHtml(user.id || '')}"
          >
            ${escapeHtml(getTrackedTargetForUser(user, trackingTargets) ? t('trackedTarget') : t('trackTarget'))}
          </button>
        ` : ''}
        <span class="user-status ${user.followedBy ? 'status-mutual' : 'status-not-following'}">
          ${user.followedBy ? '🟢' : '🔴'}
        </span>
        <span class="user-arrow">›</span>
      </div>
    </div>
  `).join('');

*/

function hideAllSections() {
  elements.progressSection.classList.add('hidden');
  elements.errorSection.classList.add('hidden');
  elements.resultsSection.classList.add('hidden');
  elements.emptyState.classList.add('hidden');
}

function showSection(section) {
  section.classList.remove('hidden');
}

async function updateUI() {
  // Don't update UI if a check is running
  if (isChecking) {
    return;
  }

  hideAllSections();

  const screenName = elements.screenNameInput.value.trim();

  if (!screenName) {
    showSection(elements.emptyState);
  } else {
    // Show cached results if available for this username
    await resultsController?.showResultsIfCached(screenName);
  }

  schedulePopupStateSave();
}

function updateTranslations() {
  queryAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  });
  if (!floatingMode && pageDocument?.title !== undefined) {
    pageDocument.title = t('appTitle');
  }
  refreshLimitWarningText();
  refreshErrorText();
  renderCurrentAccountState();
  renderConfirmDialog();
  resultsController?.syncResultsSearchState();

  if (currentResults && !elements.resultsSection.classList.contains('hidden')) {
    renderUserList();
    renderMutualTargetSections();
  }
}

function refreshLimitWarningText() {
  elements.limitWarning.classList.add('hidden');
  elements.continueCheckBtn.classList.add('hidden');
}

function refreshErrorText() {
  return errorController?.refreshErrorText();
}

// Version Check
const APP_VERSION = '1.0.0'; // Fallback version for web

async function checkForUpdates() {
  try {
    // Get current version from manifest (Chrome extension) or fallback
    let currentVersion = APP_VERSION;

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
      const manifest = chrome.runtime.getManifest();
      currentVersion = manifest.version;
    }

    // Show current version immediately
    if (elements.versionInfo) {
      elements.versionInfo.textContent = `v${currentVersion}`;
    }

    const apiUrl = `https://version-check.x-follow-checker.com/is-latest-version?v=${currentVersion}`;

    const response = await fetch(apiUrl);

    if (!response.ok) {
      return;
    }

    const data = await response.json();

    // Show server notification if available (independent of version status)
    if (elements.serverNotification && data.notificationMessage && data.notificationMessage.trim()) {
      // Wrap in marquee span for scrolling animation
      elements.serverNotification.innerHTML = `<span class="marquee-content">${escapeHtml(data.notificationMessage)}</span>`;
      elements.serverNotification.classList.remove('hidden');
    }

    // Save query IDs if provided by server (for dynamic updates)
    if (data.queryIds && Object.keys(data.queryIds).length > 0) {
      await saveQueryIds(data.queryIds);
    }

    // Handle isLatest as boolean true, string "true", or number 1
    const isLatest = data.isLatest === true || data.isLatest === 'true' || data.isLatest === 1;

    if (isLatest) {
      // Already on latest version
      const latestText = t('latestVersion');
      if (elements.versionInfo) {
        elements.versionInfo.textContent = `v${currentVersion} ${latestText}`;
        elements.versionInfo.classList.add('version-latest');
      }
    } else if (data.downloadUrl && elements.updateMessage && elements.updateLink) {
      // New version available - show update link
      elements.updateMessage.textContent = t('newVersionAvailable', {
        version: data.latestVersion || 'new'
      });
      elements.updateLink.href = data.downloadUrl;
      elements.updateLink.classList.remove('hidden');
    }
  } catch (error) {
    console.error('[VersionCheck] Error:', error);
    console.error('[VersionCheck] Error message:', error.message);
    console.error('[VersionCheck] Error stack:', error.stack);
  }
}
