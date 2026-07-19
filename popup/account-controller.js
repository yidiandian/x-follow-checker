export function createAccountController(context = {}) {
  const DEFAULT_ACCOUNT_AVATAR = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22%23eef3f4%22/%3E%3Ccircle cx=%2240%22 cy=%2230%22 r=%2216%22 fill=%22%2399aab5%22/%3E%3Cpath d=%22M14 68c4-13 16-20 26-20s22 7 26 20%22 fill=%22%2399aab5%22/%3E%3C/svg%3E';

  const getElements = () => context.elements || {};
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  function resolveCurrentAccountAvatar(profileImage) {
    const avatar = String(profileImage || '').trim();
    if (!avatar || /default_profile/i.test(avatar)) {
      return DEFAULT_ACCOUNT_AVATAR;
    }
    return avatar;
  }

  function updateStartButtonAvailability() {
    const elements = getElements();
    if (!elements.startBtn) return;

    if (context.isChecking?.()) {
      elements.startBtn.disabled = false;
      return;
    }

    const account = context.getCurrentAccount?.();
    elements.startBtn.disabled = context.isDetectingCurrentAccount?.() || !account?.screenName;
  }

  function renderCurrentAccountState() {
    const elements = getElements();
    const currentAccount = context.getCurrentAccount?.();
    const currentAccountError = context.getCurrentAccountError?.();
    const isDetectingCurrentAccount = context.isDetectingCurrentAccount?.();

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
    const normalizedAccount = account ? {
      screenName: account.screenName,
      name: account.name || account.displayName || '',
      profileImage: account.profileImage || account.avatarUrl || ''
    } : null;

    context.setCurrentAccount?.(normalizedAccount);
    context.setCurrentAccountError?.(error);

    if (normalizedAccount?.screenName) {
      context.setScreenNameValue?.(normalizedAccount.screenName);
      context.handleUsernameInputChange?.(context.normalizeUsername?.(normalizedAccount.screenName) || normalizedAccount.screenName);
    } else {
      context.setScreenNameValue?.('');
      context.handleUsernameInputChange?.('');
    }

    renderCurrentAccountState();
  }

  async function detectCurrentAccount({ quiet = false, loadCached = true } = {}) {
    context.setIsDetectingCurrentAccount?.(true);
    context.hideDetectTip?.();
    renderCurrentAccountState();

    try {
      const response = await context.runtime?.detectUsername?.();

      if (response?.success && response.data?.screenName) {
        setCurrentAccountState(response.data, null);
        if (loadCached) {
          await context.showResultsIfCached?.(response.data.screenName);
        }
        context.schedulePopupStateSave?.();
        return response.data;
      }

      const error = response?.error || {
        type: 'API_ERROR',
        message: t('detectTipError')
      };
      setCurrentAccountState(null, error);

      if (!quiet) {
        context.showDetectTip?.(error.type === 'NOT_AUTHENTICATED' ? 'notLoggedIn' : 'error');
      }

      return null;
    } catch (error) {
      console.error('[Detect] Error:', error);
      setCurrentAccountState(null, {
        type: 'API_ERROR',
        message: error.message || t('detectTipError')
      });

      if (!quiet) {
        context.showDetectTip?.('error');
      }

      return null;
    } finally {
      context.setIsDetectingCurrentAccount?.(false);
      renderCurrentAccountState();
    }
  }

  async function handleDetectUsername() {
    return await detectCurrentAccount({ quiet: false, loadCached: true });
  }

  function showDetectTip(type) {
    const elements = getElements();
    const tip = elements.detectTip;
    if (!tip) return;

    if (type === 'notLoggedIn') {
      const loginLink = `<a href="https://x.com/login" target="_blank">${t('loginToX')}</a>`;
      tip.innerHTML = t('detectTipNotLoggedIn', { loginLink });
    } else {
      tip.textContent = t('detectTipError');
    }

    tip.classList.remove('hidden');
  }

  function hideDetectTip() {
    const elements = getElements();
    elements.detectTip?.classList.add('hidden');
  }

  return {
    resolveCurrentAccountAvatar,
    updateStartButtonAvailability,
    renderCurrentAccountState,
    setCurrentAccountState,
    detectCurrentAccount,
    handleDetectUsername,
    showDetectTip,
    hideDetectTip
  };
}
