import { setLanguage } from '../utils/i18n.js';
import * as storage from '../utils/storage.js';
import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';
import { toggleFloatingPanelOnActiveTab, subscribeProgress } from './runtime-client.js';

let progressSubscribed = false;

/**
 * Register popup surface events and forward them to controllers.
 * No business logic — only binding and thin glue.
 */
export function bindAppEvents(deps = {}) {
  const {
    elements,
    dom,
    state,
    t,
    floatingMode,
    outsideClickTarget,
    pageDocument,
    closeCurrentSurface,
    showSurfaceAlert,
    historyController,
    accountController,
    errorController,
    resultsController,
    checkController,
    popupPersistence,
    hideAllSections,
    showSection,
    updateUI,
    updateTranslations
  } = deps;

  function resetResultsSearchUi({ focus = false } = {}) {
    resultsController?.setCurrentFilterSearchValue('');
    if (elements.resultsSearchInput) {
      setInputValue(elements.resultsSearchInput, '', { moveCaret: false });
    }
    updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
    if (elements.userList) elements.userList.scrollTop = 0;
    resultsController?.renderUserList();
    popupPersistence?.schedulePopupStateSave();
    if (focus) elements.resultsSearchInput?.focus();
  }

  elements.langSelect?.addEventListener('change', async (e) => {
    setLanguage(e.target.value);
    await storage.setLanguage(e.target.value);
    updateTranslations?.();
  });

  elements.detectBtn?.addEventListener('click', () => accountController.handleDetectUsername());
  elements.refreshAccountBtn?.addEventListener('click', () => {
    accountController.detectCurrentAccount({ quiet: false, loadCached: true });
  });
  elements.clearAllDataBtn?.addEventListener('click', () => checkController.handleClearAllData());
  elements.clearHistoryBtn?.addEventListener('click', () => checkController.handleClearHistory());
  elements.startBtn?.addEventListener('click', () => checkController.handleStartCheck());
  elements.continueCheckBtn?.addEventListener('click', () => checkController.handleContinueCheck());
  elements.resumeCheckBtn?.addEventListener('click', () => checkController.handleContinueCheck());

  elements.clearInputBtn?.addEventListener('click', async () => {
    historyController.setScreenNameValue('');
    historyController.hideRecentDropdown();
    historyController.handleUsernameInputChange('');
    await updateUI?.();
    elements.screenNameInput?.focus();
    popupPersistence?.schedulePopupStateSave();
  });

  elements.screenNameInput?.addEventListener('keydown', (e) => {
    const open = elements.recentDropdown && !elements.recentDropdown.classList.contains('hidden');
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open) historyController.navigateRecentList(1);
      else historyController.showRecentDropdown(elements.screenNameInput.value);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) historyController.navigateRecentList(-1);
    } else if (e.key === 'Enter') {
      if (open && historyController.getSelectedIndex() >= 0) {
        e.preventDefault();
        historyController.selectCurrentItem();
      } else if (!state.isChecking) {
        historyController.hideRecentDropdown();
        checkController.handleStartCheck();
      }
    } else if (e.key === 'Escape') {
      historyController.hideRecentDropdown();
    }
  });

  elements.screenNameInput?.addEventListener('focus', () => {
    historyController.showRecentDropdown(elements.screenNameInput.value);
  });

  elements.screenNameInput?.addEventListener('input', async (e) => {
    const raw = e.target.value;
    historyController.handleUsernameInputChange(normalizeUsername(raw));
    historyController.showRecentDropdown(raw);
    updateInputClearState(elements.inputGroup, elements.screenNameInput);
    if (!raw.trim()) {
      hideAllSections?.();
      showSection?.(elements.emptyState);
    } else {
      await resultsController.showResultsIfCached(raw.trim());
    }
    popupPersistence?.schedulePopupStateSave();
  });

  outsideClickTarget?.addEventListener('click', (e) => {
    if (!dom?.isEventInsideSelector?.(e, '.input-wrapper')) {
      historyController.hideRecentDropdown();
    }
  });

  elements.confirmDialogCancelBtn?.addEventListener('click', () => errorController.closeConfirmDialog(false));
  elements.confirmDialogConfirmBtn?.addEventListener('click', () => errorController.closeConfirmDialog(true));
  elements.confirmDialogBackdrop?.addEventListener('click', (event) => {
    if (event.target === elements.confirmDialogBackdrop) {
      errorController.closeConfirmDialog(false);
    }
  });

  pageDocument?.addEventListener('keydown', (event) => {
    if (!errorController?.hasOpenConfirmDialog?.()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      errorController.closeConfirmDialog(false);
    } else if (event.key === 'Enter' && event.target !== elements.confirmDialogCancelBtn) {
      event.preventDefault();
      errorController.closeConfirmDialog(true);
    }
  });

  elements.resultsSearchInput?.addEventListener('input', () => {
    resultsController.setCurrentFilterSearchValue(elements.resultsSearchInput.value);
    updateInputClearState(elements.resultsSearchGroup, elements.resultsSearchInput);
    if (elements.userList) elements.userList.scrollTop = 0;
    resultsController.renderUserList();
    popupPersistence?.schedulePopupStateSave();
  });
  elements.resultsSearchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && elements.resultsSearchInput.value) {
      event.preventDefault();
      resetResultsSearchUi();
    }
  });
  elements.resultsSearchClearBtn?.addEventListener('click', () => resetResultsSearchUi({ focus: true }));

  elements.filterTabsBar?.addEventListener('wheel', (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    if (elements.filterTabsBar.scrollWidth <= elements.filterTabsBar.clientWidth) return;
    event.preventDefault();
    elements.filterTabsBar.scrollLeft += event.deltaY;
  }, { passive: false });

  if (elements.openFloatingPanelBtn) {
    if (floatingMode) {
      elements.openFloatingPanelBtn.classList.add('hidden');
    } else {
      elements.openFloatingPanelBtn.addEventListener('click', async () => {
        try {
          const opened = await toggleFloatingPanelOnActiveTab();
          if (!opened) {
            showSurfaceAlert?.(t('floatingPanelOnPageOnly'));
            return;
          }
          closeCurrentSurface?.();
        } catch (error) {
          console.error('[Popup] Failed to open floating panel:', error);
          showSurfaceAlert?.(t('floatingPanelOpenFailed'));
        }
      });
    }
  }

  elements.filterTabs?.forEach((tab) => {
    tab.addEventListener('click', () => resultsController.setFilter(tab.dataset.filter));
  });

  const statItems = elements.stats?.querySelectorAll('.stat-item') || [];
  statItems.forEach((item) => {
    item.addEventListener('click', (event) => resultsController.handleStatsClick(event));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        resultsController.handleStatsClick(e);
      }
    });
  });

  if (!progressSubscribed) {
    subscribeProgress((message) => checkController?.handleProgressUpdate(message));
    progressSubscribed = true;
  }

  elements.content?.addEventListener('scroll', () => popupPersistence?.schedulePopupStateSave());
}
