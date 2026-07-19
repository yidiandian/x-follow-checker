import {
  applyCheckingState,
  applyProgressResumeVisible,
  normalizeScanProgress,
  applyProgressBar,
  computeProgressPercent
} from './check-progress.js';

/**
 * Simple scan UX:
 * - User clicks Start once
 * - Popup runs: scan chunk → wait with visible countdown → continue → … → show results
 * - Background only does ONE chunk per message (no dual alarm/popup race)
 */
export function createCheckController(context = {}) {
  const getElements = () => context.elements || {};
  const t = (...args) => (context.t ? context.t(...args) : String(args[0] || ''));

  let cooldownUiTimer = null;
  let cooldownWaitTimer = null;
  let cooldownWaitResolve = null;
  let scanLoopActive = false;
  let scanLoopCancel = false;

  function setCheckingState(checking) {
    context.setIsChecking?.(checking);
    applyCheckingState(getElements(), checking, () => context.updateStartButtonAvailability?.());
  }

  function setProgressResumeVisible(visible) {
    applyProgressResumeVisible(getElements(), visible);
  }

  function setCurrentScanProgress(state = null) {
    context.setCurrentScanProgress?.(normalizeScanProgress(state));
  }

  function updateProgress(percent, text) {
    applyProgressBar(getElements(), percent, text);
  }

  function clearCooldownTimers() {
    if (cooldownUiTimer) {
      clearInterval(cooldownUiTimer);
      cooldownUiTimer = null;
    }
    if (cooldownWaitTimer) {
      clearTimeout(cooldownWaitTimer);
      cooldownWaitTimer = null;
    }
  }

  function resolveCooldownWait() {
    const resolve = cooldownWaitResolve;
    cooldownWaitResolve = null;
    clearCooldownTimers();
    if (typeof resolve === 'function') {
      resolve();
    }
  }

  function formatCooldownProgressText(loaded, totalEstimate, nextResumeAt) {
    const countLabel = totalEstimate
      ? `${loaded} / ${totalEstimate}`
      : String(loaded || 0);
    if (!nextResumeAt) {
      return t('autoCooldownProgress', { count: countLabel, seconds: 0 });
    }
    const remainMs = nextResumeAt - Date.now();
    const seconds = remainMs <= 0 ? 0 : Math.max(1, Math.ceil(remainMs / 1000));
    return t('autoCooldownProgress', { count: countLabel, seconds });
  }

  function isCooldownPayload(data) {
    if (!data) return false;
    if (data.status === 'completed') return false;
    if (data.status === 'running') return false;
    if (data.status === 'cooldown' || data.status === 'paused') return true;
    if (data.nextResumeAt || data.canContinue) return true;
    return false;
  }

  /**
   * Show cooldown UI and wait until resume time (or manual continue skips the wait).
   */
  function waitForCooldown(data = {}) {
    const loaded = Number(data.loaded ?? data.progress?.loaded ?? 0) || 0;
    const totalEstimate = Number(data.totalEstimate || 0) || 0;
    const nextResumeAt = Number(data.nextResumeAt) || (Date.now() + 30000);

    setCurrentScanProgress({
      status: 'cooldown',
      loaded,
      page: data.page ?? data.progress?.page ?? 0,
      totalEstimate,
      nextResumeAt,
      canContinue: true
    });
    context.setCurrentResults?.(null);
    context.hideAllSections?.();
    context.showSection?.(getElements().progressSection);
    setProgressResumeVisible(true);
    setCheckingState(false);

    const paint = () => {
      const { percent } = computeProgressPercent(loaded, totalEstimate);
      updateProgress(percent, formatCooldownProgressText(loaded, totalEstimate, nextResumeAt));
    };
    paint();

    clearCooldownTimers();
    cooldownUiTimer = setInterval(paint, 500);

    const delayMs = Math.max(0, nextResumeAt - Date.now());

    return new Promise((resolve) => {
      cooldownWaitResolve = resolve;
      cooldownWaitTimer = setTimeout(() => {
        cooldownWaitTimer = null;
        resolveCooldownWait();
      }, delayMs);
    });
  }

  async function presentCompletedResults(payload = {}, fallbackScreenName = '') {
    resolveCooldownWait();
    setCurrentScanProgress(null);
    setProgressResumeVisible(false);
    updateProgress(100, t('checkComplete'));
    setCheckingState(false);

    const screenName = String(
      payload.screenName
      || payload.user?.screenName
      || fallbackScreenName
      || getElements().screenNameInput?.value?.trim?.().replace('@', '')
      || ''
    ).replace(/^@/, '');

    let results = null;

    if (payload.results?.following || payload.results?.stats) {
      results = payload.results;
    }

    if (!results && screenName && context.storage?.getCachedResults) {
      try {
        const cached = await context.storage.getCachedResults(screenName);
        if (cached) {
          results = context.storage.prepareResultsWithMutualTracking
            ? await context.storage.prepareResultsWithMutualTracking(cached)
            : cached;
        }
      } catch (error) {
        console.warn('[Popup] Load cache after complete failed:', error);
      }
    }

    if ((!results || (!results.following && !results.stats)) && screenName) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        const cached = await context.storage?.getCachedResults?.(screenName);
        if (cached) {
          results = context.storage.prepareResultsWithMutualTracking
            ? await context.storage.prepareResultsWithMutualTracking(cached)
            : cached;
        }
      } catch (error) {
        console.warn('[Popup] Cache retry failed:', error);
      }
    }

    if (!results || (!Array.isArray(results.following) && !results.stats)) {
      console.error('[Popup] Completed but no results', { screenName, payload });
      context.showError?.('error', t('error'), t('unexpectedError'), { titleKey: 'error' });
      return false;
    }

    context.setCurrentResults?.(results);

    if (results.user?.screenName) {
      try {
        await context.storage?.setLastSelectedUsername?.(results.user.screenName);
        await context.storage?.addRecentUsername?.(results.user.screenName);
        context.setRecentUsernames?.(await context.storage?.getRecentUsernames?.());
      } catch (error) {
        console.warn('[Popup] History update failed:', error);
      }
    }

    try {
      await context.refreshCurrentResultsWithTracking?.();
    } catch (error) {
      console.warn('[Popup] Tracking refresh failed:', error);
    }

    context.showResults?.();
    return true;
  }

  function showRunningProgress(data = {}) {
    const loaded = Number(data.loaded ?? data.progress?.loaded ?? 0) || 0;
    const totalEstimate = Number(data.totalEstimate || 0) || 0;
    setCurrentScanProgress(data);
    setCheckingState(true);
    setProgressResumeVisible(false);
    context.hideAllSections?.();
    context.showSection?.(getElements().progressSection);
    const { percent } = computeProgressPercent(loaded, totalEstimate);
    updateProgress(
      loaded > 0 ? percent : 5,
      loaded > 0
        ? t('loadingProgress', {
            count: `${loaded} / ${Math.max(totalEstimate || 0, loaded, 1)}`
          })
        : t('loading')
    );
  }

  /**
   * One sequential scan loop (the simple path).
   * start → (cooldown wait → continue)* → completed
   */
  async function runScanLoop(initialScreenName, firstResponse = null) {
    if (scanLoopActive) {
      return;
    }
    scanLoopActive = true;
    scanLoopCancel = false;

    try {
      let response = firstResponse;
      let screenName = initialScreenName;
      let rounds = 0;

      if (!response) {
        setCheckingState(true);
        setProgressResumeVisible(false);
        context.hideAllSections?.();
        context.showSection?.(getElements().progressSection);
        updateProgress(5, t('loading'));
        response = await context.runtime?.startCheck?.(screenName);
      }

      while (!scanLoopCancel && rounds < 500) {
        rounds += 1;

        if (!response?.success) {
          if (response?.error?.message === 'Check cancelled') {
            setCheckingState(false);
            await context.updateUI?.();
            return;
          }
          setCheckingState(false);
          context.showError?.(
            response?.error?.type,
            context.getErrorTitle?.(response?.error?.type),
            context.getErrorMessage?.(response?.error),
            { error: response?.error }
          );
          return;
        }

        const data = response.data || {};

        if (data.status === 'completed') {
          await presentCompletedResults(data, screenName);
          return;
        }

        if (isCooldownPayload(data)) {
          // Visible pause, then automatically request next chunk.
          await waitForCooldown(data);
          if (scanLoopCancel) {
            setCheckingState(false);
            return;
          }

          const continueName = getElements().screenNameInput?.value?.trim?.().replace('@', '')
            || screenName
            || data.screenName
            || data.user?.screenName
            || '';

          setCheckingState(true);
          setProgressResumeVisible(false);
          context.hideAllSections?.();
          context.showSection?.(getElements().progressSection);
          const loaded = Number(data.loaded ?? data.progress?.loaded ?? 0) || 0;
          updateProgress(
            Math.min(95, computeProgressPercent(loaded, data.totalEstimate || 0).percent || 5),
            t('continuingFrom', { count: loaded })
          );

          response = await context.runtime?.continueCheck?.(continueName);
          continue;
        }

        // Unexpected payload
        console.warn('[Popup] Unexpected scan response, stopping loop', data);
        setCheckingState(false);
        context.showError?.('error', t('error'), t('unexpectedError'), { titleKey: 'error' });
        return;
      }
    } catch (error) {
      console.error('[Popup] Scan loop error:', error);
      setCheckingState(false);
      context.showError?.('error', t('error'), error.message || t('unexpectedError'), { titleKey: 'error' });
    } finally {
      scanLoopActive = false;
    }
  }

  async function handleClearHistory() {
    if (!globalThis.confirm?.(t('clearHistoryConfirm'))) {
      return;
    }

    try {
      await context.runtime?.stopCheck?.();
    } catch (error) {
      console.warn('[Popup] Failed to stop check before clearing history:', error);
    }

    scanLoopCancel = true;
    clearCooldownTimers();
    setCurrentScanProgress(null);
    setProgressResumeVisible(false);
    await context.storage?.clearUsernameHistory?.();
    await context.storage?.clearCachedResults?.();
    await context.storage?.remove?.(context.storage?.STORAGE_KEYS?.LAST_SELECTED_USERNAME);
    await context.storage?.clearPopupUiState?.();

    context.setRecentUsernames?.([]);
    context.setCurrentResults?.(null);
    context.clearResultSearchValues?.();

    context.hideRecentDropdown?.();
    context.hideAllSections?.();
    context.showSection?.(getElements().emptyState);
    context.setScreenNameValue?.('');
    if (getElements().lastCheckInfo) getElements().lastCheckInfo.textContent = '';
    context.setLastInputUsername?.('');
    await context.detectCurrentAccount?.({ quiet: true, loadCached: false });
  }

  async function handleClearAllData() {
    const confirmed = await context.openConfirmDialog?.({
      titleKey: 'clearAllData',
      messageKey: 'clearAllDataConfirm',
      confirmKey: 'clearAllData',
      cancelKey: 'cancelAction'
    });

    if (!confirmed) {
      return;
    }

    try {
      await context.runtime?.stopCheck?.();
    } catch (error) {
      console.warn('[Popup] Failed to stop check before clearing data:', error);
    }

    scanLoopCancel = true;
    clearCooldownTimers();
    setCurrentScanProgress(null);
    setProgressResumeVisible(false);
    await context.storage?.clearAllUserData?.();
    await context.storage?.clearPopupUiState?.();

    context.setRecentUsernames?.([]);
    context.setCurrentResults?.(null);
    context.clearResultSearchValues?.();

    context.hideRecentDropdown?.();
    context.hideAllSections?.();
    context.showSection?.(getElements().emptyState);
    context.setScreenNameValue?.('');
    if (getElements().lastCheckInfo) getElements().lastCheckInfo.textContent = '';
    context.setLastInputUsername?.('');
    await context.detectCurrentAccount?.({ quiet: true, loadCached: false });
  }

  async function handleStartCheck() {
    let screenName = context.getCurrentAccount?.()?.screenName
      || getElements().screenNameInput?.value?.trim?.().replace('@', '');

    if (!screenName) {
      const detected = await context.detectCurrentAccount?.({ quiet: false, loadCached: false });
      screenName = detected?.screenName || '';
    }

    context.hideRecentDropdown?.();

    // Second click while busy = stop
    if (context.isChecking?.() || scanLoopActive) {
      scanLoopCancel = true;
      resolveCooldownWait();
      try {
        await context.runtime?.stopCheck?.();
      } catch (error) {
        console.warn('[Popup] Failed to stop check cleanly:', error);
      }
      setCurrentScanProgress(null);
      setProgressResumeVisible(false);
      setCheckingState(false);
      await context.updateUI?.();
      return;
    }

    if (!screenName) {
      const error = context.getCurrentAccountError?.() || {
        type: 'NOT_AUTHENTICATED',
        message: t('currentAccountUnknownDesc')
      };
      context.showError?.(
        error.type,
        context.getErrorTitle?.(error.type),
        context.getErrorMessage?.(error),
        { error }
      );
      return;
    }

    await context.storage?.setLastSelectedUsername?.(screenName);
    await runScanLoop(screenName, null);
  }

  /**
   * Manual "继续检测" — skip remaining cooldown wait if a scan loop is already running.
   * If idle with a checkpoint, start the simple loop from continue.
   */
  async function handleContinueCheck() {
    // Inside active loop cooldown: skip wait and proceed to next chunk.
    if (scanLoopActive && cooldownWaitResolve) {
      resolveCooldownWait();
      return;
    }

    if (scanLoopActive || context.isChecking?.()) {
      return;
    }

    const screenName = getElements().screenNameInput?.value?.trim?.().replace('@', '')
      || context.getCurrentScanProgress?.()?.screenName
      || '';

    const existing = context.getCurrentScanProgress?.() || {};
    await runScanLoop(screenName, {
      success: true,
      data: {
        status: 'cooldown',
        loaded: existing.loaded || 0,
        totalEstimate: existing.totalEstimate || 0,
        nextResumeAt: Date.now(),
        canContinue: true
      }
    });
  }

  function handleProgressUpdate(message) {
    // Progress messages only update UI while a scan loop/chunk is active.
    switch (message.status) {
      case 'getting_user_info':
        showRunningProgress({ loaded: 0, totalEstimate: 0 });
        updateProgress(5, t('loading'));
        break;
      case 'fetching_following':
        showRunningProgress({
          loaded: message.loaded,
          totalEstimate: message.totalEstimate,
          progress: { loaded: message.loaded, page: message.page }
        });
        break;
      case 'cooldown':
      case 'paused':
        // Loop owns cooldown waits after each message response.
        // Still refresh numbers if we are idle (e.g. background-only path).
        if (!scanLoopActive) {
          setCurrentScanProgress({
            status: message.status,
            loaded: message.loaded,
            totalEstimate: message.totalEstimate,
            nextResumeAt: message.nextResumeAt,
            canContinue: true
          });
          const { percent } = computeProgressPercent(message.loaded, message.totalEstimate);
          context.hideAllSections?.();
          context.showSection?.(getElements().progressSection);
          setProgressResumeVisible(true);
          setCheckingState(false);
          updateProgress(
            percent,
            formatCooldownProgressText(message.loaded, message.totalEstimate, message.nextResumeAt)
          );
        }
        break;
      case 'completed':
        if (!scanLoopActive) {
          presentCompletedResults(message, message.screenName || message.user?.screenName || '')
            .catch((error) => console.error('[Popup] present completed failed:', error));
        }
        break;
      case 'error':
        if (!scanLoopActive) {
          setCheckingState(false);
          context.showError?.(
            message.error?.type,
            context.getErrorTitle?.(message.error?.type),
            context.getErrorMessage?.(message.error),
            { error: message.error }
          );
        }
        break;
      default:
        break;
    }
  }

  async function loadCachedResults() {
    try {
      const username = getElements().screenNameInput?.value?.trim?.().replace('@', '');
      if (!username) {
        context.setCurrentResults?.(null);
        return null;
      }

      const cached = await context.storage?.getCachedResults?.(username);
      if (cached) {
        const preparedResults = await context.storage?.prepareResultsWithMutualTracking?.(cached);
        context.setCurrentResults?.(preparedResults?.isComplete === false ? null : preparedResults);

        if (context.getCurrentResults?.() && cached.timestamp && getElements().lastCheckInfo) {
          const lastCheck = new Date(cached.timestamp);
          getElements().lastCheckInfo.textContent = t('lastChecked', {
            time: lastCheck.toLocaleString()
          });
        }
      } else {
        context.setCurrentResults?.(null);
      }
    } catch (error) {
      console.error('[LoadCache] Failed to load cached results:', error);
    }

    return context.getCurrentResults?.();
  }

  async function checkRunningStatus() {
    try {
      const response = await context.runtime?.getStatus?.();
      if (!response?.success || !response.data) {
        return false;
      }

      const status = response.data.status;
      const statusAccount = response.data.user?.screenName || response.data.screenName || '';

      if (context.getCurrentAccount?.()?.screenName && statusAccount
        && context.normalizeUsername?.(context.getCurrentAccount?.().screenName)
          !== context.normalizeUsername?.(statusAccount)) {
        return false;
      }

      if (status === 'completed') {
        await presentCompletedResults(response.data, statusAccount);
        return true;
      }

      if (status === 'running') {
        const progress = response.data.progress || {};
        showRunningProgress({
          loaded: progress.loaded || response.data.loaded || 0,
          totalEstimate: response.data.totalEstimate || 0,
          progress
        });
        return true;
      }

      if (status === 'cooldown' || status === 'paused') {
        const progress = response.data.progress || {};
        const loaded = progress.loaded || response.data.loaded || 0;
        const totalEstimate = response.data.totalEstimate || 0;
        // Resume the simple loop from current cooldown state.
        const data = {
          status,
          loaded,
          totalEstimate,
          nextResumeAt: response.data.nextResumeAt,
          canContinue: true,
          progress: { loaded, page: progress.page || 0 }
        };
        const screenName = statusAccount
          || getElements().screenNameInput?.value?.trim?.().replace('@', '')
          || '';
        // Fire-and-forget loop starting from cooldown payload
        runScanLoop(screenName, { success: true, data }).catch((error) => {
          console.error('[Popup] Resume loop failed:', error);
        });
        return true;
      }

      if (status === 'error' && response.data.error) {
        setCheckingState(false);
        context.showError?.(
          response.data.error.type,
          context.getErrorTitle?.(response.data.error.type),
          context.getErrorMessage?.(response.data.error),
          { error: response.data.error }
        );
        return true;
      }
    } catch (error) {
      console.error('Failed to check running status:', error);
    }

    return false;
  }

  return {
    handleClearHistory,
    handleClearAllData,
    handleStartCheck,
    handleContinueCheck,
    handleProgressUpdate,
    setCheckingState,
    setProgressResumeVisible,
    setCurrentScanProgress,
    updateProgress,
    loadCachedResults,
    checkRunningStatus
  };
}
