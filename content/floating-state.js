// Persist floating panel open/position/size

import { STORAGE_KEY } from './constants.js';

export function createDefaultUiState() {
  return {
    open: false,
    x: null,
    y: null,
    width: null,
    height: null
  };
}

export async function restoreUiState(uiState) {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    if (stored && stored[STORAGE_KEY]) {
      const { dock: _dock, ...savedState } = stored[STORAGE_KEY];
      return {
        ...uiState,
        ...savedState
      };
    }
  } catch (error) {
    console.warn('[Content] Failed to restore floating panel state:', error);
  }
  return uiState;
}

export function createStateSaver(getUiState) {
  let pendingSaveTimer = null;

  function scheduleStateSave() {
    if (pendingSaveTimer) {
      clearTimeout(pendingSaveTimer);
    }

    pendingSaveTimer = setTimeout(async () => {
      try {
        const uiState = getUiState();
        await chrome.storage.local.set({
          [STORAGE_KEY]: {
            open: uiState.open,
            x: uiState.x,
            y: uiState.y,
            width: uiState.width,
            height: uiState.height
          }
        });
      } catch (error) {
        console.warn('[Content] Failed to save floating panel state:', error);
      }
    }, 120);
  }

  function clearScheduledSave() {
    if (pendingSaveTimer) {
      clearTimeout(pendingSaveTimer);
      pendingSaveTimer = null;
    }
  }

  return { scheduleStateSave, clearScheduledSave };
}
