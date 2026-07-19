// Chrome storage utilities

const STORAGE_KEYS = {
  LANGUAGE: 'language',
  LAST_CHECK: 'lastCheck',
  CACHED_RESULTS: 'cachedResults',
  CHECKPOINT: 'checkpoint',
  USERNAME_HISTORY: 'usernameHistory',
  LAST_SELECTED_USERNAME: 'lastSelectedUsername',
  POPUP_UI_STATE: 'popupUiState',
  MUTUAL_TARGETS: 'mutualTargets'
};

const MAX_USERNAME_HISTORY = 10;
let popupStorageAreaPromise = null;

function isExtensionPageContext() {
  const protocol = globalThis?.location?.protocol;
  return protocol === 'chrome-extension:' ||
    protocol === 'moz-extension:' ||
    protocol === 'edge-extension:';
}

async function getPopupStorageArea() {
  if (!popupStorageAreaPromise) {
    popupStorageAreaPromise = (async () => {
      if (!isExtensionPageContext()) {
        return chrome.storage.local;
      }

      const sessionArea = chrome?.storage?.session;

      if (sessionArea?.get && sessionArea?.set && sessionArea?.remove) {
        try {
          await sessionArea.get(STORAGE_KEYS.POPUP_UI_STATE);
          return sessionArea;
        } catch {
          return chrome.storage.local;
        }
      }

      return chrome.storage.local;
    })();
  }

  return popupStorageAreaPromise;
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase();
}

function getAccountKey(accountUsername) {
  return normalizeKey(accountUsername);
}

function buildTargetKey(user) {
  if (user?.targetKey) return user.targetKey;
  if (user?.targetUserId) return `id:${user.targetUserId}`;
  if (user?.id) return `id:${user.id}`;
  return `screen:${normalizeKey(user?.screenName)}`;
}

function createTargetRecord(user, now) {
  const currentFollowedBy = Boolean(user?.followedBy);
  return {
    targetKey: buildTargetKey(user),
    targetUserId: user?.id || user?.targetUserId || null,
    screenName: user?.screenName || '',
    displayName: user?.name || user?.displayName || user?.screenName || '',
    profileImage: user?.profileImage || user?.avatarUrl || '',
    note: user?.note || '',
    addedAt: now,
    updatedAt: now,
    currentFollowing: user ? true : null,
    currentFollowedBy,
    wasEverMutual: currentFollowedBy,
    firstObservedMutualAt: currentFollowedBy ? now : null,
    lastObservedMutualAt: currentFollowedBy ? now : null,
    lastUnfollowedAfterMutualAt: null,
    lastCheckedAt: user ? now : null,
    lastSyncedResultTimestamp: null,
    events: []
  };
}

function updateTargetProfile(target, user) {
  if (user?.id) {
    target.targetUserId = user.id;
  }
  if (user?.screenName) {
    target.screenName = user.screenName;
  }
  if (user?.name) {
    target.displayName = user.name;
  } else if (user?.displayName) {
    target.displayName = user.displayName;
  }
  if (user?.profileImage || user?.avatarUrl) {
    target.profileImage = user.profileImage || user.avatarUrl;
  }
}

function appendTargetEvent(target, eventType, detectedAt) {
  const nextEvents = Array.isArray(target.events) ? target.events.slice() : [];
  nextEvents.push({
    type: eventType,
    detectedAt
  });
  target.events = nextEvents.slice(-20);
}

function cloneResults(results) {
  return results ? { ...results } : results;
}

function buildDerivedResults(results) {
  if (!results) {
    return results;
  }

  const following = Array.isArray(results.following) ? results.following.slice() : [];
  const mutual = following.filter((user) => Boolean(user?.followedBy));
  const notFollowingBack = following.filter((user) => !user?.followedBy);
  const isComplete = results.isComplete !== false &&
    !results.hitLimit &&
    !results.hasMore &&
    !results.nextCursor;

  return {
    ...cloneResults(results),
    following,
    mutual,
    notFollowingBack,
    stats: {
      total: following.length,
      mutualCount: mutual.length,
      notFollowingBackCount: notFollowingBack.length
    },
    isComplete,
    hitLimit: false,
    hasMore: false,
    nextCursor: null
  };
}

function buildFollowingLookup(results) {
  const lookup = new Map();
  const users = Array.isArray(results?.following) ? results.following : [];

  users.forEach((user) => {
    if (!user) return;
    if (user.id) {
      lookup.set(`id:${user.id}`, user);
    }
    if (user.screenName) {
      lookup.set(`screen:${normalizeKey(user.screenName)}`, user);
    }
  });

  return lookup;
}

function getTrackedUserMatch(target, lookup) {
  if (!target) return null;

  if (target.targetUserId) {
    const byId = lookup.get(`id:${target.targetUserId}`);
    if (byId) return byId;
  }

  if (target.screenName) {
    return lookup.get(`screen:${normalizeKey(target.screenName)}`) || null;
  }

  return null;
}

function sortTargets(targets) {
  return targets.slice().sort((left, right) => {
    const rightTime = right.lastCheckedAt || right.updatedAt || right.addedAt || 0;
    const leftTime = left.lastCheckedAt || left.updatedAt || left.addedAt || 0;
    return rightTime - leftTime;
  });
}

export function getMutualTargetState(target) {
  if (!target) return 'unknown';
  if (target.currentFollowing === false) return 'inactive';
  if (target.currentFollowedBy === true) return 'mutual';
  if (target.currentFollowedBy === false && target.wasEverMutual) {
    return 'cancelled';
  }
  if (target.currentFollowedBy === false) return 'pending';
  return 'unknown';
}

function buildTrackingSummary(targetMap) {
  const targets = sortTargets(Object.values(targetMap || {}));
  const pendingTargets = targets.filter((target) => getMutualTargetState(target) === 'pending');
  const cancelledTargets = targets.filter((target) => getMutualTargetState(target) === 'cancelled');

  return {
    targets,
    pendingTargets,
    cancelledTargets,
    stats: {
      totalTargets: targets.length,
      pendingTargets: pendingTargets.length,
      cancelledTargets: cancelledTargets.length
    }
  };
}

async function getMutualTargetsStore() {
  return (await get(STORAGE_KEYS.MUTUAL_TARGETS)) || {};
}

async function setMutualTargetsStore(store) {
  await set(STORAGE_KEYS.MUTUAL_TARGETS, store);
}

export async function get(key) {
  const result = await chrome.storage.local.get(key);
  return result[key];
}

export async function set(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

export async function remove(key) {
  await chrome.storage.local.remove(key);
}

export async function getLanguage() {
  const saved = await get(STORAGE_KEYS.LANGUAGE);
  if (saved) return saved;
  const browserLang = (navigator.language || '').toLowerCase();
  if (browserLang.startsWith('zh-tw') || browserLang.startsWith('zh-hant')) return 'zh-TW';
  if (browserLang.startsWith('zh')) return 'zh';
  return 'en';
}

export async function setLanguage(lang) {
  await set(STORAGE_KEYS.LANGUAGE, lang);
}

export async function getLastCheck() {
  return await get(STORAGE_KEYS.LAST_CHECK);
}

export async function setLastCheck(timestamp) {
  await set(STORAGE_KEYS.LAST_CHECK, timestamp);
}

// Get cached results for a specific username (or all if no username provided)
export async function getCachedResults(username = null) {
  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};

  if (username) {
    const key = username.toLowerCase();
    return allCached[key] || null;
  }

  return allCached;
}

// Get the most recent cached result (for backward compatibility)
export async function getMostRecentCachedResults() {
  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};

  let mostRecent = null;
  let mostRecentTime = 0;

  for (const key in allCached) {
    if (allCached[key]?.timestamp > mostRecentTime) {
      mostRecentTime = allCached[key].timestamp;
      mostRecent = allCached[key];
    }
  }

  return mostRecent;
}

export async function setCachedResults(results) {
  const username = results?.user?.screenName;
  if (!username) return;

  const key = username.toLowerCase();
  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};
  const timestamp = results.timestamp || Date.now();
  const following = Array.isArray(results.following) ? results.following : [];

  allCached[key] = {
    user: results.user,
    following,
    isComplete: true,
    timestamp
  };

  await set(STORAGE_KEYS.CACHED_RESULTS, allCached);
}

export async function clearCachedResults() {
  await remove(STORAGE_KEYS.CACHED_RESULTS);
}

export async function cleanupCachedResults() {
  const history = await getRecentUsernames();
  const historyLower = history.map((username) => username.toLowerCase());
  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};

  const cleaned = {};
  for (const key in allCached) {
    if (historyLower.includes(key)) {
      cleaned[key] = allCached[key];
    }
  }

  await set(STORAGE_KEYS.CACHED_RESULTS, cleaned);
}

// Checkpoint for resuming interrupted checks
export async function saveCheckpoint(checkpoint) {
  await set(STORAGE_KEYS.CHECKPOINT, {
    ...checkpoint,
    timestamp: Date.now()
  });
}

export async function getCheckpoint() {
  const checkpoint = await get(STORAGE_KEYS.CHECKPOINT);
  if (checkpoint && Date.now() - checkpoint.timestamp < 3600000) {
    return checkpoint;
  }
  return null;
}

export async function clearCheckpoint() {
  await remove(STORAGE_KEYS.CHECKPOINT);
}

// Username history functions
export async function getRecentUsernames() {
  return (await get(STORAGE_KEYS.USERNAME_HISTORY)) || [];
}

export async function addRecentUsername(username) {
  if (!username) return;

  const history = await getRecentUsernames();
  const filtered = history.filter((item) => item.toLowerCase() !== username.toLowerCase());
  filtered.unshift(username);

  const limited = filtered.slice(0, MAX_USERNAME_HISTORY);

  await set(STORAGE_KEYS.USERNAME_HISTORY, limited);
  await cleanupCachedResults();
}

export async function clearUsernameHistory() {
  await remove(STORAGE_KEYS.USERNAME_HISTORY);
}

export async function deleteUsername(username) {
  if (!username) return;

  const key = username.toLowerCase();

  const history = await getRecentUsernames();
  const filtered = history.filter((item) => item.toLowerCase() !== key);
  await set(STORAGE_KEYS.USERNAME_HISTORY, filtered);

  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};
  if (allCached[key]) {
    delete allCached[key];
    await set(STORAGE_KEYS.CACHED_RESULTS, allCached);
  }

  const lastSelected = await getLastSelectedUsername();
  if (lastSelected && lastSelected.toLowerCase() === key) {
    await remove(STORAGE_KEYS.LAST_SELECTED_USERNAME);
  }

  const allTargets = await getMutualTargetsStore();
  if (allTargets[key]) {
    delete allTargets[key];
    await setMutualTargetsStore(allTargets);
  }

  return filtered;
}

// Last selected username functions
export async function getLastSelectedUsername() {
  return await get(STORAGE_KEYS.LAST_SELECTED_USERNAME);
}

export async function setLastSelectedUsername(username) {
  if (username) {
    await set(STORAGE_KEYS.LAST_SELECTED_USERNAME, username);
  }
}

export async function getMutualTargets(accountUsername) {
  const accountKey = getAccountKey(accountUsername);
  if (!accountKey) return [];

  const store = await getMutualTargetsStore();
  return sortTargets(Object.values(store[accountKey] || {}));
}

export async function addMutualTarget(accountUsername, user) {
  const accountKey = getAccountKey(accountUsername);
  if (!accountKey || !user?.screenName) return null;

  const store = await getMutualTargetsStore();
  const accountTargets = { ...(store[accountKey] || {}) };
  const targetKey = buildTargetKey(user);
  const now = Date.now();
  const existing = accountTargets[targetKey] || createTargetRecord(user, now);

  updateTargetProfile(existing, user);
  existing.updatedAt = now;
  existing.currentFollowing = true;
  existing.currentFollowedBy = Boolean(user.followedBy);
  existing.lastCheckedAt = now;
  if (existing.currentFollowedBy) {
    existing.wasEverMutual = true;
    existing.firstObservedMutualAt = existing.firstObservedMutualAt || now;
    existing.lastObservedMutualAt = now;
  }
  accountTargets[targetKey] = existing;
  store[accountKey] = accountTargets;

  await setMutualTargetsStore(store);
  return existing;
}

export async function removeMutualTarget(accountUsername, targetKey) {
  const accountKey = getAccountKey(accountUsername);
  if (!accountKey || !targetKey) return false;

  const store = await getMutualTargetsStore();
  const accountTargets = { ...(store[accountKey] || {}) };

  if (!accountTargets[targetKey]) {
    return false;
  }

  delete accountTargets[targetKey];

  if (Object.keys(accountTargets).length === 0) {
    delete store[accountKey];
  } else {
    store[accountKey] = accountTargets;
  }

  await setMutualTargetsStore(store);
  return true;
}

export async function toggleMutualTarget(accountUsername, user) {
  const accountKey = getAccountKey(accountUsername);
  if (!accountKey || !user?.screenName) {
    return { tracked: false, targetKey: null };
  }

  const targetKey = buildTargetKey(user);
  const store = await getMutualTargetsStore();
  const accountTargets = { ...(store[accountKey] || {}) };

  if (accountTargets[targetKey]) {
    delete accountTargets[targetKey];
    if (Object.keys(accountTargets).length === 0) {
      delete store[accountKey];
    } else {
      store[accountKey] = accountTargets;
    }
    await setMutualTargetsStore(store);
    return { tracked: false, targetKey };
  }

  const now = Date.now();
  const target = createTargetRecord(user, now);
  updateTargetProfile(target, user);
  accountTargets[targetKey] = target;
  store[accountKey] = accountTargets;
  await setMutualTargetsStore(store);

  return { tracked: true, targetKey };
}

export async function prepareResultsWithMutualTracking(results) {
  if (!results?.user?.screenName) {
    return results;
  }

  const derivedResults = buildDerivedResults(results);
  const accountKey = getAccountKey(results.user.screenName);
  const store = await getMutualTargetsStore();
  const accountTargets = { ...(store[accountKey] || {}) };
  const followingLookup = buildFollowingLookup(derivedResults);
  const resultTimestamp = derivedResults.timestamp || Date.now();
  const isComplete = derivedResults.isComplete !== false;

  if (!isComplete) {
    return {
      ...derivedResults,
      mutualTracking: buildTrackingSummary(accountTargets)
    };
  }

  let changed = false;

  Object.values(accountTargets).forEach((target) => {
    const previousFollowedBy = target.currentFollowedBy;
    const previousFollowing = target.currentFollowing;
    const hadPreviousSync = target.lastSyncedResultTimestamp !== null && target.lastSyncedResultTimestamp !== undefined;
    const alreadySyncedForThisResult = target.lastSyncedResultTimestamp === resultTimestamp;
    const matchedUser = getTrackedUserMatch(target, followingLookup);

    if (matchedUser) {
      updateTargetProfile(target, matchedUser);
    }

    const currentFollowing = Boolean(matchedUser);
    const currentFollowedBy = currentFollowing ? Boolean(matchedUser.followedBy) : false;

    target.currentFollowing = currentFollowing;
    target.currentFollowedBy = currentFollowedBy;
    target.lastCheckedAt = resultTimestamp;
    target.updatedAt = Date.now();

    if (currentFollowing && currentFollowedBy) {
      if (!target.firstObservedMutualAt) {
        target.firstObservedMutualAt = resultTimestamp;
      }
      target.lastObservedMutualAt = resultTimestamp;
      target.wasEverMutual = true;
    }

    if (!alreadySyncedForThisResult) {
      if (hadPreviousSync) {
        if (previousFollowedBy === false && currentFollowing && currentFollowedBy) {
          appendTargetEvent(target, 'followed_back', resultTimestamp);
        }

        if (previousFollowedBy === true && currentFollowing && !currentFollowedBy) {
          target.lastUnfollowedAfterMutualAt = resultTimestamp;
          appendTargetEvent(target, 'unfollowed_after_mutual', resultTimestamp);
        }
      }

      if (!hadPreviousSync && currentFollowing && currentFollowedBy && !target.firstObservedMutualAt) {
        target.firstObservedMutualAt = resultTimestamp;
      }

      if (!hadPreviousSync && currentFollowing && currentFollowedBy) {
        target.lastObservedMutualAt = resultTimestamp;
      }

      if (!currentFollowing && previousFollowing !== false) {
        appendTargetEvent(target, 'no_longer_following', resultTimestamp);
      }

      target.lastSyncedResultTimestamp = resultTimestamp;
      changed = true;
    }
  });

  if (changed) {
    store[accountKey] = accountTargets;
    await setMutualTargetsStore(store);
  }

  const trackingSummary = buildTrackingSummary(accountTargets);
  return {
    ...derivedResults,
    mutualTracking: trackingSummary
  };
}

// Clear all user data for privacy
export async function clearAllUserData() {
  await remove(STORAGE_KEYS.USERNAME_HISTORY);
  await remove(STORAGE_KEYS.CACHED_RESULTS);
  await remove(STORAGE_KEYS.LAST_CHECK);
  await remove(STORAGE_KEYS.CHECKPOINT);
  await remove(STORAGE_KEYS.LAST_SELECTED_USERNAME);
  await remove(STORAGE_KEYS.MUTUAL_TARGETS);
}

// Popup UI state (session storage if available)
export async function getPopupUiState() {
  const storageArea = await getPopupStorageArea();
  const result = await storageArea.get(STORAGE_KEYS.POPUP_UI_STATE);
  return result[STORAGE_KEYS.POPUP_UI_STATE] || null;
}

export async function setPopupUiState(state) {
  const storageArea = await getPopupStorageArea();
  await storageArea.set({ [STORAGE_KEYS.POPUP_UI_STATE]: state });
}

export async function clearPopupUiState() {
  const storageArea = await getPopupStorageArea();
  await storageArea.remove(STORAGE_KEYS.POPUP_UI_STATE);
}

export { STORAGE_KEYS, buildTargetKey };
