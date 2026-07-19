// Panel size / position geometry

import {
  DEFAULT_PANEL_WIDTH,
  PANEL_MIN_WIDTH,
  PANEL_MAX_WIDTH,
  PANEL_HEADER_HEIGHT,
  PANEL_MIN_BODY_HEIGHT,
  PANEL_MAX_BODY_HEIGHT,
  VIEWPORT_MARGIN,
  LAUNCHER_SIZE
} from './constants.js';

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function getDefaultPanelBodyHeight() {
  return Math.max(
    PANEL_MIN_BODY_HEIGHT,
    Math.min(PANEL_MAX_BODY_HEIGHT, window.innerHeight - 120)
  );
}

export function getDefaultPanelHeight() {
  return PANEL_HEADER_HEIGHT + getDefaultPanelBodyHeight();
}

export function clampPanelSize(width, height) {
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

export function getVisibleDimensions(open, width, height) {
  return open
    ? clampPanelSize(width, height)
    : { width: LAUNCHER_SIZE, height: LAUNCHER_SIZE };
}

export function getDefaultPosition(open, width, height) {
  const size = getVisibleDimensions(open, width, height);
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - size.width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - size.height - VIEWPORT_MARGIN);

  return {
    x: maxX,
    y: maxY
  };
}

export function clampPosition(x, y, open, width, height) {
  const size = getVisibleDimensions(open, width, height);
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - size.width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - size.height - VIEWPORT_MARGIN);
  const fallback = getDefaultPosition(open, width, height);

  return {
    x: clamp(typeof x === 'number' ? x : fallback.x, VIEWPORT_MARGIN, maxX),
    y: clamp(typeof y === 'number' ? y : fallback.y, VIEWPORT_MARGIN, maxY)
  };
}
