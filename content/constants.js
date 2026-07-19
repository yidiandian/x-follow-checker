// Floating panel constants and i18n copy

export const NON_PROFILE_PATHS = new Set([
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

export const ROOT_ID = 'xfc-floating-root';
export const STORAGE_KEY = 'floatingOverlayState';
export const LANGUAGE_STORAGE_KEY = 'language';
export const DEFAULT_PANEL_WIDTH = 420;
export const PANEL_MIN_WIDTH = 320;
export const PANEL_MAX_WIDTH = 960;
export const PANEL_HEADER_HEIGHT = 60;
export const PANEL_MIN_BODY_HEIGHT = 360;
export const PANEL_MAX_BODY_HEIGHT = 900;
export const VIEWPORT_MARGIN = 16;
export const LAUNCHER_SIZE = 56;
export const DRAG_THRESHOLD = 6;
export const RESIZE_HANDLE_SIZE = 20;

export const POPUP_HTML_URL = chrome.runtime.getURL('popup/popup.html');
export const POPUP_CSS_URL = chrome.runtime.getURL('popup/popup.css');
export const POPUP_APP_URL = chrome.runtime.getURL('popup/app.js');

export const ICON_COLLAPSE = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M4 8h8"></path>
  </svg>
`;

export const ICON_CLOSE = `
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M5 5l6 6"></path>
    <path d="M11 5l-6 6"></path>
  </svg>
`;

export const DRAG_BLOCKER_SELECTOR = [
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

export const FLOATING_UI_TEXT = {
  en: {
    launcherLabel: 'Open Make Friends (Twitter) panel',
    panelLabel: 'Make Friends (Twitter) panel',
    title: 'Make Friends (Twitter)',
    collapseLabel: 'Minimize assistant panel',
    closeLabel: 'Close assistant panel',
    resizeLabel: 'Resize panel',
    loadingText: 'Loading Make Friends (Twitter)...'
  },
  zh: {
    launcherLabel: '打开交个朋友(推特版)浮窗',
    panelLabel: '交个朋友(推特版)浮窗',
    title: '交个朋友(推特版)',
    collapseLabel: '最小化插件浮窗',
    closeLabel: '关闭插件浮窗',
    resizeLabel: '调整浮窗大小',
    loadingText: '正在加载交个朋友(推特版)...'
  },
  'zh-TW': {
    launcherLabel: '打開交個朋友(推特版)浮窗',
    panelLabel: '交個朋友(推特版)浮窗',
    title: '交個朋友(推特版)',
    collapseLabel: '最小化外掛浮窗',
    closeLabel: '關閉外掛浮窗',
    resizeLabel: '調整浮窗大小',
    loadingText: '正在載入交個朋友(推特版)...'
  }
};
