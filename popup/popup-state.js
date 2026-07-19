export const DEFAULT_RESULT_SEARCH_VALUES = {
  notFollowing: '',
  trackedTargets: '',
  pendingTargets: '',
  cancelledTargets: ''
};

export function createPopupState(initialState = {}) {
  return {
    currentResults: null,
    currentScanProgress: null,
    currentFilter: 'all',
    isChecking: false,
    lastInputUsername: '',
    isRestoringState: false,
    lastErrorInfo: null,
    currentAccount: null,
    currentAccountError: null,
    isDetectingCurrentAccount: false,
    resultSearchValues: {
      ...DEFAULT_RESULT_SEARCH_VALUES,
      ...(initialState.resultSearchValues || {})
    },
    ...initialState,
    resultSearchValues: {
      ...DEFAULT_RESULT_SEARCH_VALUES,
      ...(initialState.resultSearchValues || {})
    }
  };
}

export function clearResultSearchValues(state) {
  if (!state?.resultSearchValues) return;
  Object.keys(DEFAULT_RESULT_SEARCH_VALUES).forEach((key) => {
    state.resultSearchValues[key] = '';
  });
}
