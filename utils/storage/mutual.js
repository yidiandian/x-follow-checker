import { STORAGE_KEYS } from './keys.js';
import { get, set, remove, normalizeKey } from './core.js';

export function getAccountKey(accountUsername) {
  return normalizeKey(accountUsername);
}

export function buildTargetKey(user) {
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

export async function getMutualTargetsStore() {
  return (await get(STORAGE_KEYS.MUTUAL_TARGETS)) || {};
}

export async function setMutualTargetsStore(store) {
  await set(STORAGE_KEYS.MUTUAL_TARGETS, store);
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

export async function clearAllUserData() {
  await remove(STORAGE_KEYS.USERNAME_HISTORY);
  await remove(STORAGE_KEYS.CACHED_RESULTS);
  await remove(STORAGE_KEYS.LAST_CHECK);
  await remove(STORAGE_KEYS.CHECKPOINT);
  await remove(STORAGE_KEYS.LAST_SELECTED_USERNAME);
  await remove(STORAGE_KEYS.MUTUAL_TARGETS);
}
