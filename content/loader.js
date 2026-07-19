// Classic content injector for chrome.scripting.executeScript.
// Dynamically imports the ES module panel (web_accessible).

(async () => {
  if (globalThis.__xfcFloatingBootstrapped) {
    return;
  }
  globalThis.__xfcFloatingBootstrapped = true;

  try {
    const moduleUrl = chrome.runtime.getURL('content/floating-panel.js');
    const mod = await import(moduleUrl);
    mod.bootstrapFloatingPanel();
  } catch (error) {
    console.error('[Content] Failed to load floating panel module:', error);
    globalThis.__xfcFloatingBootstrapped = false;
  }
})();
