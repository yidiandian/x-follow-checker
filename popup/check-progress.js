// Progress UI helpers shared by check-controller

export function applyCheckingState(elements, checking, updateStartButtonAvailability) {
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

  updateStartButtonAvailability?.();
}

export function applyProgressResumeVisible(elements, visible) {
  if (!elements.progressActions) return;
  elements.progressActions.classList.toggle('hidden', !visible);
  if (elements.resumeCheckBtn) {
    elements.resumeCheckBtn.disabled = false;
  }
}

export function normalizeScanProgress(state = null) {
  if (!state) return null;
  return {
    status: state.status || null,
    loaded: state.loaded ?? state.progress?.loaded ?? 0,
    page: state.page ?? state.progress?.page ?? 0,
    totalEstimate: state.totalEstimate || 0,
    nextResumeAt: state.nextResumeAt || null,
    canContinue: Boolean(state.canContinue || state.status === 'paused' || state.status === 'cooldown'),
    error: state.error || state.lastError || null
  };
}

export function applyProgressBar(elements, percent, text) {
  if (elements.progressFill) elements.progressFill.style.width = `${percent}%`;
  if (elements.progressText) elements.progressText.textContent = text;
}

export function computeProgressPercent(loaded, totalEstimate) {
  const total = Math.max(totalEstimate || 0, loaded || 0, 1);
  const progressPercent = ((loaded || 0) / total) * 100;
  return {
    percent: Math.min(95, progressPercent),
    total
  };
}
