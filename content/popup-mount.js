// Mount popup/app.js inside the floating panel host

import { POPUP_HTML_URL, POPUP_CSS_URL, POPUP_APP_URL } from './constants.js';

export function buildPopupCss(cssText) {
  const adapted = cssText.replace(/(^\s*)body\b/gm, '$1.xfc-popup-root');
  return `${adapted}

    .xfc-popup-root {
      width: 100%;
      height: 100%;
      min-height: 0;
      max-height: none !important;
      display: block;
      background: #fff;
      overflow: hidden;
    }

    .xfc-popup-root .container {
      width: 100% !important;
      min-height: 100% !important;
      max-height: none !important;
      height: 100%;
    }

    .xfc-popup-root .content {
      display: flex;
      flex-direction: column;
      min-height: 0;
      height: 100%;
      overflow: hidden;
    }

    .xfc-popup-root.limit-warning-visible,
    .xfc-popup-root .container.limit-warning-visible {
      max-height: none !important;
    }
  `;
}

export function createPopupMounter({ getAppHost, onCollapse }) {
  let appMountPromise = null;

  async function ensurePopupAppMounted() {
    if (appMountPromise) {
      return appMountPromise;
    }

    appMountPromise = (async () => {
      const appHost = getAppHost();
      if (!appHost) {
        throw new Error('Floating app host is not ready');
      }

      const [htmlText, cssText, popupModule] = await Promise.all([
        fetch(POPUP_HTML_URL).then((response) => {
          if (!response.ok) {
            throw new Error(`Failed to load popup HTML: ${response.status}`);
          }
          return response.text();
        }),
        fetch(POPUP_CSS_URL).then((response) => {
          if (!response.ok) {
            throw new Error(`Failed to load popup CSS: ${response.status}`);
          }
          return response.text();
        }),
        import(POPUP_APP_URL)
      ]);

      const parsed = new DOMParser().parseFromString(htmlText, 'text/html');
      const container = parsed.querySelector('.container');

      if (!container) {
        throw new Error('Floating popup container template was not found');
      }

      const style = document.createElement('style');
      style.textContent = buildPopupCss(cssText);

      const popupRoot = document.createElement('div');
      popupRoot.className = 'xfc-popup-root';
      popupRoot.appendChild(document.importNode(container, true));

      appHost.replaceChildren(style, popupRoot);

      await popupModule.mountPopupApp({
        root: popupRoot,
        document,
        window,
        isFloatingMode: true,
        classTarget: popupRoot,
        outsideClickTarget: document,
        closeSurface: onCollapse,
        showAlert: (message) => window.alert(message)
      });
    })().catch((error) => {
      appMountPromise = null;
      console.error('[Content] Failed to mount floating popup app:', error);
      const appHost = getAppHost();
      if (appHost) {
        appHost.innerHTML = `<div class="xfc-app-error">浮窗加载失败。<br>${error.message}</div>`;
      }
      throw error;
    });

    return appMountPromise;
  }

  function resetMountPromise() {
    appMountPromise = null;
  }

  return { ensurePopupAppMounted, resetMountPromise };
}
