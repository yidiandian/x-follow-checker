import { escapeHtml } from './formatters.js';
import { normalizeUsername, setInputValue, updateInputClearState } from './input-utils.js';

export function createResultsController(context = {}) {
  const SEARCHABLE_FILTERS = new Set([
    'notFollowing',
    'trackedTargets',
    'pendingTargets',
    'cancelledTargets'
  ]);

  const getElements = () => context.elements || {};
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  function getResultSearchCopy() {
    return context.getResultSearchCopy?.() || {
      placeholder: 'Search',
      empty: 'No matching users found.',
      emptyList: 'No users in this list.',
      clear: 'Clear search'
    };
  }

  function isSearchableFilter(filter = context.getCurrentFilter?.()) {
    return SEARCHABLE_FILTERS.has(filter);
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .trim()
      .replace(/^[@\uFF20]+/, '')
      .toLowerCase();
  }

  function clearResultSearchValues() {
    context.clearResultSearchValues?.();
  }

  function getCurrentFilterSearchValue(filter = context.getCurrentFilter?.()) {
    if (!isSearchableFilter(filter)) return '';
    return context.getResultSearchValue?.(filter) || '';
  }

  function setCurrentFilterSearchValue(value, filter = context.getCurrentFilter?.()) {
    if (!isSearchableFilter(filter)) return;
    context.setResultSearchValue?.(filter, String(value || ''));
  }

  function syncResultsSearchState() {
    const elements = getElements();
    if (!elements.resultsSearchSection || !elements.resultsSearchInput) {
      return;
    }

    const shouldShow = Boolean(context.getCurrentResults?.()) && isSearchableFilter();
    elements.resultsSearchSection.classList.toggle('hidden', !shouldShow);

    if (!shouldShow) {
      elements.resultsSearchInput.value = '';
      elements.resultsSearchGroup?.classList.remove('has-value');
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

  function getCurrentFilterDataset() {
    const tracking = context.trackingController?.getMutualTrackingState?.() || {
      targets: [],
      pendingTargets: [],
      cancelledTargets: []
    };

    switch (context.getCurrentFilter?.()) {
      case 'mutual':
        return {
          type: 'users',
          items: context.getCurrentResults?.()?.mutual || []
        };
      case 'notFollowing':
        return {
          type: 'users',
          items: context.getCurrentResults?.()?.notFollowingBack || []
        };
      case 'trackedTargets':
        return { type: 'tracking', items: tracking.targets || [] };
      case 'pendingTargets':
        return { type: 'tracking', items: tracking.pendingTargets || [] };
      case 'cancelledTargets':
        return { type: 'tracking', items: tracking.cancelledTargets || [] };
      case 'all':
      default:
        return {
          type: 'users',
          items: context.getCurrentResults?.()?.following || []
        };
    }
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

  function handleStatsClick(event) {
    if (!context.getCurrentResults?.()) return;
    const filter = event.currentTarget?.dataset?.filter || 'all';
    setFilter(filter);
    context.scrollToShowElement?.(getElements().userList, getElements().content);
  }

  function getCurrentAccountUsername() {
    return context.getCurrentAccountUsername?.() || context.getCurrentResults?.()?.user?.screenName || '';
  }

  function renderTrackingList(container, targets, emptyMessage = t('emptyTrackedTargets')) {
    return context.trackingController?.renderTrackingList?.(container, targets, emptyMessage);
  }

  function renderMutualTargetSections() {
    return context.trackingController?.renderMutualTargetSections?.();
  }

  async function refreshCurrentResultsWithTracking() {
    return await context.trackingController?.refreshCurrentResultsWithTracking?.();
  }

  async function toggleTrackedTarget(userId, screenName) {
    return await context.trackingController?.toggleTrackedTarget?.(userId, screenName);
  }

  async function removeTrackedTarget(targetKey) {
    return await context.trackingController?.removeTrackedTarget?.(targetKey);
  }

  function getTrackedTargetForUser(user, targets = null) {
    return context.trackingController?.getTrackedTargetForUser?.(user, targets) || null;
  }

  function getTrackedTargetStatus(target) {
    return context.trackingController?.getTrackedTargetStatus?.(target) || { label: '', className: '' };
  }

  async function showResultsIfCached(username) {
    const normalizedInput = normalizeUsername(username);
    const cached = await context.storage?.getCachedResults?.(normalizedInput);

    if (cached) {
      const preparedResults = await context.storage?.prepareResultsWithMutualTracking?.(cached);

      if (preparedResults?.isComplete === false) {
        context.setCurrentResults?.(null);
        context.hideAllSections?.();
        context.showSection?.(getElements().emptyState);
        context.schedulePopupStateSave?.();
        return null;
      }

      context.setCurrentResults?.(preparedResults);
      showResults();
      return preparedResults;
    }

    context.setCurrentResults?.(null);
    context.hideAllSections?.();
    context.showSection?.(getElements().emptyState);
    context.schedulePopupStateSave?.();
    return null;
  }

  function setFilter(filter) {
    context.setCurrentFilter?.(filter);

    const elements = getElements();
    (elements.filterTabs || []).forEach((tab) => {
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
    context.schedulePopupStateSave?.();
  }

  function renderUserList() {
    const currentResults = context.getCurrentResults?.();
    if (!currentResults) return;

    const elements = getElements();
    const trackingTargets = context.trackingController?.getMutualTrackingState?.().targets || [];
    const currentDataset = getCurrentFilterDataset();
    const datasetItems = getFilteredDatasetItems(currentDataset);
    const hasActiveSearch = normalizeSearchText(getCurrentFilterSearchValue()).length > 0;
    const allowTrackingToggle = context.getCurrentFilter?.() === 'notFollowing';

    elements.userList?.classList.toggle('is-tracking-list', currentDataset.type === 'tracking');

    if (currentDataset.type === 'tracking') {
      renderTrackingList(
        elements.userList,
        datasetItems,
        getCurrentListEmptyMessage(hasActiveSearch, 'tracking')
      );
      return;
    }

    if (!Array.isArray(datasetItems) || datasetItems.length === 0) {
      if (elements.userList) {
        elements.userList.innerHTML = `<div class="user-list-empty">${escapeHtml(getCurrentListEmptyMessage(hasActiveSearch, 'users'))}</div>`;
      }
      return;
    }

    if (!elements.userList) return;

    elements.userList.innerHTML = datasetItems.map((user) => `
      <div class="user-item" data-screen-name="${escapeHtml(user.screenName)}" data-user-id="${escapeHtml(user.id || '')}">
        <img
          class="user-avatar"
          src="${user.profileImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'}"
          alt="${escapeHtml(user.name)}"
          onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'"
        >
        <div class="user-info">
          <div class="user-name">
            <span class="user-display-name">${escapeHtml(user.name)}</span>
          </div>
          <div class="user-screen-name">@${escapeHtml(user.screenName)}</div>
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
            ${user.followedBy ? '💝' : '❌'}
          </span>
          <span class="user-arrow">→</span>
        </div>
      </div>
    `).join('');

    elements.userList.querySelectorAll('.user-item').forEach((item) => {
      item.addEventListener('click', async () => {
        const screenName = item.dataset.screenName;
        await context.openExternalUrl?.(`https://x.com/${screenName}`);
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

  function showResults() {
    const currentResults = context.getCurrentResults?.();
    context.hideAllSections?.();
    context.showSection?.(getElements().resultsSection);

    if (!currentResults) return;

    context.setCurrentScanProgress?.(null);
    context.setProgressResumeVisible?.(false);
    getElements().limitWarning?.classList.add('hidden');
    getElements().continueCheckBtn?.classList.add('hidden');
    context.getAppClassTarget?.()?.classList?.remove?.('limit-warning-visible');
    getElements().container?.classList.remove('limit-warning-visible');

    if (getElements().totalCount) getElements().totalCount.textContent = currentResults.stats.total;
    if (getElements().mutualCount) getElements().mutualCount.textContent = currentResults.stats.mutualCount;
    if (getElements().notFollowingCount) getElements().notFollowingCount.textContent = currentResults.stats.notFollowingBackCount;

    const lastCheck = currentResults.timestamp ? new Date(currentResults.timestamp) : new Date();
    if (getElements().lastCheckInfo) {
      getElements().lastCheckInfo.textContent = t('lastChecked', {
        time: lastCheck.toLocaleString()
      });
    }

    syncResultsSearchState();
    renderUserList();
    renderMutualTargetSections();
    context.schedulePopupStateSave?.();
  }

  return {
    getResultSearchCopy,
    isSearchableFilter,
    normalizeSearchText,
    clearResultSearchValues,
    getCurrentFilterSearchValue,
    setCurrentFilterSearchValue,
    syncResultsSearchState,
    getCurrentFilterDataset,
    getFilteredDatasetItems,
    getCurrentListEmptyMessage,
    handleStatsClick,
    showResultsIfCached,
    showResults,
    setFilter,
    renderUserList,
    refreshCurrentResultsWithTracking,
    toggleTrackedTarget,
    removeTrackedTarget,
    getCurrentAccountUsername,
    renderTrackingList,
    renderMutualTargetSections,
    getTrackedTargetForUser,
    getTrackedTargetStatus
  };
}
