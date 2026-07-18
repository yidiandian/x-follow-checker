// Popup UI logic for Twitter Assistant

import { t, setLanguage, getLanguage } from '../utils/i18n.js';
import * as storage from '../utils/storage.js';
import { saveQueryIds } from '../utils/api.js';
import { scrollToShowElement } from './scroll.js';
import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';
import { escapeHtml } from './formatters.js';
import { getErrorTitle, getErrorMessage } from './errors.js';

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
let currentFilter = 'all';
let isChecking = false;
let lastInputUsername = '';
let popupStateSaveTimer = null;
let isRestoringState = false;
let lastErrorInfo = null;
let currentAccount = null;
let currentAccountError = null;
let isDetectingCurrentAccount = false;
let confirmDialogState = null;
let confirmDialogResolver = null;
let confirmDialogPreviousFocus = null;
const DEFAULT_ACCOUNT_AVATAR = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22%23eef3f4%22/%3E%3Ccircle cx=%2240%22 cy=%2230%22 r=%2216%22 fill=%22%2399aab5%22/%3E%3Cpath d=%22M14 68c4-13 16-20 26-20s22 7 26 20%22 fill=%22%2399aab5%22/%3E%3C/svg%3E';
const SEARCHABLE_FILTERS = new Set([
  'notFollowing',
  'trackedTargets',
  'pendingTargets',
  'cancelledTargets'
]);
const resultSearchValues = {
  notFollowing: '',
  trackedTargets: '',
  pendingTargets: '',
  cancelledTargets: ''
};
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
  const avatar = String(profileImage || '').trim();
  if (!avatar || /default_profile/i.test(avatar)) {
    return DEFAULT_ACCOUNT_AVATAR;
  }
  return avatar;
}

async function openExternalUrl(url) {
  if (!url) return;

  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
    return;
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'OPEN_URL', url });
      if (response?.success) {
        return;
      }
    } catch {
      // Fall back to window.open below.
    }
  }

  appWindow.open?.(url, '_blank', 'noopener,noreferrer');
}

function query(selector) {
  return appRoot.querySelector(selector);
}

function queryAll(selector) {
  return appRoot.querySelectorAll(selector);
}

function getById(id) {
  return appRoot.querySelector(`#${id}`);
}

function isEventInsideSelector(event, selector) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  if (path.length) {
    return path.some((node) => node?.matches?.(selector));
  }

  return Boolean(event.target?.closest?.(selector));
}

function getResultSearchCopy() {
  return RESULT_SEARCH_COPY[getLanguage()] || RESULT_SEARCH_COPY.en;
}

function isSearchableFilter(filter = currentFilter) {
  return SEARCHABLE_FILTERS.has(filter);
}

function normalizeSearchText(value) {
  return String(value || '')
    .trim()
    .replace(/^[@\uFF20]+/, '')
    .toLowerCase();
}

function clearResultSearchValues() {
  Object.keys(resultSearchValues).forEach((filter) => {
    resultSearchValues[filter] = '';
  });
}

function renderConfirmDialog() {
  if (!elements.confirmDialogBackdrop || !elements.confirmDialogTitle || !elements.confirmDialogMessage) {
    return;
  }

  if (!confirmDialogState) {
    elements.confirmDialogBackdrop.classList.add('hidden');
    return;
  }

  elements.confirmDialogTitle.textContent = t(confirmDialogState.titleKey);
  elements.confirmDialogMessage.textContent = t(
    confirmDialogState.messageKey,
    confirmDialogState.messageParams || {}
  );
  elements.confirmDialogCancelBtn.textContent = t(confirmDialogState.cancelKey || 'cancelAction');
  elements.confirmDialogConfirmBtn.textContent = t(confirmDialogState.confirmKey || 'clearAllData');
  elements.confirmDialogBackdrop.classList.remove('hidden');
}

function closeConfirmDialog(confirmed = false) {
  if (!confirmDialogState && !confirmDialogResolver) {
    return;
  }

  const resolver = confirmDialogResolver;
  confirmDialogState = null;
  confirmDialogResolver = null;
  renderConfirmDialog();

  if (confirmDialogPreviousFocus?.focus) {
    confirmDialogPreviousFocus.focus();
  }
  confirmDialogPreviousFocus = null;

  resolver?.(confirmed);
}

function openConfirmDialog(options) {
  if (!elements.confirmDialogBackdrop || !elements.confirmDialogCancelBtn || !elements.confirmDialogConfirmBtn) {
    return Promise.resolve(confirm(t(options.messageKey, options.messageParams || {})));
  }

  if (confirmDialogResolver) {
    closeConfirmDialog(false);
  }

  confirmDialogPreviousFocus = pageDocument.activeElement;
  confirmDialogState = {
    titleKey: options.titleKey,
    messageKey: options.messageKey,
    messageParams: options.messageParams || null,
    confirmKey: options.confirmKey || 'clearAllData',
    cancelKey: options.cancelKey || 'cancelAction'
  };
  renderConfirmDialog();

  requestAnimationFrame(() => {
    elements.confirmDialogCancelBtn.focus();
  });

  return new Promise((resolve) => {
    confirmDialogResolver = resolve;
  });
}

async function initializeApp() {
  try {
    initElements();

    await initLanguage();

    await detectCurrentAccount({ quiet: true, loadCached: false });

    await loadCachedResults();

    setupEventListeners();

    await checkRunningStatus();

    let restored = false;
    try {
      restored = await restorePopupState();
    } catch (error) {
      console.warn('[PopupState] Failed to restore state during initialization:', error);
    }
    if (!restored) {
      await updateUI();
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

  popupStateSaveTimer = null;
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
  if (!elements.startBtn) return;
  if (isChecking) {
    elements.startBtn.disabled = false;
    return;
  }
  elements.startBtn.disabled = isDetectingCurrentAccount || !currentAccount?.screenName;
}

function renderCurrentAccountState() {
  if (!elements.currentAccountValue || !elements.currentAccountSecondary) {
    return;
  }

  if (elements.currentAccountAvatar) {
    elements.currentAccountAvatar.onerror = () => {
      elements.currentAccountAvatar.onerror = null;
      elements.currentAccountAvatar.src = DEFAULT_ACCOUNT_AVATAR;
    };
    elements.currentAccountAvatar.src = resolveCurrentAccountAvatar(currentAccount?.profileImage);
    elements.currentAccountAvatar.alt = currentAccount?.name || currentAccount?.screenName || 'Current account avatar';
  }

  if (elements.currentAccountHandle) {
    elements.currentAccountHandle.classList.remove('hidden');
  }
  elements.currentAccountSecondary.classList.remove('is-error', 'hidden');

  if (isDetectingCurrentAccount) {
    elements.currentAccountValue.textContent = t('currentAccountDetecting');
    if (elements.currentAccountHandle) {
      elements.currentAccountHandle.textContent = '@loading';
    }
    elements.currentAccountSecondary.textContent = '';
    elements.currentAccountSecondary.classList.add('hidden');
  } else if (currentAccount?.screenName) {
    elements.currentAccountValue.textContent = currentAccount.name || currentAccount.screenName;
    if (elements.currentAccountHandle) {
      elements.currentAccountHandle.textContent = `@${currentAccount.screenName}`;
    }
    elements.currentAccountSecondary.textContent = '';
    elements.currentAccountSecondary.classList.add('hidden');
  } else {
    elements.currentAccountValue.textContent = t('currentAccountUnknown');
    if (elements.currentAccountHandle) {
      elements.currentAccountHandle.textContent = '';
      elements.currentAccountHandle.classList.add('hidden');
    }
    elements.currentAccountSecondary.textContent = currentAccountError?.type === 'NOT_AUTHENTICATED'
      ? t('currentAccountUnknownDesc')
      : (currentAccountError?.message || t('currentAccountUnknownDesc'));
    elements.currentAccountSecondary.classList.add('is-error');
  }

  if (elements.refreshAccountBtn) {
    elements.refreshAccountBtn.disabled = isDetectingCurrentAccount;
    elements.refreshAccountBtn.textContent = isDetectingCurrentAccount
      ? t('detecting')
      : t('refreshAccount');
  }

  updateStartButtonAvailability();
}

function setCurrentAccountState(account, error = null) {
  currentAccount = account ? {
    screenName: account.screenName,
    name: account.name || account.displayName || '',
    profileImage: account.profileImage || account.avatarUrl || ''
  } : null;
  currentAccountError = error;

  if (currentAccount?.screenName) {
    setScreenNameValue(currentAccount.screenName);
    handleUsernameInputChange(normalizeUsername(currentAccount.screenName));
  } else {
    setScreenNameValue('');
    handleUsernameInputChange('');
  }

  renderCurrentAccountState();
}

async function detectCurrentAccount({ quiet = false, loadCached = true } = {}) {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
    setCurrentAccountState(null, { type: 'API_ERROR', message: t('detectTipError') });
    return null;
  }

  isDetectingCurrentAccount = true;
  hideDetectTip();
  renderCurrentAccountState();

  try {
    const response = await chrome.runtime.sendMessage({ type: 'DETECT_USERNAME' });

    if (response.success && response.data?.screenName) {
      setCurrentAccountState(response.data, null);
      if (loadCached) {
        await showResultsIfCached(response.data.screenName);
      }
      schedulePopupStateSave();
      return response.data;
    }

    const error = response?.error || {
      type: 'API_ERROR',
      message: t('detectTipError')
    };
    setCurrentAccountState(null, error);

    if (!quiet) {
      showDetectTip(error.type === 'NOT_AUTHENTICATED' ? 'notLoggedIn' : 'error');
    }

    return null;
  } catch (error) {
    console.error('[Detect] Error:', error);
    setCurrentAccountState(null, {
      type: 'API_ERROR',
      message: error.message || t('detectTipError')
    });

    if (!quiet) {
      showDetectTip('error');
    }

    return null;
  } finally {
    isDetectingCurrentAccount = false;
    renderCurrentAccountState();
  }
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
  elements.detectBtn.addEventListener('click', handleDetectUsername);
  if (elements.refreshAccountBtn) {
    elements.refreshAccountBtn.addEventListener('click', async () => {
      await detectCurrentAccount({ quiet: false, loadCached: true });
    });
  }
  if (elements.clearAllDataBtn) {
    elements.clearAllDataBtn.addEventListener('click', handleClearAllData);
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
  elements.startBtn.addEventListener('click', handleStartCheck);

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
      if (isDropdownVisible && selectedIndex >= 0) {
        e.preventDefault();
        selectCurrentItem();
      } else if (!isChecking) {
        hideRecentDropdown();
        handleStartCheck();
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
    handleUsernameInputChange(normalizeUsername(rawValue));
    showRecentDropdown(rawValue);
    updateInputClearState(elements.inputGroup, elements.screenNameInput);

    if (!inputValue) {
      // Hide results if input is cleared
      hideAllSections();
      showSection(elements.emptyState);
    } else {
      // Check if typed username matches cached results
      await showResultsIfCached(inputValue);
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
  elements.clearHistoryBtn.addEventListener('click', handleClearHistory);

  if (elements.confirmDialogCancelBtn) {
    elements.confirmDialogCancelBtn.addEventListener('click', () => {
      closeConfirmDialog(false);
    });
  }

  if (elements.confirmDialogConfirmBtn) {
    elements.confirmDialogConfirmBtn.addEventListener('click', () => {
      closeConfirmDialog(true);
    });
  }

  if (elements.confirmDialogBackdrop) {
    elements.confirmDialogBackdrop.addEventListener('click', (event) => {
      if (event.target === elements.confirmDialogBackdrop) {
        closeConfirmDialog(false);
      }
    });
  }

  pageDocument.addEventListener('keydown', (event) => {
    if (!confirmDialogState) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      closeConfirmDialog(false);
      return;
    }

    if (event.key === 'Enter' && event.target !== elements.confirmDialogCancelBtn) {
      event.preventDefault();
      closeConfirmDialog(true);
    }
  });

  if (elements.resultsSearchInput) {
    elements.resultsSearchInput.addEventListener('input', () => {
      setCurrentFilterSearchValue(elements.resultsSearchInput.value);
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      if (elements.userList) {
        elements.userList.scrollTop = 0;
      }
      renderUserList();
      schedulePopupStateSave();
    });

    elements.resultsSearchInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !elements.resultsSearchInput.value) {
        return;
      }

      event.preventDefault();
      setCurrentFilterSearchValue('');
      setInputValue(elements.resultsSearchInput, '', { moveCaret: false });
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      renderUserList();
      schedulePopupStateSave();
    });
  }

  if (elements.resultsSearchClearBtn) {
    elements.resultsSearchClearBtn.addEventListener('click', () => {
      setCurrentFilterSearchValue('');
      setInputValue(elements.resultsSearchInput, '', { moveCaret: false });
      updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
      elements.resultsSearchInput.focus();
      if (elements.userList) {
        elements.userList.scrollTop = 0;
      }
      renderUserList();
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
          const [activeTab] = await chrome.tabs.query({
            active: true,
            currentWindow: true
          });

          const tabUrl = activeTab?.url || '';
          const isXPage = /^https:\/\/(www\.)?(x|twitter)\.com\//i.test(tabUrl);

          if (!activeTab?.id || !isXPage) {
            showSurfaceAlert(t('floatingPanelOnPageOnly'));
            return;
          }

          const response = await chrome.tabs.sendMessage(activeTab.id, {
            type: 'TOGGLE_FLOATING_PANEL'
          });

          if (!response?.success) {
            throw new Error('Floating panel message was not acknowledged');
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
  elements.continueCheckBtn.addEventListener('click', handleContinueCheck);

  // Filter tabs
  elements.filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const filter = tab.dataset.filter;
      setFilter(filter);
    });
  });

  // Stats click -> filter + scroll to list
  const statItems = elements.stats ? elements.stats.querySelectorAll('.stat-item') : [];
  statItems.forEach(item => {
    item.addEventListener('click', handleStatsClick);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleStatsClick(e);
      }
    });
  });

  // Listen for progress updates from background
  if (!runtimeMessageListenerRegistered) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'PROGRESS_UPDATE') {
        handleProgressUpdate(message);
      }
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
  recentUsernames = await storage.getRecentUsernames();

  // Pre-fill with last selected username, or fall back to most recent from history
  if (!elements.screenNameInput.value) {
    const lastSelected = await storage.getLastSelectedUsername();

    if (lastSelected) {
      setScreenNameValue(lastSelected);
    } else if (recentUsernames.length > 0) {
      setScreenNameValue(recentUsernames[0]);
    }
  }
  updateInputClearState(elements.inputGroup, elements.screenNameInput);
}

function showRecentDropdown(filterText = '') {
  if (recentUsernames.length === 0) return;

  const filtered = filterRecentUsernames(filterText);
  if (filtered.length === 0) {
    hideRecentDropdown();
    return;
  }

  selectedIndex = -1; // Reset selection
  renderRecentList(filtered);
  elements.recentDropdown.classList.remove('hidden');
}

function hideRecentDropdown() {
  elements.recentDropdown.classList.add('hidden');
  selectedIndex = -1;
}

function navigateRecentList(direction) {
  const items = elements.recentList.querySelectorAll('.recent-item');
  if (items.length === 0) return;

  // Remove current selection
  items.forEach(item => item.classList.remove('selected'));

  // Calculate new index
  selectedIndex += direction;
  if (selectedIndex < 0) selectedIndex = items.length - 1;
  if (selectedIndex >= items.length) selectedIndex = 0;

  // Add selection to new item
  items[selectedIndex].classList.add('selected');
  items[selectedIndex].scrollIntoView({ block: 'nearest' });
}

function selectCurrentItem() {
  const items = elements.recentList.querySelectorAll('.recent-item');
  if (selectedIndex >= 0 && selectedIndex < items.length) {
    const username = items[selectedIndex].dataset.username;
    setScreenNameValue(username);
    hideRecentDropdown();

    handleUsernameInputChange(normalizeUsername(username));

    // Save as last selected username
    storage.setLastSelectedUsername(username);

    // Show cached results if available for this username
    showResultsIfCached(username);
    schedulePopupStateSave();
  }
}

function filterRecentUsernames(filterText) {
  if (!filterText) return recentUsernames;

  const query = filterText.toLowerCase().replace('@', '');
  return recentUsernames.filter(username =>
    username.toLowerCase().startsWith(query)
  );
}

function renderRecentList(usernames) {
  elements.recentList.innerHTML = usernames.map(username => `
    <div class="recent-item" data-username="${username}">
      <span class="recent-item-text">${username}</span>
      <button class="recent-item-delete" data-username="${username}" title="Delete">×</button>
    </div>
  `).join('');

  // Add click handlers for selecting username
  elements.recentList.querySelectorAll('.recent-item').forEach(item => {
    item.addEventListener('click', (e) => {
      // Don't trigger if clicking on delete button
      if (e.target.classList.contains('recent-item-delete')) return;

      const selectedUsername = item.dataset.username;
      setScreenNameValue(selectedUsername);
      hideRecentDropdown();

      handleUsernameInputChange(normalizeUsername(selectedUsername));

      // Save as last selected username
      storage.setLastSelectedUsername(selectedUsername);

      // Check if we have cached results for this username - show immediately if match
      showResultsIfCached(selectedUsername);
      schedulePopupStateSave();
    });
  });

  // Add click handlers for delete buttons
  elements.recentList.querySelectorAll('.recent-item-delete').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation(); // Prevent triggering the parent click
      const usernameToDelete = btn.dataset.username;

      // Confirm before deleting
      if (!confirm(t('confirmDeleteUsername', { username: usernameToDelete }))) {
        return;
      }

      // Delete username and all related data
      const updatedList = await storage.deleteUsername(usernameToDelete);
      recentUsernames = updatedList;

      // Clear input and results if deleted username was current
      const currentInput = elements.screenNameInput.value.trim().toLowerCase();
      if (currentInput === usernameToDelete.toLowerCase()) {
        setScreenNameValue('');
        currentResults = null;
        hideAllSections();
        showSection(elements.emptyState);
      }

      // Re-render the list or hide if empty
      if (recentUsernames.length === 0) {
        hideRecentDropdown();
      } else {
        renderRecentList(filterRecentUsernames(elements.screenNameInput.value));
      }
    });
  });
}

function getCurrentAccountUsername() {
  return currentResults?.user?.screenName || elements.screenNameInput.value.trim().replace('@', '');
}

function formatDateTime(value) {
  if (!value) return t('never');
  return new Date(value).toLocaleString();
}

function getMutualTrackingState() {
  return currentResults?.mutualTracking || {
    targets: [],
    pendingTargets: [],
    cancelledTargets: [],
    stats: {
      totalTargets: 0,
      pendingTargets: 0,
      cancelledTargets: 0
    }
  };
}

function getTrackedTargetForUser(user, targets = null) {
  const source = targets || getMutualTrackingState().targets;
  const screenName = normalizeUsername(user?.screenName || '');

  return source.find((target) => {
    if (target.targetUserId && user?.id) {
      return target.targetUserId === user.id;
    }
    return normalizeUsername(target.screenName) === screenName;
  }) || null;
}

function findUserInCurrentResults(userId, screenName) {
  const allUsers = currentResults?.following || [];
  return allUsers.find((user) => {
    if (userId && user.id) {
      return user.id === userId;
    }
    return normalizeUsername(user.screenName) === normalizeUsername(screenName);
  }) || null;
}

async function refreshCurrentResultsWithTracking() {
  if (!currentResults) return;
  currentResults = await storage.prepareResultsWithMutualTracking(currentResults);
}

async function toggleTrackedTarget(userId, screenName) {
  const accountUsername = getCurrentAccountUsername();
  const user = findUserInCurrentResults(userId, screenName);

  if (!accountUsername || !user) {
    return;
  }

  await storage.toggleMutualTarget(accountUsername, user);
  await refreshCurrentResultsWithTracking();
  showResults();
}

async function removeTrackedTarget(targetKey) {
  const accountUsername = getCurrentAccountUsername();
  if (!accountUsername || !targetKey) {
    return;
  }

  await storage.removeMutualTarget(accountUsername, targetKey);
  await refreshCurrentResultsWithTracking();
  showResults();
}

function getTrackedTargetStatus(target) {
  const state = storage.getMutualTargetState(target);

  switch (state) {
    case 'inactive':
      return {
        label: t('noLongerFollowingTarget'),
        className: 'inactive'
      };
    case 'mutual':
      return {
        label: t('currentMutualTarget'),
        className: 'mutual'
      };
    case 'cancelled':
      return {
        label: t('currentCancelledTarget'),
        className: 'cancelled'
      };
    case 'pending':
    default:
      return {
        label: t('currentPendingTarget'),
        className: 'pending'
      };
  }
}

function getCurrentFilterDataset() {
  const tracking = getMutualTrackingState();

  switch (currentFilter) {
    case 'mutual':
      return {
        type: 'users',
        items: currentResults?.mutual || []
      };
    case 'notFollowing':
      return {
        type: 'users',
        items: currentResults?.notFollowingBack || []
      };
    case 'trackedTargets':
      return {
        type: 'tracking',
        items: tracking.targets || []
      };
    case 'pendingTargets':
      return {
        type: 'tracking',
        items: tracking.pendingTargets || []
      };
    case 'cancelledTargets':
      return {
        type: 'tracking',
        items: tracking.cancelledTargets || []
      };
    case 'all':
    default:
      return {
        type: 'users',
        items: currentResults?.following || []
      };
  }
}

function getCurrentFilterSearchValue(filter = currentFilter) {
  if (!isSearchableFilter(filter)) {
    return '';
  }

  return resultSearchValues[filter] || '';
}

function setCurrentFilterSearchValue(value, filter = currentFilter) {
  if (!isSearchableFilter(filter)) {
    return;
  }

  resultSearchValues[filter] = String(value || '');
}

function syncResultsSearchState() {
  if (!elements.resultsSearchSection || !elements.resultsSearchInput) {
    return;
  }

  const shouldShow = Boolean(currentResults) && isSearchableFilter(currentFilter);
  elements.resultsSearchSection.classList.toggle('hidden', !shouldShow);

  if (!shouldShow) {
    elements.resultsSearchInput.value = '';
    if (elements.resultsSearchGroup) {
      elements.resultsSearchGroup.classList.remove('has-value');
    }
    return;
  }

  const copy = getResultSearchCopy();
  const currentValue = getCurrentFilterSearchValue();
  setInputValue(elements.resultsSearchInput, currentValue, { moveCaret: false });
  elements.resultsSearchInput.placeholder = copy.placeholder;
  elements.resultsSearchInput.setAttribute('aria-label', copy.placeholder);

  if (elements.resultsSearchClearBtn) {
    elements.resultsSearchClearBtn.title = copy.clear;
    elements.resultsSearchClearBtn.setAttribute('aria-label', copy.clear);
  }

  updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
}

function getFilteredDatasetItems(currentDataset) {
  const items = Array.isArray(currentDataset?.items) ? currentDataset.items : [];
  const query = normalizeSearchText(getCurrentFilterSearchValue());

  if (!query) {
    return items;
  }

  return items.filter((item) => {
    const searchTerms = currentDataset.type === 'tracking'
      ? [
          item.displayName,
          item.name,
          item.screenName,
          item.username,
          item.handle,
          item.targetScreenName,
          item.targetUsername,
          item.note,
          item.targetKey ? String(item.targetKey).replace(/^screen:/i, '') : '',
          item.profileUrl,
          item.url
        ]
      : [
          item.name,
          item.displayName,
          item.screenName,
          item.username,
          item.handle,
          item.profileUrl,
          item.url
        ];

    return searchTerms.some((term) => normalizeSearchText(term).includes(query));
  });
}

function getCurrentListEmptyMessage(hasActiveSearch, datasetType) {
  const copy = getResultSearchCopy();

  if (hasActiveSearch) {
    return copy.empty;
  }

  if (datasetType === 'tracking') {
    return t('emptyTrackedTargets');
  }

  return copy.emptyList;
}

function renderTrackingList(container, targets, emptyMessage = t('emptyTrackedTargets')) {
  if (!container) return;

  if (!targets.length) {
    container.innerHTML = `<div class="tracking-list-empty">${escapeHtml(emptyMessage)}</div>`;
    return;
  }

  container.innerHTML = targets.map((target) => {
    const status = getTrackedTargetStatus(target);
    const metaLines = [
      t('trackedSince', { time: formatDateTime(target.addedAt) })
    ];

    if (target.firstObservedMutualAt) {
      metaLines.push(t('firstObservedMutual', { time: formatDateTime(target.firstObservedMutualAt) }));
    }

    if (target.lastUnfollowedAfterMutualAt) {
      metaLines.push(t('observedUnfollowedAt', { time: formatDateTime(target.lastUnfollowedAfterMutualAt) }));
    }

    return `
      <div class="tracking-item" data-target-key="${escapeHtml(target.targetKey)}" data-screen-name="${escapeHtml(target.screenName)}">
        <img
          class="tracking-item-avatar"
          src="${target.profileImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'}"
          alt="${escapeHtml(target.displayName || target.screenName)}"
          onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'"
        >
        <div class="tracking-item-body">
          <div class="tracking-item-top">
            <div class="tracking-item-name">
              <div class="tracking-item-display">${escapeHtml(target.displayName || target.screenName)}</div>
              <div class="tracking-item-screen">@${escapeHtml(target.screenName)}</div>
            </div>
            <span class="tracking-status ${status.className}">${escapeHtml(status.label)}</span>
          </div>
          <div class="tracking-meta">
            ${metaLines.map((line) => `<div class="tracking-meta-line">${escapeHtml(line)}</div>`).join('')}
          </div>
          <div class="tracking-item-actions">
            <button class="tracking-open-btn" type="button" data-open-profile="${escapeHtml(target.screenName)}">${escapeHtml(t('viewProfile'))}</button>
            <button class="tracking-remove-btn" type="button" data-remove-target="${escapeHtml(target.targetKey)}">${escapeHtml(t('removeTarget'))}</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-open-profile]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      const screenName = button.dataset.openProfile;
      await openExternalUrl(`https://x.com/${screenName}`);
    });
  });

  container.querySelectorAll('[data-remove-target]').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      await removeTrackedTarget(button.dataset.removeTarget);
    });
  });
}

function renderMutualTargetSections() {
  const tracking = getMutualTrackingState();
  const totalTargets = tracking.stats.totalTargets || 0;
  const pendingTargets = tracking.stats.pendingTargets || 0;
  const cancelledTargets = tracking.stats.cancelledTargets || 0;

  elements.trackedTargetCount.textContent = totalTargets;
  elements.pendingTargetCount.textContent = pendingTargets;
  elements.cancelledTargetCount.textContent = cancelledTargets;

  if (totalTargets === 0) {
    elements.trackedTargetsEmpty.classList.remove('hidden');
  } else {
    elements.trackedTargetsEmpty.classList.add('hidden');
  }

  renderTrackingList(elements.trackedTargetsList, tracking.targets || []);
  renderTrackingList(elements.pendingTargetsList, tracking.pendingTargets || []);
  renderTrackingList(elements.cancelledTargetsList, tracking.cancelledTargets || []);
}

// Show cached results immediately if available for this username
async function showResultsIfCached(username) {
  const normalizedInput = normalizeUsername(username);

  // Try to get cached results for this specific username
  const cached = await storage.getCachedResults(normalizedInput);

  if (cached) {
    currentResults = await storage.prepareResultsWithMutualTracking(cached);
    showResults();
  } else {
    // No cache for this username - show empty state
    currentResults = null;
    hideAllSections();
    showSection(elements.emptyState);
    schedulePopupStateSave();
  }
}

function setScreenNameValue(value, options = {}) {
  setInputValue(elements.screenNameInput, value, options);
  updateInputClearState(elements.inputGroup, elements.screenNameInput);
}

function handleUsernameInputChange(normalizedUsername) {
  if (normalizedUsername === lastInputUsername) {
    return;
  }

  lastInputUsername = normalizedUsername;
  resetViewForUsernameChange();
}

function resetViewForUsernameChange() {
  currentResults = null;
  clearResultSearchValues();
  syncResultsSearchState();

  if (currentFilter !== 'all') {
    setFilter('all');
  }

  if (elements.content) {
    elements.content.scrollTop = 0;
  }
}

function schedulePopupStateSave() {
  if (isRestoringState) return;
  if (popupStateSaveTimer) {
    clearTimeout(popupStateSaveTimer);
  }
  popupStateSaveTimer = setTimeout(() => {
    savePopupState().catch(error => {
      console.warn('[PopupState] Failed to save state:', error);
    });
  }, 200);
}

async function savePopupState() {
  if (isRestoringState || isChecking) return;
  const screenName = elements.screenNameInput.value.trim().replace('@', '');

  const state = {
    version: 1,
    screenName,
    filter: currentFilter,
    scrollTop: elements.content ? elements.content.scrollTop : 0,
    timestamp: Date.now()
  };

  await storage.setPopupUiState(state);
}

async function restorePopupState() {
  if (isChecking) return false;

  const state = await storage.getPopupUiState();
  if (!state || !state.screenName) {
    return false;
  }

  const inputUsername = elements.screenNameInput.value.trim().replace('@', '');
  if (inputUsername && inputUsername.toLowerCase() !== state.screenName.toLowerCase()) {
    return false;
  }

  if (!inputUsername) {
    setScreenNameValue(state.screenName);
  } else {
    updateInputClearState(elements.inputGroup, elements.screenNameInput);
  }

  isRestoringState = true;
  await showResultsIfCached(state.screenName);

  if (!currentResults) {
    isRestoringState = false;
    return false;
  }

  setFilter(state.filter || 'all');

  if (elements.content) {
    requestAnimationFrame(() => {
      elements.content.scrollTop = state.scrollTop || 0;
    });
  }

  isRestoringState = false;
  return true;
}

async function handleClearHistory() {
  if (confirm(t('clearHistoryConfirm'))) {
    await storage.clearUsernameHistory();
    await storage.clearCachedResults();
    await storage.remove(storage.STORAGE_KEYS.LAST_SELECTED_USERNAME);
    await storage.clearPopupUiState();

    recentUsernames = [];
    currentResults = null;
    clearResultSearchValues();

    hideRecentDropdown();
    hideAllSections();
    showSection(elements.emptyState);
    setScreenNameValue('');
    elements.lastCheckInfo.textContent = '';
    lastInputUsername = '';
    await detectCurrentAccount({ quiet: true, loadCached: false });
  }
}

async function handleClearAllData() {
  const confirmed = await openConfirmDialog({
    titleKey: 'clearAllData',
    messageKey: 'clearAllDataConfirm',
    confirmKey: 'clearAllData',
    cancelKey: 'cancelAction'
  });

  if (!confirmed) {
    return;
  }

  await storage.clearAllUserData();
  await storage.clearPopupUiState();

  recentUsernames = [];
  currentResults = null;
  clearResultSearchValues();

  hideRecentDropdown();
  hideAllSections();
  showSection(elements.emptyState);
  setScreenNameValue('');
  elements.lastCheckInfo.textContent = '';
  lastInputUsername = '';
  await detectCurrentAccount({ quiet: true, loadCached: false });
}

async function handleDetectUsername() {
  await detectCurrentAccount({ quiet: false, loadCached: true });
}

function showDetectTip(type) {
  const tip = elements.detectTip;

  if (type === 'notLoggedIn') {
    // Create clickable login link
    const loginLink = `<a href="https://x.com/login" target="_blank">${t('loginToX')}</a>`;
    tip.innerHTML = t('detectTipNotLoggedIn', { loginLink: loginLink });
  } else {
    tip.textContent = t('detectTipError');
  }

  tip.classList.remove('hidden');
}

function hideDetectTip() {
  elements.detectTip.classList.add('hidden');
}

async function handleStartCheck() {
  let screenName = currentAccount?.screenName || elements.screenNameInput.value.trim().replace('@', '');

  if (!screenName) {
    const detected = await detectCurrentAccount({ quiet: false, loadCached: false });
    screenName = detected?.screenName || '';
  }

  hideRecentDropdown();

  if (isChecking) {
    // Stop current check
    chrome.runtime.sendMessage({ type: 'STOP_CHECK' });
    setCheckingState(false);
    await updateUI();
    return;
  }

  if (!screenName) {
    const error = currentAccountError || {
      type: 'NOT_AUTHENTICATED',
      message: t('currentAccountUnknownDesc')
    };
    showError(
      error.type,
      getErrorTitle(error.type),
      getErrorMessage(error),
      { error }
    );
    return;
  }

  // Save as last selected username when starting check
  await storage.setLastSelectedUsername(screenName);

  setCheckingState(true);
  hideAllSections();

  // Reset progress bar before showing
  elements.progressFill.style.width = '0%';
  showSection(elements.progressSection);
  updateProgress(5, t('loading'));

  let cancelled = false;

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'START_CHECK',
      screenName: screenName
    });

    if (response.success) {
      currentResults = response.data;
      await refreshCurrentResultsWithTracking();
      // Save username to history on successful check
      await storage.addRecentUsername(screenName);
      recentUsernames = await storage.getRecentUsernames();
      showResults();
    } else if (response.error?.message === 'Check cancelled') {
      cancelled = true;
    } else {
      showError(
        response.error.type,
        getErrorTitle(response.error.type),
        getErrorMessage(response.error),
        { error: response.error }
      );
    }
  } catch (error) {
    showError('error', t('error'), error.message, { titleKey: 'error' });
  } finally {
    setCheckingState(false);
    if (cancelled) {
      await updateUI();
    }
  }
}

async function handleContinueCheck() {
  if (isChecking) return;

  // Get current count before continuing
  const existingCount = currentResults?.stats?.total || 0;

  // Update button state to show loading
  const continueBtn = elements.continueCheckBtn;
  continueBtn.innerHTML = `<span class="spinner-small"></span>${t('checking')}`;
  continueBtn.disabled = true;

  setCheckingState(true);

  // Show progress section with current count
  hideAllSections();
  // Reset progress bar before showing
  elements.progressFill.style.width = '0%';
  showSection(elements.progressSection);
  updateProgress(5, t('continuingFrom', { count: existingCount }));

  let cancelled = false;

  try {
    // Get current username from input or cached results
    const username = elements.screenNameInput.value.trim().replace('@', '') ||
                     currentResults?.user?.screenName;

    const response = await chrome.runtime.sendMessage({
      type: 'CONTINUE_CHECK',
      username: username
    });

    if (response.success) {
      currentResults = response.data;
      await refreshCurrentResultsWithTracking();
      showResults();
    } else if (response.error?.message === 'Check cancelled') {
      cancelled = true;
    } else {
      showError(
        response.error.type,
        getErrorTitle(response.error.type),
        getErrorMessage(response.error),
        { error: response.error }
      );
    }
  } catch (error) {
    showError('error', t('error'), error.message, { titleKey: 'error' });
  } finally {
    setCheckingState(false);
    continueBtn.textContent = t('continueCheck');
    continueBtn.disabled = false;
    if (cancelled) {
      await updateUI();
    }
  }
}

function handleProgressUpdate(message) {
  switch (message.status) {
    case 'getting_user_info':
      updateProgress(5, t('loading'));
      break;

    case 'fetching_following':
      // Calculate progress based on current batch (max 1000 per batch)
      let progressPercent;

      if (message.loaded <= 1000) {
        // First batch: progress toward min(totalEstimate, 1000)
        const target = Math.min(message.totalEstimate || 1000, 1000);
        progressPercent = (message.loaded / target) * 100;
      } else {
        // Continue batch: progress within this batch of 1000
        // loaded is cumulative, so use modulo to get progress in current batch
        const remainder = message.loaded % 1000;
        // If remainder is 0, we just hit a boundary (1000, 2000, etc.) = 100%
        progressPercent = remainder === 0 ? 100 : (remainder / 1000) * 100;
      }

      // Cap at 95% until complete
      const percent = Math.min(95, progressPercent);
      updateProgress(percent, t('loadingProgress', { count: message.loaded }));
      break;

    case 'completed':
      currentResults = message.results;
      // Save username to history on successful check
      if (currentResults?.user?.screenName) {
        storage.addRecentUsername(currentResults.user.screenName).then(() => {
          storage.getRecentUsernames().then(usernames => {
            recentUsernames = usernames;
          });
        });
      }
      refreshCurrentResultsWithTracking()
        .then(() => {
          showResults();
          setCheckingState(false);
        })
        .catch((error) => {
          console.error('[Popup] Failed to refresh tracking state:', error);
          showResults();
          setCheckingState(false);
        });
      break;

    case 'error':
      showError(
        message.error.type,
        getErrorTitle(message.error.type),
        getErrorMessage(message.error),
        { error: message.error }
      );
      setCheckingState(false);
      break;
  }
}

function setCheckingState(checking) {
  isChecking = checking;
  const btnText = elements.startBtn.querySelector('.btn-text');
  const btnLoading = elements.startBtn.querySelector('.btn-loading');

  if (checking) {
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
    elements.screenNameInput.disabled = true;
  } else {
    btnText.classList.remove('hidden');
    btnLoading.classList.add('hidden');
    elements.screenNameInput.disabled = false;
  }

  updateStartButtonAvailability();
}

function updateProgress(percent, text) {
  elements.progressFill.style.width = `${percent}%`;
  elements.progressText.textContent = text;
}

function showError(type, title, message, options = {}) {
  lastErrorInfo = {
    type,
    title,
    message,
    error: options.error || null,
    titleKey: options.titleKey,
    messageKey: options.messageKey
  };

  renderErrorState(lastErrorInfo);
}

function renderErrorState(state, options = {}) {
  if (!state) return;
  const { skipSectionReset = false } = options;

  if (!skipSectionReset) {
    hideAllSections();
    showSection(elements.errorSection);
  } else {
    elements.errorSection.classList.remove('hidden');
  }

  const resolvedTitle = state.titleKey
    ? t(state.titleKey)
    : state.error
      ? getErrorTitle(state.error.type || state.type)
      : (state.title || t('error'));

  const resolvedMessage = state.messageKey
    ? t(state.messageKey)
    : state.error
      ? getErrorMessage(state.error)
      : (state.message || t('unexpectedError'));

  elements.errorTitle.textContent = resolvedTitle;
  elements.errorMessage.textContent = resolvedMessage;

  // Reset buttons and hint
  elements.errorActionBtn.classList.add('hidden');
  elements.reportIssueBtn.classList.add('hidden');
  elements.errorHint.classList.add('hidden');

  if (state.type === 'INPUT_REQUIRED') {
    return;
  }

  const effectiveType = state.error?.type || state.type;

  // Show action button for specific errors
  if (effectiveType === 'NOT_AUTHENTICATED') {
    elements.errorActionBtn.textContent = t('openX');
    elements.errorActionBtn.classList.remove('hidden');
    elements.errorActionBtn.onclick = async () => {
      await openExternalUrl('https://x.com/login');
    };
    // Show username input reminder
    elements.errorHint.textContent = t('alsoInputUsername');
    elements.errorHint.classList.remove('hidden');
  } else if (effectiveType === 'RATE_LIMITED') {
    elements.errorActionBtn.textContent = t('retry');
    elements.errorActionBtn.classList.remove('hidden');
    elements.errorActionBtn.onclick = handleStartCheck;
  } else {
    // For unexpected errors (API_ERROR, NETWORK_ERROR, etc.)
    elements.errorActionBtn.textContent = t('retry');
    elements.errorActionBtn.classList.remove('hidden');
    elements.errorActionBtn.onclick = handleStartCheck;

    // Show report issue button for unexpected errors
    elements.reportIssueBtn.classList.remove('hidden');
    elements.reportIssueBtn.onclick = async () => {
      const issueTitle = encodeURIComponent(`Error: ${resolvedMessage}`);
      const issueBody = encodeURIComponent(`**Error Type:** ${effectiveType}\n**Error Message:** ${resolvedMessage}\n\n**Steps to reproduce:**\n1. \n\n**Browser:** ${navigator.userAgent}`);
      await openExternalUrl(`https://github.com/huangsen365/x-follow-checker/issues/new?title=${issueTitle}&body=${issueBody}`);
    };
  }
}

function handleStatsClick(event) {
  if (!currentResults) return;
  const filter = event.currentTarget.dataset.filter || 'all';
  setFilter(filter);
  scrollToShowElement(elements.userList, elements.content);
}

function showResults() {
  hideAllSections();
  showSection(elements.resultsSection);

  if (!currentResults) return;

  // Show/hide limit warning and continue button
  if (currentResults.hitLimit) {
    elements.limitWarningText.textContent = t('limitReached');
    elements.limitWarningLink.textContent = t('requestMoreQuota');

    // Show continue button if there's more data to fetch
    if (currentResults.hasMore) {
      elements.continueCheckBtn.classList.remove('hidden');
      elements.continueCheckBtn.textContent = t('continueCheck');
    } else {
      elements.continueCheckBtn.classList.add('hidden');
    }

    // Create GitHub issue URL with prefilled content
    const issueTitle = encodeURIComponent('Request: Extra Quota for More Than 1000 Users');
    const issueBody = encodeURIComponent(`## Request for Extra Quota

**Username:** @${currentResults.user?.screenName || 'unknown'}
**Following Count:** ${currentResults.user?.followingCount || 'unknown'}
**Currently Loaded:** ${currentResults.stats?.total || 'unknown'}

### Reason
I need to check more than 1,000 following users.

### Additional Information
(Please describe why you need extra quota)

`);
    elements.limitWarningLink.href = `https://github.com/huangsen365/x-follow-checker/issues/new?title=${issueTitle}&body=${issueBody}`;
    elements.limitWarning.classList.remove('hidden');

    // Expand popup height to accommodate warning
    if (appClassTarget) {
      appClassTarget.classList.add('limit-warning-visible');
    }
    if (elements.container) {
      elements.container.classList.add('limit-warning-visible');
    }
  } else {
    elements.limitWarning.classList.add('hidden');
    elements.continueCheckBtn.classList.add('hidden');

    // Restore normal popup height
    if (appClassTarget) {
      appClassTarget.classList.remove('limit-warning-visible');
    }
    if (elements.container) {
      elements.container.classList.remove('limit-warning-visible');
    }
  }

  // Update stats
  elements.totalCount.textContent = currentResults.stats.total;
  elements.mutualCount.textContent = currentResults.stats.mutualCount;
  elements.notFollowingCount.textContent = currentResults.stats.notFollowingBackCount;

  // Update last check info
  const lastCheck = currentResults.timestamp ? new Date(currentResults.timestamp) : new Date();
  elements.lastCheckInfo.textContent = t('lastChecked', {
    time: lastCheck.toLocaleString()
  });

  syncResultsSearchState();

  // Render user list
  renderUserList();
  renderMutualTargetSections();

  schedulePopupStateSave();
}

function setFilter(filter) {
  currentFilter = filter;

  elements.filterTabs.forEach(tab => {
    const isActive = tab.dataset.filter === filter;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
    tab.setAttribute('tabindex', isActive ? '0' : '-1');

    if (isActive) {
      tab.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest'
      });
    }
  });

  syncResultsSearchState();
  renderUserList();
  schedulePopupStateSave();
}

function renderUserList() {
  if (!currentResults) return;

  const trackingTargets = getMutualTrackingState().targets;
  const currentDataset = getCurrentFilterDataset();
  const datasetItems = getFilteredDatasetItems(currentDataset);
  const hasActiveSearch = normalizeSearchText(getCurrentFilterSearchValue()).length > 0;
  const allowTrackingToggle = currentFilter === 'notFollowing';

  elements.userList.classList.toggle('is-tracking-list', currentDataset.type === 'tracking');

  if (currentDataset.type === 'tracking') {
    renderTrackingList(
      elements.userList,
      datasetItems,
      getCurrentListEmptyMessage(hasActiveSearch, 'tracking')
    );
    return;
  }

  const users = datasetItems;

  if (!users.length) {
    elements.userList.innerHTML = `<div class="user-list-empty">${escapeHtml(getCurrentListEmptyMessage(hasActiveSearch, 'users'))}</div>`;
    return;
  }

  elements.userList.innerHTML = users.map(user => `
    <div class="user-item" data-screen-name="${user.screenName}" data-user-id="${user.id || ''}">
      <img
        class="user-avatar"
        src="${user.profileImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'}"
        alt="${user.name}"
        onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'"
      >
      <div class="user-info">
        <div class="user-name">
          <span class="user-display-name">${escapeHtml(user.name)}</span>
        </div>
        <div class="user-screen-name">@${user.screenName}</div>
        <div class="user-meta">
          ${getTrackedTargetForUser(user, trackingTargets) ? `<span class="target-pill">${escapeHtml(t('trackedTarget'))}</span>` : ''}
        </div>
      </div>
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

  // Add click handlers to open profiles
  elements.userList.querySelectorAll('.user-item').forEach(item => {
    item.addEventListener('click', async () => {
      const screenName = item.dataset.screenName;
      await openExternalUrl(`https://x.com/${screenName}`);
    });
  });

  elements.userList.querySelectorAll('.target-toggle-btn').forEach((button) => {
    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await toggleTrackedTarget(button.dataset.targetUserId, button.dataset.targetScreenName);
    });
  });
}

async function loadCachedResults() {
  try {
    // Get the username from input (already pre-filled by loadRecentUsernames)
    const username = elements.screenNameInput.value.trim().replace('@', '');

    if (username) {
      // Load cached results for this specific username
      const cached = await storage.getCachedResults(username);

      if (cached) {
        currentResults = await storage.prepareResultsWithMutualTracking(cached);

        // Update last check info
        if (cached.timestamp) {
          const lastCheck = new Date(cached.timestamp);
          elements.lastCheckInfo.textContent = t('lastChecked', {
            time: lastCheck.toLocaleString()
          });
        }
      } else {
        currentResults = null;
      }
    } else {
      currentResults = null;
    }
  } catch (error) {
    console.error('[LoadCache] Failed to load cached results:', error);
  }
}

// Check if a check is currently running in background
async function checkRunningStatus() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    if (response.success && response.data) {
      const status = response.data.status;

      if (status === 'running') {
        // A check is in progress - show progress UI
        setCheckingState(true);
        hideAllSections();
        // Reset progress bar before showing to avoid stale width
        elements.progressFill.style.width = '0%';
        showSection(elements.progressSection);

        // Restore the username being checked (override any pre-filled value)
        const checkingUsername = response.data.screenName || response.data.user?.screenName;
        if (checkingUsername) {
          setScreenNameValue(checkingUsername);
        } else {
          updateInputClearState(elements.inputGroup, elements.screenNameInput);
        }

        // Show current progress if available
        const progress = response.data.progress;
        const totalEstimate = response.data.totalEstimate || 0;

        if (progress && progress.loaded > 0) {
          // Use same calculation as handleProgressUpdate
          let progressPercent;
          const loaded = progress.loaded;

          if (loaded <= 1000) {
            // First batch: progress toward min(totalEstimate, 1000)
            const target = Math.min(totalEstimate || 1000, 1000);
            progressPercent = (loaded / target) * 100;
          } else {
            // Continue batch: progress within this batch of 1000
            const remainder = loaded % 1000;
            progressPercent = remainder === 0 ? 100 : (remainder / 1000) * 100;
          }

          const percent = Math.min(95, progressPercent);
          updateProgress(percent, t('loadingProgress', { count: loaded }));
        } else {
          updateProgress(5, t('loading'));
        }
      } else if (status === 'completed' && response.data.results) {
        // Check completed while popup was closed
        currentResults = response.data.results;
        await refreshCurrentResultsWithTracking();
        // Restore the username from results
        if (currentResults.user?.screenName) {
          if (!elements.screenNameInput.value) {
            setScreenNameValue(currentResults.user.screenName);
          } else {
            updateInputClearState(elements.inputGroup, elements.screenNameInput);
          }
          // Save username to history
          await storage.addRecentUsername(currentResults.user.screenName);
          recentUsernames = await storage.getRecentUsernames();
        }
      } else if (status === 'error' && response.data.error) {
        // Error occurred while popup was closed - show it
        showError(
          response.data.error.type,
          getErrorTitle(response.data.error.type),
          getErrorMessage(response.data.error),
          { error: response.data.error }
        );
      }
    }
  } catch (error) {
    console.error('Failed to check running status:', error);
  }
}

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
    await showResultsIfCached(screenName);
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
  syncResultsSearchState();

  if (currentResults && !elements.resultsSection.classList.contains('hidden')) {
    renderUserList();
    renderMutualTargetSections();
  }
}

function refreshLimitWarningText() {
  if (!currentResults?.hitLimit) return;
  elements.limitWarningText.textContent = t('limitReached');
  elements.limitWarningLink.textContent = t('requestMoreQuota');
  if (!elements.continueCheckBtn.classList.contains('hidden')) {
    elements.continueCheckBtn.textContent = t('continueCheck');
  }
}

function refreshErrorText() {
  if (!lastErrorInfo) return;
  if (elements.errorSection.classList.contains('hidden')) return;
  renderErrorState(lastErrorInfo, { skipSectionReset: true });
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
