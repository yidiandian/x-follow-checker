import { STORAGE_KEYS } from './keys.js';
import { getPopupStorageArea } from './core.js';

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
