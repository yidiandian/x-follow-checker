import { STORAGE_KEYS, MAX_USERNAME_HISTORY } from './keys.js';
import { get, set, remove } from './core.js';
import { cleanupCachedResults } from './cache.js';
import { getMutualTargetsStore, setMutualTargetsStore } from './mutual.js';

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

export async function getLastSelectedUsername() {
  return await get(STORAGE_KEYS.LAST_SELECTED_USERNAME);
}

export async function setLastSelectedUsername(username) {
  if (username) {
    await set(STORAGE_KEYS.LAST_SELECTED_USERNAME, username);
  }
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
