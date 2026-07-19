export function createErrorController(context = {}) {
  const getElements = () => context.elements || {};
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  let confirmDialogState = null;
  let confirmDialogResolver = null;
  let confirmDialogPreviousFocus = null;

  function renderConfirmDialog() {
    const elements = getElements();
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
    const elements = getElements();
    if (!elements.confirmDialogBackdrop || !elements.confirmDialogCancelBtn || !elements.confirmDialogConfirmBtn) {
      return Promise.resolve(Boolean(globalThis.confirm?.(t(options.messageKey, options.messageParams || {}))));
    }

    if (confirmDialogResolver) {
      closeConfirmDialog(false);
    }

    confirmDialogPreviousFocus = context.pageDocument?.activeElement || null;
    confirmDialogState = {
      titleKey: options.titleKey,
      messageKey: options.messageKey,
      messageParams: options.messageParams || null,
      confirmKey: options.confirmKey || 'clearAllData',
      cancelKey: options.cancelKey || 'cancelAction'
    };
    renderConfirmDialog();

    context.appWindow?.requestAnimationFrame?.(() => {
      elements.confirmDialogCancelBtn?.focus?.();
    });

    return new Promise((resolve) => {
      confirmDialogResolver = resolve;
    });
  }

  function hasOpenConfirmDialog() {
    return Boolean(confirmDialogState);
  }

  function showError(type, title, message, options = {}) {
    context.setLastErrorInfo?.({
      type,
      title,
      message,
      error: options.error || null,
      titleKey: options.titleKey,
      messageKey: options.messageKey
    });

    renderErrorState(context.getLastErrorInfo?.() || null);
  }

  function renderErrorState(state, options = {}) {
    if (!state) return;
    const elements = getElements();
    const { skipSectionReset = false } = options;

    if (!skipSectionReset) {
      context.hideAllSections?.();
      context.showSection?.(elements.errorSection);
    } else {
      elements.errorSection?.classList.remove('hidden');
    }

    const resolvedTitle = state.titleKey
      ? t(state.titleKey)
      : state.error
        ? context.getErrorTitle?.(state.error.type || state.type) || t('error')
        : (state.title || t('error'));

    const resolvedMessage = state.messageKey
      ? t(state.messageKey)
      : state.error
        ? context.getErrorMessage?.(state.error) || t('unexpectedError')
        : (state.message || t('unexpectedError'));

    if (elements.errorTitle) elements.errorTitle.textContent = resolvedTitle;
    if (elements.errorMessage) elements.errorMessage.textContent = resolvedMessage;

    elements.errorActionBtn?.classList.add('hidden');
    elements.reportIssueBtn?.classList.add('hidden');
    elements.errorHint?.classList.add('hidden');

    if (state.type === 'INPUT_REQUIRED') {
      return;
    }

    const effectiveType = state.error?.type || state.type;

    if (effectiveType === 'NOT_AUTHENTICATED') {
      if (elements.errorActionBtn) {
        elements.errorActionBtn.textContent = t('openX');
        elements.errorActionBtn.classList.remove('hidden');
        elements.errorActionBtn.onclick = async () => {
          await context.openExternalUrl?.('https://x.com/login');
        };
      }
      if (elements.errorHint) {
        elements.errorHint.textContent = t('alsoInputUsername');
        elements.errorHint.classList.remove('hidden');
      }
    } else if (effectiveType === 'RATE_LIMITED') {
      if (elements.errorActionBtn) {
        elements.errorActionBtn.textContent = t('retry');
        elements.errorActionBtn.classList.remove('hidden');
        elements.errorActionBtn.onclick = context.handleStartCheck;
      }
    } else {
      if (elements.errorActionBtn) {
        elements.errorActionBtn.textContent = t('retry');
        elements.errorActionBtn.classList.remove('hidden');
        elements.errorActionBtn.onclick = context.handleStartCheck;
      }
      if (elements.reportIssueBtn) {
        elements.reportIssueBtn.classList.remove('hidden');
        elements.reportIssueBtn.onclick = async () => {
          const issueTitle = encodeURIComponent(`Error: ${resolvedMessage}`);
          const issueBody = encodeURIComponent(`**Error Type:** ${effectiveType}\n**Error Message:** ${resolvedMessage}\n\n**Steps to reproduce:**\n1. \n\n**Browser:** ${navigator.userAgent}`);
          await context.openExternalUrl?.(`https://github.com/huangsen365/x-follow-checker/issues/new?title=${issueTitle}&body=${issueBody}`);
        };
      }
    }
  }

  function refreshErrorText() {
    const state = context.getLastErrorInfo?.();
    const elements = getElements();
    if (!state) return;
    if (elements.errorSection?.classList.contains('hidden')) return;
    renderErrorState(state, { skipSectionReset: true });
  }

  return {
    showError,
    renderErrorState,
    refreshErrorText,
    openConfirmDialog,
    closeConfirmDialog,
    renderConfirmDialog,
    hasOpenConfirmDialog
  };
}
