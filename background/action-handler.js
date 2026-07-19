import { ErrorTypes } from '../utils/api.js';
import { X_PAGE_URL_RE } from './constants.js';

export async function toggleFloatingPanelOnTab(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'TOGGLE_FLOATING_PANEL'
    });

    if (response?.success) {
      return true;
    }
  } catch (error) {
    console.warn('[Action] Floating panel message failed, reinjecting content script:', error);
  }

  // loader.js is classic (non-module) so executeScript can inject it,
  // then it dynamically imports the ES module panel.
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/loader.js']
  });

  const response = await chrome.tabs.sendMessage(tabId, {
    type: 'TOGGLE_FLOATING_PANEL'
  });

  return Boolean(response?.success);
}

export async function handleActionClick(tab) {
  if (!tab?.id) {
    return;
  }

  if (X_PAGE_URL_RE.test(tab.url || '')) {
    await toggleFloatingPanelOnTab(tab.id);
    return;
  }

  const createdTab = await chrome.tabs.create({
    url: 'https://x.com/home'
  });

  if (!createdTab?.id) {
    return;
  }

  const onUpdated = async (updatedTabId, changeInfo) => {
    if (updatedTabId !== createdTab.id || changeInfo.status !== 'complete') {
      return;
    }

    chrome.tabs.onUpdated.removeListener(onUpdated);

    try {
      await toggleFloatingPanelOnTab(createdTab.id);
    } catch (error) {
      console.error('[Action] Failed to toggle floating panel on new X tab:', error);
    }
  };

  chrome.tabs.onUpdated.addListener(onUpdated);
}

export async function openUrl(url) {
  if (!/^https?:\/\//i.test(String(url || ''))) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'Invalid URL'
      }
    };
  }

  await chrome.tabs.create({ url });
  return { success: true };
}
