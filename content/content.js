// Content script - runs on X.com pages.
// Provides page info helpers and a native floating panel.

(function() {
  const NON_PROFILE_PATHS = new Set([
    'home',
    'explore',
    'notifications',
    'messages',
    'settings',
    'i',
    'search',
    'compose',
    'login',
    'signup'
  ]);

  const ROOT_ID = 'xfc-floating-root';
  const STORAGE_KEY = 'floatingOverlayState';
  const LANGUAGE_STORAGE_KEY = 'language';
  const DEFAULT_PANEL_WIDTH = 420;
  const PANEL_MIN_WIDTH = 320;
  const PANEL_MAX_WIDTH = 960;
  const PANEL_HEADER_HEIGHT = 60;
  const PANEL_MIN_BODY_HEIGHT = 360;
  const PANEL_MAX_BODY_HEIGHT = 900;
  const VIEWPORT_MARGIN = 16;
  const LAUNCHER_SIZE = 56;
  const DRAG_THRESHOLD = 6;
  const RESIZE_HANDLE_SIZE = 20;
  const POPUP_HTML_URL = chrome.runtime.getURL('popup/popup.html');
  const POPUP_CSS_URL = chrome.runtime.getURL('popup/popup.css');
  const POPUP_APP_URL = chrome.runtime.getURL('popup/app.js');
  const ICON_COLLAPSE = `
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 8h8"></path>
    </svg>
  `;
  const ICON_CLOSE = `
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5 5l6 6"></path>
      <path d="M11 5l-6 6"></path>
    </svg>
  `;
  const DRAG_BLOCKER_SELECTOR = [
    'button',
    'a',
    'input',
    'textarea',
    'select',
    'option',
    'label',
    '[role="button"]',
    '.user-item',
    '.tracking-item',
    '.recent-item',
    '.filter-tab',
    '.stat-item',
    '[data-xfc-no-drag]'
  ].join(', ');
  const FLOATING_UI_TEXT = {
    en: {
      launcherLabel: 'Open Twitter Assistant panel',
      panelLabel: 'Twitter Assistant panel',
      title: 'Twitter Assistant',
      collapseLabel: 'Minimize assistant panel',
      closeLabel: 'Close assistant panel',
      resizeLabel: 'Resize panel',
      loadingText: 'Loading Twitter Assistant...'
    },
    zh: {
      launcherLabel: '打开推特辅助助手浮窗',
      panelLabel: '推特辅助助手浮窗',
      title: '推特辅助助手',
      collapseLabel: '最小化插件浮窗',
      closeLabel: '关闭插件浮窗',
      resizeLabel: '调整浮窗大小',
      loadingText: '正在加载推特辅助助手...'
    },
    'zh-TW': {
      launcherLabel: '打開推特輔助助手浮窗',
      panelLabel: '推特輔助助手浮窗',
      title: '推特輔助助手',
      collapseLabel: '最小化外掛浮窗',
      closeLabel: '關閉外掛浮窗',
      resizeLabel: '調整浮窗大小',
      loadingText: '正在載入推特輔助助手...'
    }
  };

  let uiState = {
    open: false,
    x: null,
    y: null,
    width: null,
    height: null
  };

  let root = null;
  let shadow = null;
  let launcher = null;
  let panel = null;
  let panelToolbar = null;
  let panelTitle = null;
  let collapseButton = null;
  let closeButton = null;
  let resizeHandle = null;
  let appHost = null;
  let loadingPlaceholder = null;
  let pendingSaveTimer = null;
  let suppressLauncherClick = false;
  let dragState = null;
  let appMountPromise = null;
  let globalEventsBound = false;
  let languageListenerBound = false;
  let currentLanguage = 'zh';

  function normalizeLanguage(value) {
    const language = String(value || '').trim();
    const lower = language.toLowerCase();
    if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant') {
      return 'zh-TW';
    }
    if (lower.startsWith('zh')) {
      return 'zh';
    }
    return 'en';
  }

  function getFloatingUiText(language = currentLanguage) {
    return FLOATING_UI_TEXT[normalizeLanguage(language)] || FLOATING_UI_TEXT.en;
  }

  async function getStoredLanguage() {
    try {
      const stored = await chrome.storage.local.get(LANGUAGE_STORAGE_KEY);
      return normalizeLanguage(stored?.[LANGUAGE_STORAGE_KEY] || navigator.language);
    } catch {
      return normalizeLanguage(navigator.language);
    }
  }

  function applyFloatingUiLanguage(language) {
    currentLanguage = normalizeLanguage(language);
    const copy = getFloatingUiText(currentLanguage);

    if (launcher) {
      launcher.setAttribute('aria-label', copy.launcherLabel);
      launcher.title = copy.launcherLabel;
    }

    if (panel) {
      panel.setAttribute('aria-label', copy.panelLabel);
    }

    if (panelTitle) {
      panelTitle.textContent = copy.title;
    }

    if (collapseButton) {
      collapseButton.setAttribute('aria-label', copy.collapseLabel);
      collapseButton.title = copy.collapseLabel;
    }

    if (closeButton) {
      closeButton.setAttribute('aria-label', copy.closeLabel);
      closeButton.title = copy.closeLabel;
    }

    if (resizeHandle) {
      resizeHandle.title = copy.resizeLabel;
    }

    if (loadingPlaceholder) {
      loadingPlaceholder.textContent = copy.loadingText;
    }
  }

  function bindLanguageUpdates() {
    if (languageListenerBound || !chrome?.storage?.onChanged) {
      return;
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[LANGUAGE_STORAGE_KEY]) {
        return;
      }

      applyFloatingUiLanguage(changes[LANGUAGE_STORAGE_KEY].newValue);
    });

    languageListenerBound = true;
  }

  function getCurrentUserScreenName() {
    const match = window.location.pathname.match(/^\/([^\/?#]+)$/);
    if (match && !NON_PROFILE_PATHS.has(match[1])) {
      return match[1];
    }

    const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    if (profileLink) {
      const href = profileLink.getAttribute('href');
      if (href) {
        return href.replace(/^\//, '');
      }
    }

    return null;
  }

  function getCsrfToken() {
    const cookies = document.cookie.split(';').reduce((acc, cookie) => {
      const [key, value] = cookie.trim().split('=');
      acc[key] = value;
      return acc;
    }, {});

    return cookies.ct0 || null;
  }

  function isLoggedIn() {
    return !!getCsrfToken();
  }

  function getDefaultPanelBodyHeight() {
    return Math.max(
      PANEL_MIN_BODY_HEIGHT,
      Math.min(PANEL_MAX_BODY_HEIGHT, window.innerHeight - 120)
    );
  }

  function getDefaultPanelHeight() {
    return PANEL_HEADER_HEIGHT + getDefaultPanelBodyHeight();
  }

  function clampPanelSize(width, height) {
    const availableWidth = Math.max(280, window.innerWidth - (VIEWPORT_MARGIN * 2));
    const availableHeight = Math.max(PANEL_HEADER_HEIGHT + 240, window.innerHeight - (VIEWPORT_MARGIN * 2));
    const minWidth = Math.min(PANEL_MIN_WIDTH, availableWidth);
    const maxWidth = Math.max(minWidth, Math.min(PANEL_MAX_WIDTH, availableWidth));
    const minHeight = Math.min(PANEL_HEADER_HEIGHT + PANEL_MIN_BODY_HEIGHT, availableHeight);
    const maxHeight = Math.max(minHeight, Math.min(PANEL_HEADER_HEIGHT + PANEL_MAX_BODY_HEIGHT, availableHeight));

    return {
      width: clamp(typeof width === 'number' ? width : DEFAULT_PANEL_WIDTH, minWidth, maxWidth),
      height: clamp(typeof height === 'number' ? height : getDefaultPanelHeight(), minHeight, maxHeight)
    };
  }

  function getPanelSize() {
    return clampPanelSize(uiState.width, uiState.height);
  }

  function getVisibleDimensions(open) {
    return open
      ? getPanelSize()
      : { width: LAUNCHER_SIZE, height: LAUNCHER_SIZE };
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function getDefaultPosition(open) {
    const { width, height } = getVisibleDimensions(open);
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);

    return {
      x: maxX,
      y: maxY
    };
  }

  function clampPosition(x, y, open) {
    const { width, height } = getVisibleDimensions(open);
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
    const fallback = getDefaultPosition(open);

    return {
      x: clamp(typeof x === 'number' ? x : fallback.x, VIEWPORT_MARGIN, maxX),
      y: clamp(typeof y === 'number' ? y : fallback.y, VIEWPORT_MARGIN, maxY)
    };
  }

  function resolvePanelPosition(open) {
    return clampPosition(uiState.x, uiState.y, open);
  }

  function syncInteractionState() {
    const isDragging = dragState?.mode === 'move';
    const isResizing = dragState?.mode === 'resize';

    if (panel) {
      panel.classList.toggle('is-dragging', isDragging);
      panel.classList.toggle('is-resizing', isResizing);
    }

    if (launcher) {
      launcher.classList.toggle('is-dragging', isDragging && dragState?.source === 'launcher');
    }
  }

  function createFloatingUi() {
    if (root?.isConnected && shadow && launcher && panel && appHost) {
      return;
    }

    const existingRoot = document.getElementById(ROOT_ID);
    if (existingRoot) {
      existingRoot.remove();
    }

    appMountPromise = null;
    root = document.createElement('div');
    root.id = ROOT_ID;
    document.documentElement.appendChild(root);

    shadow = root.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host {
          all: initial;
        }

        .xfc-stage {
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          pointer-events: none;
        }

        .xfc-hidden {
          display: none !important;
        }

        .xfc-launcher,
        .xfc-panel {
          position: fixed;
          pointer-events: auto;
          user-select: none;
        }

        .xfc-launcher {
          width: ${LAUNCHER_SIZE}px;
          height: ${LAUNCHER_SIZE}px;
          border: none;
          border-radius: 18px;
          background: linear-gradient(135deg, #1d9bf0 0%, #0f6cbd 100%);
          color: #fff;
          box-shadow: 0 18px 42px rgba(15, 20, 25, 0.28);
          cursor: grab;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          transition: transform 0.18s ease, box-shadow 0.18s ease;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          touch-action: none;
        }

        .xfc-launcher:hover {
          transform: translateY(-1px);
          box-shadow: 0 22px 46px rgba(15, 20, 25, 0.34);
        }

        .xfc-launcher:active {
          cursor: grabbing;
        }

        .xfc-launcher-mark {
          display: flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
        }

        .xfc-launcher-brand {
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 0.02em;
        }

        .xfc-panel {
          width: ${DEFAULT_PANEL_WIDTH}px;
          height: ${getDefaultPanelHeight()}px;
          display: flex;
          flex-direction: column;
          border-radius: 18px;
          overflow: hidden;
          background: #fff;
          border: 1px solid rgba(207, 217, 222, 0.9);
          box-shadow: 0 28px 70px rgba(15, 20, 25, 0.28);
          transition: box-shadow 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
        }

        .xfc-panel-toolbar {
          height: ${PANEL_HEADER_HEIGHT}px;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 8px 16px 8px 18px;
          background: linear-gradient(180deg, #fdfefe 0%, #f7fbff 100%);
          border-bottom: 1px solid #eff3f4;
          cursor: grab;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        }

        .xfc-panel-toolbar:active {
          cursor: grabbing;
        }

        .xfc-panel-title-wrap {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .xfc-panel-badge {
          width: 28px;
          height: 28px;
          border-radius: 10px;
          background: linear-gradient(135deg, #1d9bf0 0%, #0f6cbd 100%);
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.06em;
          flex-shrink: 0;
        }

        .xfc-panel-title {
          color: #0f1419;
          font-size: 14px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .xfc-panel-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }

        .xfc-icon-btn {
          width: 28px;
          height: 28px;
          border: none;
          border-radius: 10px;
          background: #eff3f4;
          color: #0f1419;
          cursor: pointer;
          font-size: 16px;
          line-height: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background-color 0.18s ease, transform 0.18s ease;
        }

        .xfc-icon-btn svg {
          width: 16px;
          height: 16px;
          fill: none;
          stroke: currentColor;
          stroke-width: 1.6;
          stroke-linecap: round;
          stroke-linejoin: round;
          pointer-events: none;
        }

        .xfc-icon-btn:hover {
          background: #e7ecef;
          transform: translateY(-1px);
        }

        .xfc-icon-btn.is-danger {
          color: #b42318;
        }

        .xfc-icon-btn.is-danger:hover {
          background: #fdecec;
          color: #b42318;
        }

        .xfc-panel-body {
          flex: 1 1 auto;
          min-height: 0;
          background: #fff;
          overflow: hidden;
        }

        .xfc-app-host {
          width: 100%;
          height: 100%;
        }

        .xfc-app-loading,
        .xfc-app-error {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 13px;
          color: #536471;
          background: #fff;
          text-align: center;
          line-height: 1.6;
        }

        .xfc-app-error {
          color: #dc2626;
        }

        .xfc-panel.is-dragging,
        .xfc-panel.is-resizing {
          border-color: rgba(29, 155, 240, 0.55);
          box-shadow: 0 32px 90px rgba(15, 20, 25, 0.34);
        }

        .xfc-panel.is-dragging .xfc-panel-toolbar {
          cursor: grabbing;
        }

        .xfc-launcher.is-dragging {
          cursor: grabbing;
          box-shadow: 0 24px 56px rgba(15, 20, 25, 0.38);
        }

        .xfc-resize-handle {
          position: absolute;
          right: 0;
          bottom: 0;
          width: ${RESIZE_HANDLE_SIZE}px;
          height: ${RESIZE_HANDLE_SIZE}px;
          cursor: nwse-resize;
          background: transparent;
          opacity: 0;
        }
      </style>
      <div class="xfc-stage">
        <button class="xfc-launcher" type="button" aria-label="打开推特辅助助手浮窗">
          <span class="xfc-launcher-mark">
            <span class="xfc-launcher-brand">TA</span>
          </span>
        </button>
        <section class="xfc-panel xfc-hidden" aria-label="推特辅助助手浮窗">
          <div class="xfc-panel-toolbar">
            <div class="xfc-panel-title-wrap">
              <div class="xfc-panel-badge">TA</div>
              <div class="xfc-panel-title">推特辅助助手</div>
            </div>
            <div class="xfc-panel-actions">
              <button class="xfc-icon-btn xfc-collapse-btn" type="button" aria-label="最小化插件浮窗" title="最小化插件浮窗">${ICON_COLLAPSE}</button>
              <button class="xfc-icon-btn xfc-close-btn is-danger" type="button" aria-label="关闭插件浮窗" title="关闭插件浮窗">${ICON_CLOSE}</button>
            </div>
          </div>
          <div class="xfc-panel-body">
            <div class="xfc-app-host">
              <div class="xfc-app-loading">正在加载推特辅助助手...</div>
            </div>
          </div>
          <div class="xfc-resize-handle" aria-hidden="true" title="调整浮窗大小"></div>
        </section>
      </div>
    `;

    launcher = shadow.querySelector('.xfc-launcher');
    panel = shadow.querySelector('.xfc-panel');
    panelToolbar = shadow.querySelector('.xfc-panel-toolbar');
    panelTitle = shadow.querySelector('.xfc-panel-title');
    collapseButton = shadow.querySelector('.xfc-collapse-btn');
    closeButton = shadow.querySelector('.xfc-close-btn');
    resizeHandle = shadow.querySelector('.xfc-resize-handle');
    appHost = shadow.querySelector('.xfc-app-host');
    loadingPlaceholder = shadow.querySelector('.xfc-app-loading');
    applyFloatingUiLanguage(currentLanguage);
  }

  function buildPopupCss(cssText) {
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

  async function ensurePopupAppMounted() {
    if (appMountPromise) {
      return appMountPromise;
    }

    appMountPromise = (async () => {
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
        closeSurface: collapsePanel,
        showAlert: (message) => window.alert(message)
      });
    })().catch((error) => {
      appMountPromise = null;
      console.error('[Content] Failed to mount floating popup app:', error);
      if (appHost) {
        appHost.innerHTML = `<div class="xfc-app-error">浮窗加载失败。<br>${error.message}</div>`;
      }
      throw error;
    });

    return appMountPromise;
  }

  function updatePanelGeometry() {
    if (!panel) {
      return;
    }

    const size = getPanelSize();
    panel.style.width = `${size.width}px`;
    panel.style.height = `${size.height}px`;
  }

  function ensureFloatingUiReady() {
    createFloatingUi();
    bindEvents();
  }

  function applyState() {
    if (!launcher || !panel) {
      return;
    }

    const clamped = resolvePanelPosition(uiState.open);
    uiState.x = clamped.x;
    uiState.y = clamped.y;

    updatePanelGeometry();

    launcher.style.left = `${uiState.x}px`;
    launcher.style.top = `${uiState.y}px`;
    panel.style.left = `${uiState.x}px`;
    panel.style.top = `${uiState.y}px`;

    if (uiState.open) {
      launcher.classList.add('xfc-hidden');
      panel.classList.remove('xfc-hidden');
    } else {
      panel.classList.add('xfc-hidden');
      launcher.classList.remove('xfc-hidden');
    }
  }

  async function restoreState() {
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      if (stored && stored[STORAGE_KEY]) {
        const { dock: _dock, ...savedState } = stored[STORAGE_KEY];
        uiState = {
          ...uiState,
          ...savedState
        };
      }
    } catch (error) {
      console.warn('[Content] Failed to restore floating panel state:', error);
    }
  }

  function scheduleStateSave() {
    if (pendingSaveTimer) {
      clearTimeout(pendingSaveTimer);
    }

    pendingSaveTimer = setTimeout(async () => {
      try {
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

  function openPanel() {
    ensureFloatingUiReady();
    uiState.open = true;
    applyState();
    scheduleStateSave();
    ensurePopupAppMounted().catch(() => {
      // Error state is already rendered in the floating panel.
    });
  }

  function collapsePanel() {
    if (!launcher || !panel) {
      uiState.open = false;
      scheduleStateSave();
      return;
    }

    uiState.open = false;
    applyState();
    scheduleStateSave();
  }

  function togglePanel() {
    if (!document.getElementById(ROOT_ID)) {
      openPanel();
      return;
    }

    if (uiState.open) {
      collapsePanel();
    } else {
      openPanel();
    }
  }

  function onLauncherClick(event) {
    if (suppressLauncherClick) {
      suppressLauncherClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    openPanel();
  }

  function closeFloatingUi() {
    uiState.open = false;
    dragState = null;
    suppressLauncherClick = false;
    appMountPromise = null;

    if (pendingSaveTimer) {
      clearTimeout(pendingSaveTimer);
      pendingSaveTimer = null;
    }

    if (root?.isConnected) {
      root.remove();
    }

    root = null;
    shadow = null;
    launcher = null;
    panel = null;
    panelToolbar = null;
    panelTitle = null;
    collapseButton = null;
    closeButton = null;
    resizeHandle = null;
    appHost = null;
    loadingPlaceholder = null;

    scheduleStateSave();
  }

  function onCloseClick(event) {
    event.preventDefault();
    event.stopPropagation();
    closeFloatingUi();
  }

  function onCollapseClick(event) {
    event.preventDefault();
    event.stopPropagation();
    collapsePanel();
  }

  function shouldBlockPanelDrag(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (const node of path) {
      if (node?.matches?.(DRAG_BLOCKER_SELECTOR)) {
        return true;
      }
    }

    return Boolean(event.target?.closest?.(DRAG_BLOCKER_SELECTOR));
  }

  function beginDrag(event, source) {
    if (typeof event.button === 'number' && event.button !== 0) {
      return;
    }

    if (source === 'panel' && shouldBlockPanelDrag(event)) {
      return;
    }

    const current = clampPosition(uiState.x, uiState.y, uiState.open);
    uiState.x = current.x;
    uiState.y = current.y;

    dragState = {
      mode: 'move',
      source,
      startClientX: event.clientX,
      startClientY: event.clientY,
      offsetX: event.clientX - current.x,
      offsetY: event.clientY - current.y,
      moved: false
    };

    syncInteractionState();

    event.preventDefault();
    event.stopPropagation();
  }

  function beginResize(event) {
    if (typeof event.button === 'number' && event.button !== 0) {
      return;
    }

    const size = getPanelSize();

    dragState = {
      mode: 'resize',
      source: 'resize',
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidth: size.width,
      startHeight: size.height
    };

    syncInteractionState();

    event.preventDefault();
    event.stopPropagation();
  }

  function onPointerMove(event) {
    if (!dragState) {
      return;
    }

    if (typeof event.buttons === 'number' && event.buttons === 0) {
      endDrag();
      return;
    }

    if (dragState.mode === 'resize') {
      const nextSize = clampPanelSize(
        dragState.startWidth + (event.clientX - dragState.startClientX),
        dragState.startHeight + (event.clientY - dragState.startClientY)
      );
      uiState.width = nextSize.width;
      uiState.height = nextSize.height;
      applyState();
      return;
    }

    const nextX = event.clientX - dragState.offsetX;
    const nextY = event.clientY - dragState.offsetY;
    const movedX = Math.abs(event.clientX - dragState.startClientX);
    const movedY = Math.abs(event.clientY - dragState.startClientY);

    if (!dragState.moved && (movedX > DRAG_THRESHOLD || movedY > DRAG_THRESHOLD)) {
      dragState.moved = true;
    }

    const clamped = clampPosition(nextX, nextY, uiState.open);
    uiState.x = clamped.x;
    uiState.y = clamped.y;
    applyState();
  }

  function endDrag() {
    if (!dragState) {
      return;
    }

    if (dragState.source === 'launcher' && dragState.moved) {
      suppressLauncherClick = true;
    }

    dragState = null;
    syncInteractionState();
    scheduleStateSave();
  }

  function handleResize() {
    applyState();
    scheduleStateSave();
  }

  function bindEvents() {
    if (!root || !launcher || !panel || !panelToolbar || !collapseButton || !closeButton || !resizeHandle) {
      return;
    }

    if (!root.__xfcElementEventsBound) {
      launcher.addEventListener('click', onLauncherClick);
      launcher.addEventListener('mousedown', (event) => beginDrag(event, 'launcher'), true);
      panelToolbar.addEventListener('mousedown', (event) => beginDrag(event, 'panel'), true);
      collapseButton.addEventListener('click', onCollapseClick);
      closeButton.addEventListener('click', onCloseClick);
      resizeHandle.addEventListener('mousedown', beginResize, true);
      root.__xfcElementEventsBound = true;
    }

    if (!globalEventsBound) {
      document.addEventListener('mousemove', onPointerMove, true);
      document.addEventListener('mouseup', endDrag, true);
      window.addEventListener('blur', endDrag);
      window.addEventListener('resize', handleResize);
      globalEventsBound = true;
    }
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'GET_PAGE_INFO') {
      sendResponse({
        screenName: getCurrentUserScreenName(),
        csrfToken: getCsrfToken(),
        isLoggedIn: isLoggedIn(),
        url: window.location.href
      });
      return true;
    }

    if (request.type === 'TOGGLE_FLOATING_PANEL') {
      togglePanel();
      sendResponse({
        success: true,
        open: uiState.open
      });
      return true;
    }

    return true;
  });

  async function init() {
    ensureFloatingUiReady();
    bindLanguageUpdates();
    applyFloatingUiLanguage(await getStoredLanguage());
    await restoreState();
    applyState();
    ensurePopupAppMounted().catch(() => {
      // Error state is already rendered in the floating panel.
    });

    if (isLoggedIn()) {
      chrome.runtime.sendMessage({
        type: 'USER_LOGGED_IN',
        screenName: getCurrentUserScreenName()
      }).catch(() => {
        // Background might not be listening, ignore.
      });
    }
  }

  init().catch((error) => {
    console.error('[Content] Failed to initialize floating panel:', error);
  });
})();
