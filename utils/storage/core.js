import { STORAGE_KEYS } from './keys.js';

let popupStorageAreaPromise = null;

function isExtensionPageContext() {
  const protocol = globalThis?.location?.protocol;
  return protocol === 'chrome-extension:' ||
    protocol === 'moz-extension:' ||
    protocol === 'edge-extension:';
}

export async function getPopupStorageArea() {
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

export function normalizeKey(value) {
  return String(value || '').trim().toLowerCase();
}
