export function createPopupPersistence(context = {}) {
  const {
    storage,
    getScreenNameValue,
    getCurrentFilter,
    getScrollTop,
    setScreenNameValue,
    updateInputClearState,
    showResultsIfCached,
    hasRestoredResults,
    setFilter,
    hideAllSections,
    showSection,
    emptyState,
    getScrollHost,
    inputGroup,
    screenNameInput,
    isChecking,
    isRestoringState,
    setIsRestoringState,
    clearResultSearchValues
  } = context;

  let popupStateSaveTimer = null;

  function clearScheduledPopupStateSave() {
    if (popupStateSaveTimer) {
      clearTimeout(popupStateSaveTimer);
      popupStateSaveTimer = null;
    }
  }

  function schedulePopupStateSave() {
    if (isRestoringState?.()) return;

    clearScheduledPopupStateSave();
    popupStateSaveTimer = setTimeout(() => {
      savePopupState().catch((error) => {
        console.warn('[PopupState] Failed to save state:', error);
      });
    }, 200);
  }

  async function savePopupState() {
    if (isRestoringState?.() || isChecking?.()) return false;

    const screenName = String(getScreenNameValue?.() || '').trim().replace('@', '');

    await storage?.setPopupUiState?.({
      version: 1,
      screenName,
      filter: getCurrentFilter?.() || 'all',
      scrollTop: getScrollTop?.() || 0,
      timestamp: Date.now()
    });

    return true;
  }

  async function restorePopupState() {
    if (isChecking?.()) return false;

    const state = await storage?.getPopupUiState?.();
    if (!state || !state.screenName) {
      return false;
    }

    const inputUsername = String(getScreenNameValue?.() || '').trim().replace('@', '');
    if (inputUsername && inputUsername.toLowerCase() !== state.screenName.toLowerCase()) {
      return false;
    }

    if (!inputUsername) {
      setScreenNameValue?.(state.screenName);
    } else {
      updateInputClearState?.(inputGroup, screenNameInput);
    }

    setIsRestoringState?.(true);

    try {
      await showResultsIfCached?.(state.screenName);

      if (!hasRestoredResults?.()) {
        clearResultSearchValues?.();
        hideAllSections?.();
        showSection?.(emptyState);
        return false;
      }

      setFilter?.(state.filter || 'all');

      const scrollHost = getScrollHost?.() || null;
      if (state.scrollTop !== undefined && scrollHost) {
        requestAnimationFrame(() => {
          scrollHost.scrollTop = state.scrollTop || 0;
        });
      }

      return true;
    } finally {
      setIsRestoringState?.(false);
    }
  }

  function dispose() {
    clearScheduledPopupStateSave();
  }

  return {
    schedulePopupStateSave,
    savePopupState,
    restorePopupState,
    clearScheduledPopupStateSave,
    dispose
  };
}
