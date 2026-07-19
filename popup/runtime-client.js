let activeProgressListener = null;

function hasRuntime() {
  return typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage;
}

export async function sendRuntimeMessage(message) {
  if (!hasRuntime()) {
    throw new Error('Chrome runtime is not available');
  }

  return await chrome.runtime.sendMessage(message);
}

export async function openExternalUrl(url) {
  if (!url) return false;

  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
    return true;
  }

  try {
    const response = await sendRuntimeMessage({ type: 'OPEN_URL', url });
    return Boolean(response?.success);
  } catch {
    globalThis.open?.(url, '_blank', 'noopener,noreferrer');
    return true;
  }
}

export async function detectUsername() {
  return await sendRuntimeMessage({ type: 'DETECT_USERNAME' });
}

export async function startCheck(screenName) {
  return await sendRuntimeMessage({ type: 'START_CHECK', screenName });
}

export async function continueCheck(username) {
  return await sendRuntimeMessage({ type: 'CONTINUE_CHECK', username });
}

export async function stopCheck() {
  return await sendRuntimeMessage({ type: 'STOP_CHECK' });
}

export async function getStatus() {
  return await sendRuntimeMessage({ type: 'GET_STATUS' });
}

export async function toggleFloatingPanelOnActiveTab() {
  if (!chrome?.tabs?.query) return false;

  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  if (!activeTab?.id) return false;

  const response = await chrome.tabs.sendMessage(activeTab.id, {
    type: 'TOGGLE_FLOATING_PANEL'
  });

  return Boolean(response?.success);
}

export function subscribeProgress(listener) {
  if (!chrome?.runtime?.onMessage || typeof listener !== 'function') {
    return () => {};
  }

  if (activeProgressListener) {
    return () => {
      chrome.runtime.onMessage.removeListener(activeProgressListener);
      activeProgressListener = null;
    };
  }

  activeProgressListener = (message) => {
    if (message?.type === 'PROGRESS_UPDATE') {
      listener(message);
    }
  };

  chrome.runtime.onMessage.addListener(activeProgressListener);

  return () => {
    if (!activeProgressListener) return;
    chrome.runtime.onMessage.removeListener(activeProgressListener);
    activeProgressListener = null;
  };
}
