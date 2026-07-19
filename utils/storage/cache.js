import { STORAGE_KEYS } from './keys.js';
import { get, set, remove } from './core.js';

export async function getLastCheck() {
  return await get(STORAGE_KEYS.LAST_CHECK);
}

export async function setLastCheck(timestamp) {
  await set(STORAGE_KEYS.LAST_CHECK, timestamp);
}

export async function getCachedResults(username = null) {
  const allCached = await get(STORAGE_KEYS.CACHED_RESULTS) || {};

  if (username) {
    const key = username.toLowerCase();
    return allCached[key] || null;
  }

  return allCached;
}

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
  // Read history key directly to avoid circular import with history.js
  const history = (await get(STORAGE_KEYS.USERNAME_HISTORY)) || [];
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
