// Chrome storage utilities — public barrel. Implementation lives in utils/storage/*.

export { STORAGE_KEYS } from './storage/keys.js';
export { get, set, remove } from './storage/core.js';
export { getLanguage, setLanguage } from './storage/language.js';
export {
  getLastCheck,
  setLastCheck,
  getCachedResults,
  getMostRecentCachedResults,
  setCachedResults,
  clearCachedResults,
  cleanupCachedResults,
  saveCheckpoint,
  getCheckpoint,
  clearCheckpoint
} from './storage/cache.js';
export {
  getRecentUsernames,
  addRecentUsername,
  clearUsernameHistory,
  deleteUsername,
  getLastSelectedUsername,
  setLastSelectedUsername
} from './storage/history.js';
export {
  buildTargetKey,
  getMutualTargetState,
  getMutualTargets,
  addMutualTarget,
  removeMutualTarget,
  toggleMutualTarget,
  prepareResultsWithMutualTracking,
  clearAllUserData
} from './storage/mutual.js';
export {
  getPopupUiState,
  setPopupUiState,
  clearPopupUiState
} from './storage/popup-ui.js';
