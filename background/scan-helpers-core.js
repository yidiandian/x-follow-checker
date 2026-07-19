// Pure scan helpers without alarm side effects

export function normalizeAccountKey(screenName) {
  return String(screenName || '').trim().toLowerCase();
}

export function isSameAccount(checkpointUser, currentUser) {
  if (!checkpointUser || !currentUser) return false;

  if (checkpointUser.id && currentUser.id) {
    return String(checkpointUser.id) === String(currentUser.id);
  }

  return normalizeAccountKey(checkpointUser.screenName) === normalizeAccountKey(currentUser.screenName);
}

export function createInitialScanState(currentUser) {
  const now = Date.now();
  return {
    status: 'running',
    user: currentUser,
    cursor: null,
    following: [],
    loadedCount: 0,
    pageCount: 0,
    chunkCount: 0,
    seenCursors: [],
    startedAt: now,
    updatedAt: now,
    nextResumeAt: null
  };
}

export function mergeUniqueFollowing(existingUsers, newUsers) {
  const merged = [];
  const seen = new Set();
  const pushUser = (user) => {
    if (!user) return;
    const key = user.id ? `id:${user.id}` : `screen:${normalizeAccountKey(user.screenName)}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(user);
  };

  (Array.isArray(existingUsers) ? existingUsers : []).forEach(pushUser);
  (Array.isArray(newUsers) ? newUsers : []).forEach(pushUser);

  return merged;
}

export function buildProgressState(currentUser, scanState) {
  return {
    status: scanState?.status || 'running',
    screenName: currentUser.screenName,
    user: currentUser,
    progress: {
      loaded: scanState?.loadedCount || 0,
      page: scanState?.pageCount || 0
    },
    totalEstimate: currentUser.followingCount || 0,
    nextResumeAt: scanState?.nextResumeAt || null
  };
}

export function buildStatusFromCheckpoint(checkpoint) {
  if (!checkpoint?.user?.screenName) {
    return { status: 'idle' };
  }

  return {
    status: checkpoint.status || 'cooldown',
    screenName: checkpoint.user.screenName,
    user: checkpoint.user,
    progress: {
      loaded: checkpoint.loadedCount || 0,
      page: checkpoint.pageCount || 0
    },
    totalEstimate: checkpoint.user.followingCount || 0,
    nextResumeAt: checkpoint.nextResumeAt || null,
    lastError: checkpoint.lastError || null,
    canContinue: true
  };
}

export function sendProgress(progress) {
  chrome.runtime.sendMessage({
    type: 'PROGRESS_UPDATE',
    ...progress
  }).catch(() => {
    // Popup might be closed, ignore error
  });
}
