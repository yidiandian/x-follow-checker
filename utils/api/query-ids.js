import { DEFAULT_QUERY_IDS, QUERY_IDS_STORAGE_KEY } from './constants.js';

export async function getQueryIds() {
  try {
    const result = await chrome.storage.local.get(QUERY_IDS_STORAGE_KEY);
    const stored = result[QUERY_IDS_STORAGE_KEY];
    if (stored && Object.keys(stored).length > 0) {
      return { ...DEFAULT_QUERY_IDS, ...stored };
    }
  } catch (e) {
    console.warn('[API] Failed to get stored query IDs:', e);
  }
  return DEFAULT_QUERY_IDS;
}

export async function saveQueryIds(queryIds) {
  if (queryIds && Object.keys(queryIds).length > 0) {
    try {
      await chrome.storage.local.set({ [QUERY_IDS_STORAGE_KEY]: queryIds });
    } catch (e) {
      console.warn('[API] Failed to save query IDs:', e);
    }
  }
}
