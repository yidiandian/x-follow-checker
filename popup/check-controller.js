export function createCheckController(context = {}) {
  const getElements = () => context.elements || {};
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  function setCheckingState(checking) {
    context.setIsChecking?.(checking);
    const elements = getElements();
    const btnText = elements.startBtn?.querySelector('.btn-text');
    const btnLoading = elements.startBtn?.querySelector('.btn-loading');

    if (checking) {
      btnText?.classList.add('hidden');
      btnLoading?.classList.remove('hidden');
      if (elements.screenNameInput) elements.screenNameInput.disabled = true;
    } else {
      btnText?.classList.remove('hidden');
      btnLoading?.classList.add('hidden');
      if (elements.screenNameInput) elements.screenNameInput.disabled = false;
    }

    context.updateStartButtonAvailability?.();
  }

  function setProgressResumeVisible(visible) {
    const elements = getElements();
    if (!elements.progressActions) return;
    elements.progressActions.classList.toggle('hidden', !visible);
    if (elements.resumeCheckBtn) {
      elements.resumeCheckBtn.disabled = false;
    }
  }

  function setCurrentScanProgress(state = null) {
    if (!state) {
      context.setCurrentScanProgress?.(null);
      return;
    }

    context.setCurrentScanProgress?.({
      status: state.status || null,
      loaded: state.loaded ?? state.progress?.loaded ?? 0,
      page: state.page ?? state.progress?.page ?? 0,
      totalEstimate: state.totalEstimate || 0,
      nextResumeAt: state.nextResumeAt || null,
      canContinue: Boolean(state.canContinue || state.status === 'paused' || state.status === 'cooldown'),
      error: state.error || state.lastError || null
    });
  }

  function updateProgress(percent, text) {
    const elements = getElements();
    if (elements.progressFill) elements.progressFill.style.width = `${percent}%`;
    if (elements.progressText) elements.progressText.textContent = text;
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
    let screenName = context.getCurrentAccount?.()?.screenName || getElements().screenNameInput?.value?.trim?.().replace('@', '');

    if (!screenName) {
      const detected = await context.detectCurrentAccount?.({ quiet: false, loadCached: false });
      screenName = detected?.screenName || '';
    }

    context.hideRecentDropdown?.();

    if (context.isChecking?.()) {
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

    setCheckingState(true);
    setCurrentScanProgress(null);
    setProgressResumeVisible(false);
    context.hideAllSections?.();

    if (getElements().progressFill) getElements().progressFill.style.width = '0%';
    context.showSection?.(getElements().progressSection);
    updateProgress(5, t('loading'));

    let cancelled = false;

    try {
      const response = await context.runtime?.startCheck?.(screenName);

      if (response?.success) {
        if (response.data?.status === 'completed' && response.data.results) {
          setCurrentScanProgress(null);
          context.setCurrentResults?.(response.data.results);
          await context.refreshCurrentResultsWithTracking?.();
          const resultUsername = context.getCurrentResults?.()?.user?.screenName || screenName;
          await context.storage?.setLastSelectedUsername?.(resultUsername);
          await context.storage?.addRecentUsername?.(resultUsername);
          context.setRecentUsernames?.(await context.storage?.getRecentUsernames?.());
          context.showResults?.();
        } else {
          setCurrentScanProgress(response.data);
          context.setCurrentResults?.(null);
          setProgressResumeVisible(true);
          updateProgress(
            95,
            response.data?.nextResumeAt
              ? `${t('loading')} ${new Date(response.data.nextResumeAt).toLocaleTimeString()}`
              : t('loading')
          );
          context.showSection?.(getElements().progressSection);
        }
      } else if (response?.error?.message === 'Check cancelled') {
        cancelled = true;
      } else {
        context.showError?.(
          response?.error?.type,
          context.getErrorTitle?.(response?.error?.type),
          context.getErrorMessage?.(response?.error),
          { error: response?.error }
        );
      }
    } catch (error) {
      context.showError?.('error', t('error'), error.message, { titleKey: 'error' });
    } finally {
      setCheckingState(false);
      if (cancelled) {
        await context.updateUI?.();
      }
    }
  }

  async function handleContinueCheck() {
    if (context.isChecking?.()) return;

    const existingCount = context.getCurrentScanProgress?.()?.loaded || context.getCurrentResults?.()?.stats?.total || 0;
    const continueBtn = !getElements().progressActions?.classList.contains('hidden') && getElements().resumeCheckBtn
      ? getElements().resumeCheckBtn
      : getElements().continueCheckBtn;

    if (continueBtn) {
      continueBtn.innerHTML = `<span class="spinner-small"></span>${t('checking')}`;
      continueBtn.disabled = true;
    }

    setCheckingState(true);
    setProgressResumeVisible(false);
    context.hideAllSections?.();
    if (getElements().progressFill) getElements().progressFill.style.width = '0%';
    context.showSection?.(getElements().progressSection);
    updateProgress(5, t('continuingFrom', { count: existingCount }));

    let cancelled = false;

    try {
      const response = await context.runtime?.continueCheck?.(
        getElements().screenNameInput?.value?.trim?.().replace('@', '') || context.getCurrentResults?.()?.user?.screenName
      );

      if (response?.success) {
        if (response.data?.status === 'completed' && response.data.results) {
          setCurrentScanProgress(null);
          context.setCurrentResults?.(response.data.results);
          await context.refreshCurrentResultsWithTracking?.();
          context.showResults?.();
        } else {
          setCurrentScanProgress(response.data);
          context.setCurrentResults?.(null);
          setProgressResumeVisible(true);
          updateProgress(
            95,
            response.data?.nextResumeAt
              ? `${t('loading')} ${new Date(response.data.nextResumeAt).toLocaleTimeString()}`
              : t('loading')
          );
          context.showSection?.(getElements().progressSection);
        }
      } else if (response?.error?.message === 'Check cancelled') {
        cancelled = true;
      } else {
        context.showError?.(
          response?.error?.type,
          context.getErrorTitle?.(response?.error?.type),
          context.getErrorMessage?.(response?.error),
          { error: response?.error }
        );
      }
    } catch (error) {
      context.showError?.('error', t('error'), error.message, { titleKey: 'error' });
    } finally {
      setCheckingState(false);
      if (continueBtn) {
        continueBtn.textContent = t('continueCheck');
        continueBtn.disabled = false;
      }
      if (cancelled) {
        await context.updateUI?.();
      }
    }
  }

  function handleProgressUpdate(message) {
    switch (message.status) {
      case 'getting_user_info':
        setCurrentScanProgress({ status: 'running', loaded: 0, page: 0, totalEstimate: 0 });
        setProgressResumeVisible(false);
        setCheckingState(true);
        context.hideAllSections?.();
        context.showSection?.(getElements().progressSection);
        updateProgress(5, t('loading'));
        break;
      case 'fetching_following': {
        setCurrentScanProgress(message);
        setProgressResumeVisible(false);
        setCheckingState(true);
        context.hideAllSections?.();
        context.showSection?.(getElements().progressSection);
        const totalEstimate = Math.max(message.totalEstimate || 0, message.loaded || 0, 1);
        const progressPercent = (message.loaded / totalEstimate) * 100;
        const percent = Math.min(95, progressPercent);
        updateProgress(percent, t('loadingProgress', { count: `${message.loaded} / ${totalEstimate}` }));
        break;
      }
      case 'cooldown':
      case 'paused': {
        setCurrentScanProgress(message);
        setProgressResumeVisible(true);
        setCheckingState(false);
        context.hideAllSections?.();
        context.showSection?.(getElements().progressSection);
        const totalEstimate = Math.max(message.totalEstimate || 0, message.loaded || 0, 1);
        const progressPercent = (message.loaded / totalEstimate) * 100;
        const percent = Math.min(95, progressPercent);
        const resumeTime = message.nextResumeAt ? new Date(message.nextResumeAt).toLocaleTimeString() : '';
        updateProgress(percent, resumeTime ? `${t('loading')} ${resumeTime}` : t('loading'));
        break;
      }
      case 'completed':
        setCurrentScanProgress(null);
        setProgressResumeVisible(false);
        updateProgress(100, t('checkComplete'));
        context.setCurrentResults?.(message.results);
        if (context.getCurrentResults?.()?.user?.screenName) {
          context.storage?.addRecentUsername?.(context.getCurrentResults?.().user.screenName).then(() => {
            context.storage?.getRecentUsernames?.().then((usernames) => {
              context.setRecentUsernames?.(usernames);
            });
          });
        }
        context.refreshCurrentResultsWithTracking?.()
          .then(() => {
            context.showResults?.();
            setCheckingState(false);
          })
          .catch((error) => {
            console.error('[Popup] Failed to refresh tracking state:', error);
            context.showResults?.();
            setCheckingState(false);
          });
        break;
      case 'error':
        setCurrentScanProgress(null);
        setProgressResumeVisible(false);
        context.showError?.(
          message.error.type,
          context.getErrorTitle?.(message.error.type),
          context.getErrorMessage?.(message.error),
          { error: message.error }
        );
        setCheckingState(false);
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
      if (response?.success && response.data) {
        const status = response.data.status;
        const statusAccount = response.data.user?.screenName || response.data.screenName || '';

        if (context.getCurrentAccount?.()?.screenName && statusAccount &&
          context.normalizeUsername?.(context.getCurrentAccount?.().screenName) !== context.normalizeUsername?.(statusAccount)) {
          return false;
        }

        if (status === 'running' || status === 'cooldown' || status === 'paused') {
          setCurrentScanProgress(response.data);
          setCheckingState(status === 'running');
          setProgressResumeVisible(status === 'cooldown' || status === 'paused');
          context.hideAllSections?.();
          if (getElements().progressFill) getElements().progressFill.style.width = '0%';
          context.showSection?.(getElements().progressSection);

          const checkingUsername = response.data.screenName || response.data.user?.screenName;
          if (checkingUsername) {
            context.setScreenNameValue?.(checkingUsername);
          } else {
            context.updateInputClearState?.(getElements().inputGroup, getElements().screenNameInput);
          }

          const progress = response.data.progress;
          const totalEstimate = response.data.totalEstimate || 0;
          const resumeTime = response.data.nextResumeAt ? new Date(response.data.nextResumeAt).toLocaleTimeString() : '';

          if (progress && progress.loaded > 0) {
            const loaded = progress.loaded;
            const target = Math.max(totalEstimate || 0, loaded, 1);
            const progressPercent = (loaded / target) * 100;
            const percent = Math.min(95, progressPercent);
            updateProgress(
              percent,
              status === 'cooldown' && resumeTime
                ? `${t('loadingProgress', { count: `${loaded} / ${target}` })} ${resumeTime}`
                : t('loadingProgress', { count: `${loaded} / ${target}` })
            );
          } else {
            updateProgress(5, resumeTime ? `${t('loading')} ${resumeTime}` : t('loading'));
          }
          return true;
        }

        if (status === 'completed' && response.data.results) {
          setCurrentScanProgress(null);
          setProgressResumeVisible(false);
          setCheckingState(false);
          context.setCurrentResults?.(response.data.results);
          await context.refreshCurrentResultsWithTracking?.();

          if (context.getCurrentResults?.()?.user?.screenName) {
            if (!getElements().screenNameInput?.value) {
              context.setScreenNameValue?.(context.getCurrentResults?.().user.screenName);
            } else {
              context.updateInputClearState?.(getElements().inputGroup, getElements().screenNameInput);
            }
            await context.storage?.addRecentUsername?.(context.getCurrentResults?.().user.screenName);
            context.setRecentUsernames?.(await context.storage?.getRecentUsernames?.());
          }
          context.showResults?.();
          return true;
        }

        if (status === 'error' && response.data.error) {
          setCurrentScanProgress(null);
          setProgressResumeVisible(false);
          context.showError?.(
            response.data.error.type,
            context.getErrorTitle?.(response.data.error.type),
            context.getErrorMessage?.(response.data.error),
            { error: response.data.error }
          );
          return true;
        }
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
