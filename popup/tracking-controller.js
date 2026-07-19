import { escapeHtml } from './formatters.js';

export function createTrackingController(context = {}) {
  const getElements = () => context.elements || {};
  const t = (...args) => context.t ? context.t(...args) : String(args[0] || '');

  function getCurrentAccountUsername() {
    return context.getCurrentAccountUsername?.() || '';
  }

  function formatDateTime(value) {
    if (!value) return t('never');
    return new Date(value).toLocaleString();
  }

  function getMutualTrackingState() {
    return context.getCurrentResults?.()?.mutualTracking || {
      targets: [],
      pendingTargets: [],
      cancelledTargets: [],
      stats: {
        totalTargets: 0,
        pendingTargets: 0,
        cancelledTargets: 0
      }
    };
  }

  function getTrackedTargetForUser(user, targets = null) {
    const source = targets || getMutualTrackingState().targets;
    const screenName = context.normalizeUsername?.(user?.screenName || '');

    return source.find((target) => {
      if (target.targetUserId && user?.id) {
        return target.targetUserId === user.id;
      }
      return context.normalizeUsername?.(target.screenName) === screenName;
    }) || null;
  }

  function findUserInCurrentResults(userId, screenName) {
    const allUsers = context.getCurrentResults?.()?.following || [];
    return allUsers.find((user) => {
      if (userId && user.id) {
        return user.id === userId;
      }
      return context.normalizeUsername?.(user.screenName) === context.normalizeUsername?.(screenName);
    }) || null;
  }

  async function refreshCurrentResultsWithTracking() {
    const currentResults = context.getCurrentResults?.();
    if (!currentResults) return;
    const prepared = await context.storage?.prepareResultsWithMutualTracking?.(currentResults);
    context.setCurrentResults?.(prepared || currentResults);
  }

  async function toggleTrackedTarget(userId, screenName) {
    const accountUsername = getCurrentAccountUsername();
    const user = findUserInCurrentResults(userId, screenName);

    if (!accountUsername || !user) {
      return;
    }

    await context.storage?.toggleMutualTarget?.(accountUsername, user);
    await refreshCurrentResultsWithTracking();
    context.showResults?.();
  }

  async function removeTrackedTarget(targetKey) {
    const accountUsername = getCurrentAccountUsername();
    if (!accountUsername || !targetKey) {
      return;
    }

    await context.storage?.removeMutualTarget?.(accountUsername, targetKey);
    await refreshCurrentResultsWithTracking();
    context.showResults?.();
  }

  function getTrackedTargetStatus(target) {
    const state = context.storage?.getMutualTargetState?.(target);

    switch (state) {
      case 'inactive':
        return { label: t('noLongerFollowingTarget'), className: 'inactive' };
      case 'mutual':
        return { label: t('currentMutualTarget'), className: 'mutual' };
      case 'cancelled':
        return { label: t('currentCancelledTarget'), className: 'cancelled' };
      case 'pending':
      default:
        return { label: t('currentPendingTarget'), className: 'pending' };
    }
  }

  function renderTrackingList(container, targets, emptyMessage = t('emptyTrackedTargets')) {
    if (!container) return;

    if (!targets.length) {
      container.innerHTML = `<div class="tracking-list-empty">${escapeHtml(emptyMessage)}</div>`;
      return;
    }

    container.innerHTML = targets.map((target) => {
      const status = getTrackedTargetStatus(target);
      const metaLines = [
        t('trackedSince', { time: formatDateTime(target.addedAt) })
      ];

      if (target.firstObservedMutualAt) {
        metaLines.push(t('firstObservedMutual', { time: formatDateTime(target.firstObservedMutualAt) }));
      }

      if (target.lastUnfollowedAfterMutualAt) {
        metaLines.push(t('observedUnfollowedAt', { time: formatDateTime(target.lastUnfollowedAfterMutualAt) }));
      }

      return `
        <div class="tracking-item" data-target-key="${escapeHtml(target.targetKey)}" data-screen-name="${escapeHtml(target.screenName)}">
          <img
            class="tracking-item-avatar"
            src="${target.profileImage || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'}"
            alt="${escapeHtml(target.displayName || target.screenName)}"
            onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 40 40%22><circle fill=%22%23cfd9de%22 cx=%2220%22 cy=%2220%22 r=%2220%22/></svg>'"
          >
          <div class="tracking-item-body">
            <div class="tracking-item-top">
              <div class="tracking-item-name">
                <div class="tracking-item-display">${escapeHtml(target.displayName || target.screenName)}</div>
                <div class="tracking-item-screen">@${escapeHtml(target.screenName)}</div>
              </div>
              <span class="tracking-status ${status.className}">${escapeHtml(status.label)}</span>
            </div>
            <div class="tracking-meta">
              ${metaLines.map((line) => `<div class="tracking-meta-line">${escapeHtml(line)}</div>`).join('')}
            </div>
            <div class="tracking-item-actions">
              <button class="tracking-open-btn" type="button" data-open-profile="${escapeHtml(target.screenName)}">${escapeHtml(t('viewProfile'))}</button>
              <button class="tracking-remove-btn" type="button" data-remove-target="${escapeHtml(target.targetKey)}">${escapeHtml(t('removeTarget'))}</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('[data-open-profile]').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.preventDefault();
        const screenName = button.dataset.openProfile;
        await context.openExternalUrl?.(`https://x.com/${screenName}`);
      });
    });

    container.querySelectorAll('[data-remove-target]').forEach((button) => {
      button.addEventListener('click', async (event) => {
        event.preventDefault();
        await removeTrackedTarget(button.dataset.removeTarget);
      });
    });
  }

  function renderMutualTargetSections() {
    const elements = getElements();
    const tracking = getMutualTrackingState();
    const totalTargets = tracking.stats.totalTargets || 0;
    const pendingTargets = tracking.stats.pendingTargets || 0;
    const cancelledTargets = tracking.stats.cancelledTargets || 0;

    if (elements.trackedTargetCount) elements.trackedTargetCount.textContent = totalTargets;
    if (elements.pendingTargetCount) elements.pendingTargetCount.textContent = pendingTargets;
    if (elements.cancelledTargetCount) elements.cancelledTargetCount.textContent = cancelledTargets;

    if (elements.trackedTargetsEmpty) {
      if (totalTargets === 0) {
        elements.trackedTargetsEmpty.classList.remove('hidden');
      } else {
        elements.trackedTargetsEmpty.classList.add('hidden');
      }
    }

    renderTrackingList(elements.trackedTargetsList, tracking.targets || []);
    renderTrackingList(elements.pendingTargetsList, tracking.pendingTargets || []);
    renderTrackingList(elements.cancelledTargetsList, tracking.cancelledTargets || []);
  }

  return {
    refreshCurrentResultsWithTracking,
    toggleTrackedTarget,
    removeTrackedTarget,
    renderTrackingList,
    renderMutualTargetSections,
    getTrackedTargetForUser,
    getMutualTrackingState,
    getCurrentAccountUsername,
    formatDateTime,
    findUserInCurrentResults,
    getTrackedTargetStatus
  };
}
