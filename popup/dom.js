/**
 * DOM helpers and element map for popup / floating surface roots.
 */

export function createDomHelpers(root = document) {
  const query = (selector) => root.querySelector(selector);
  const queryAll = (selector) => root.querySelectorAll(selector);
  const getById = (id) => (typeof root.getElementById === 'function'
    ? root.getElementById(id)
    : root.querySelector(`#${id}`));

  const isEventInsideSelector = (event, selector) => {
    const path = typeof event?.composedPath === 'function' ? event.composedPath() : [];
    if (path.length > 0) {
      return path.some((node) => node?.matches?.(selector));
    }

    return Boolean(event?.target?.closest?.(selector));
  };

  return {
    root,
    query,
    queryAll,
    getById,
    isEventInsideSelector
  };
}

/**
 * Build the full popup elements map from a root (document or floating host).
 * Replaces the old app.js initElements() body.
 */
export function createElements(root = document) {
  const { query, queryAll, getById, isEventInsideSelector } = createDomHelpers(root);

  const elements = {
    langSelect: getById('langSelect'),
    container: query('.container'),
    content: query('.content'),
    inputGroup: query('.input-group'),
    screenNameInput: getById('screenNameInput'),
    clearInputBtn: getById('clearInputBtn'),
    currentAccountAvatar: getById('currentAccountAvatar'),
    currentAccountValue: getById('currentAccountValue'),
    currentAccountHandle: getById('currentAccountHandle'),
    currentAccountSecondary: getById('currentAccountSecondary'),
    refreshAccountBtn: getById('refreshAccountBtn'),
    clearAllDataBtn: getById('clearAllDataBtn'),
    detectBtn: getById('detectBtn'),
    startBtn: getById('startBtn'),
    recentDropdown: getById('recentDropdown'),
    recentList: getById('recentList'),
    clearHistoryBtn: getById('clearHistoryBtn'),
    detectTip: getById('detectTip'),
    progressSection: getById('progressSection'),
    progressFill: getById('progressFill'),
    progressText: getById('progressText'),
    progressActions: getById('progressActions'),
    resumeCheckBtn: getById('resumeCheckBtn'),
    errorSection: getById('errorSection'),
    errorTitle: getById('errorTitle'),
    errorMessage: getById('errorMessage'),
    errorHint: getById('errorHint'),
    errorActionBtn: getById('errorActionBtn'),
    reportIssueBtn: getById('reportIssueBtn'),
    confirmDialogBackdrop: getById('confirmDialogBackdrop'),
    confirmDialog: getById('confirmDialog'),
    confirmDialogTitle: getById('confirmDialogTitle'),
    confirmDialogMessage: getById('confirmDialogMessage'),
    confirmDialogCancelBtn: getById('confirmDialogCancelBtn'),
    confirmDialogConfirmBtn: getById('confirmDialogConfirmBtn'),
    resultsSection: getById('resultsSection'),
    limitWarning: getById('limitWarning'),
    limitWarningText: getById('limitWarningText'),
    limitWarningLink: getById('limitWarningLink'),
    continueCheckBtn: getById('continueCheckBtn'),
    stats: query('.stats'),
    totalCount: getById('totalCount'),
    mutualCount: getById('mutualCount'),
    notFollowingCount: getById('notFollowingCount'),
    resultsSearchSection: getById('resultsSearchSection'),
    resultsSearchGroup: getById('resultsSearchGroup'),
    resultsSearchInput: getById('resultsSearchInput'),
    resultsSearchClearBtn: getById('resultsSearchClearBtn'),
    filterTabsBar: query('.filter-tabs'),
    filterTabs: queryAll('.filter-tab'),
    userList: getById('userList'),
    lastCheckInfo: getById('lastCheckInfo'),
    emptyState: getById('emptyState'),
    versionInfo: getById('versionInfo'),
    updateLink: getById('updateLink'),
    updateMessage: getById('updateMessage'),
    serverNotification: getById('serverNotification'),
    openFloatingPanelBtn: getById('openFloatingPanelBtn'),
    mutualTargetsSection: getById('mutualTargetsSection'),
    trackedTargetCount: getById('trackedTargetCount'),
    pendingTargetCount: getById('pendingTargetCount'),
    cancelledTargetCount: getById('cancelledTargetCount'),
    trackedTargetsEmpty: getById('trackedTargetsEmpty'),
    trackedTargetsList: getById('trackedTargetsList'),
    pendingTargetsList: getById('pendingTargetsList'),
    cancelledTargetsList: getById('cancelledTargetsList')
  };

  return {
    elements,
    query,
    queryAll,
    getById,
    isEventInsideSelector
  };
}
