// Shadow DOM shell for floating launcher + panel

import {
  ROOT_ID,
  DEFAULT_PANEL_WIDTH,
  PANEL_HEADER_HEIGHT,
  LAUNCHER_SIZE,
  RESIZE_HANDLE_SIZE,
  ICON_COLLAPSE,
  ICON_CLOSE
} from './constants.js';
import { getDefaultPanelHeight } from './geometry.js';

/**
 * Create or reuse floating UI under documentElement.
 * @returns {{ root, shadow, launcher, panel, panelToolbar, panelTitle, collapseButton, closeButton, resizeHandle, appHost, loadingPlaceholder }}
 */
export function createFloatingUiShell({ existingRoot, onBeforeCreate } = {}) {
  if (existingRoot?.isConnected) {
    const shadow = existingRoot.shadowRoot;
    if (shadow) {
      return {
        root: existingRoot,
        shadow,
        launcher: shadow.querySelector('.xfc-launcher'),
        panel: shadow.querySelector('.xfc-panel'),
        panelToolbar: shadow.querySelector('.xfc-panel-toolbar'),
        panelTitle: shadow.querySelector('.xfc-panel-title'),
        collapseButton: shadow.querySelector('.xfc-collapse-btn'),
        closeButton: shadow.querySelector('.xfc-close-btn'),
        resizeHandle: shadow.querySelector('.xfc-resize-handle'),
        appHost: shadow.querySelector('.xfc-app-host'),
        loadingPlaceholder: shadow.querySelector('.xfc-app-loading')
      };
    }
  }

  const stale = document.getElementById(ROOT_ID);
  if (stale) stale.remove();

  onBeforeCreate?.();

  const root = document.createElement('div');
  root.id = ROOT_ID;
  document.documentElement.appendChild(root);

  const shadow = root.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .xfc-stage { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; }
      .xfc-hidden { display: none !important; }
      .xfc-launcher, .xfc-panel { position: fixed; pointer-events: auto; user-select: none; }
      .xfc-launcher {
        width: ${LAUNCHER_SIZE}px; height: ${LAUNCHER_SIZE}px; border: none; border-radius: 18px;
        background: linear-gradient(135deg, #1d9bf0 0%, #0f6cbd 100%); color: #fff;
        box-shadow: 0 18px 42px rgba(15, 20, 25, 0.28); cursor: grab;
        display: flex; align-items: center; justify-content: center; padding: 0;
        transition: transform 0.18s ease, box-shadow 0.18s ease;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; touch-action: none;
      }
      .xfc-launcher:hover { transform: translateY(-1px); box-shadow: 0 22px 46px rgba(15, 20, 25, 0.34); }
      .xfc-launcher:active { cursor: grabbing; }
      .xfc-launcher-mark { display: flex; align-items: center; justify-content: center; line-height: 1; }
      .xfc-launcher-brand { font-size: 15px; font-weight: 800; letter-spacing: 0.02em; }
      .xfc-panel {
        width: ${DEFAULT_PANEL_WIDTH}px; height: ${getDefaultPanelHeight()}px;
        display: flex; flex-direction: column; border-radius: 18px; overflow: hidden;
        background: #fff; border: 1px solid rgba(207, 217, 222, 0.9);
        box-shadow: 0 28px 70px rgba(15, 20, 25, 0.28);
        transition: box-shadow 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
      }
      .xfc-panel-toolbar {
        height: ${PANEL_HEADER_HEIGHT}px; box-sizing: border-box;
        display: flex; align-items: center; justify-content: space-between; gap: 12px;
        padding: 8px 16px 8px 18px; background: linear-gradient(180deg, #fdfefe 0%, #f7fbff 100%);
        border-bottom: 1px solid #eff3f4; cursor: grab;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      }
      .xfc-panel-toolbar:active { cursor: grabbing; }
      .xfc-panel-title-wrap { min-width: 0; display: flex; align-items: center; gap: 10px; }
      .xfc-panel-badge {
        width: 28px; height: 28px; border-radius: 10px;
        background: linear-gradient(135deg, #1d9bf0 0%, #0f6cbd 100%); color: #fff;
        display: flex; align-items: center; justify-content: center;
        font-size: 11px; font-weight: 800; letter-spacing: 0.06em; flex-shrink: 0;
      }
      .xfc-panel-title {
        color: #0f1419; font-size: 14px; font-weight: 700;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .xfc-panel-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
      .xfc-icon-btn {
        width: 28px; height: 28px; border: none; border-radius: 10px; background: #eff3f4;
        color: #0f1419; cursor: pointer; font-size: 16px; line-height: 1;
        display: flex; align-items: center; justify-content: center;
        transition: background-color 0.18s ease, transform 0.18s ease;
      }
      .xfc-icon-btn svg {
        width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6;
        stroke-linecap: round; stroke-linejoin: round; pointer-events: none;
      }
      .xfc-icon-btn:hover { background: #e7ecef; transform: translateY(-1px); }
      .xfc-icon-btn.is-danger { color: #b42318; }
      .xfc-icon-btn.is-danger:hover { background: #fdecec; color: #b42318; }
      .xfc-panel-body { flex: 1 1 auto; min-height: 0; background: #fff; overflow: hidden; }
      .xfc-app-host { width: 100%; height: 100%; }
      .xfc-app-loading, .xfc-app-error {
        width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
        padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        font-size: 13px; color: #536471; background: #fff; text-align: center; line-height: 1.6;
      }
      .xfc-app-error { color: #dc2626; }
      .xfc-panel.is-dragging, .xfc-panel.is-resizing {
        border-color: rgba(29, 155, 240, 0.55); box-shadow: 0 32px 90px rgba(15, 20, 25, 0.34);
      }
      .xfc-panel.is-dragging .xfc-panel-toolbar { cursor: grabbing; }
      .xfc-launcher.is-dragging { cursor: grabbing; box-shadow: 0 24px 56px rgba(15, 20, 25, 0.38); }
      .xfc-resize-handle {
        position: absolute; right: 0; bottom: 0;
        width: ${RESIZE_HANDLE_SIZE}px; height: ${RESIZE_HANDLE_SIZE}px;
        cursor: nwse-resize; background: transparent; opacity: 0;
      }
    </style>
    <div class="xfc-stage">
      <button class="xfc-launcher" type="button" aria-label="打开交个朋友(推特版)浮窗">
        <span class="xfc-launcher-mark"><span class="xfc-launcher-brand">TA</span></span>
      </button>
      <section class="xfc-panel xfc-hidden" aria-label="交个朋友(推特版)浮窗">
        <div class="xfc-panel-toolbar">
          <div class="xfc-panel-title-wrap">
            <div class="xfc-panel-badge">TA</div>
            <div class="xfc-panel-title">交个朋友(推特版)</div>
          </div>
          <div class="xfc-panel-actions">
            <button class="xfc-icon-btn xfc-collapse-btn" type="button" aria-label="最小化插件浮窗" title="最小化插件浮窗">${ICON_COLLAPSE}</button>
            <button class="xfc-icon-btn xfc-close-btn is-danger" type="button" aria-label="关闭插件浮窗" title="关闭插件浮窗">${ICON_CLOSE}</button>
          </div>
        </div>
        <div class="xfc-panel-body">
          <div class="xfc-app-host">
            <div class="xfc-app-loading">正在加载交个朋友(推特版)...</div>
          </div>
        </div>
        <div class="xfc-resize-handle" aria-hidden="true" title="调整浮窗大小"></div>
      </section>
    </div>
  `;

  return {
    root,
    shadow,
    launcher: shadow.querySelector('.xfc-launcher'),
    panel: shadow.querySelector('.xfc-panel'),
    panelToolbar: shadow.querySelector('.xfc-panel-toolbar'),
    panelTitle: shadow.querySelector('.xfc-panel-title'),
    collapseButton: shadow.querySelector('.xfc-collapse-btn'),
    closeButton: shadow.querySelector('.xfc-close-btn'),
    resizeHandle: shadow.querySelector('.xfc-resize-handle'),
    appHost: shadow.querySelector('.xfc-app-host'),
    loadingPlaceholder: shadow.querySelector('.xfc-app-loading')
  };
}
