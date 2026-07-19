// Drag / resize interactions for floating panel

import { DRAG_THRESHOLD, DRAG_BLOCKER_SELECTOR } from './constants.js';
import { clampPanelSize, clampPosition } from './geometry.js';

export function shouldBlockPanelDrag(event) {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  for (const node of path) {
    if (node?.matches?.(DRAG_BLOCKER_SELECTOR)) {
      return true;
    }
  }
  return Boolean(event.target?.closest?.(DRAG_BLOCKER_SELECTOR));
}

/**
 * @param {object} api
 * @param {() => object} api.getUiState
 * @param {(patch: object) => void} api.patchUiState
 * @param {() => { x:number,y:number }} api.resolvePosition
 * @param {() => { width:number,height:number }} api.getPanelSize
 * @param {() => void} api.applyState
 * @param {() => void} api.scheduleSave
 * @param {(dragging:boolean, resizing:boolean, source?:string) => void} api.syncInteraction
 * @param {(value:boolean) => void} api.setSuppressLauncherClick
 */
export function createFloatingInteractions(api) {
  let dragState = null;

  function beginDrag(event, source) {
    if (typeof event.button === 'number' && event.button !== 0) return;
    if (source === 'panel' && shouldBlockPanelDrag(event)) return;

    const current = api.resolvePosition();
    api.patchUiState({ x: current.x, y: current.y });

    dragState = {
      mode: 'move',
      source,
      startClientX: event.clientX,
      startClientY: event.clientY,
      offsetX: event.clientX - current.x,
      offsetY: event.clientY - current.y,
      moved: false
    };
    api.syncInteraction(true, false, source);
    event.preventDefault();
    event.stopPropagation();
  }

  function beginResize(event) {
    if (typeof event.button === 'number' && event.button !== 0) return;
    const size = api.getPanelSize();
    dragState = {
      mode: 'resize',
      source: 'resize',
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidth: size.width,
      startHeight: size.height
    };
    api.syncInteraction(false, true, 'resize');
    event.preventDefault();
    event.stopPropagation();
  }

  function onPointerMove(event) {
    if (!dragState) return;
    if (typeof event.buttons === 'number' && event.buttons === 0) {
      endDrag();
      return;
    }

    const uiState = api.getUiState();
    if (dragState.mode === 'resize') {
      const nextSize = clampPanelSize(
        dragState.startWidth + (event.clientX - dragState.startClientX),
        dragState.startHeight + (event.clientY - dragState.startClientY)
      );
      api.patchUiState({ width: nextSize.width, height: nextSize.height });
      api.applyState();
      return;
    }

    const nextX = event.clientX - dragState.offsetX;
    const nextY = event.clientY - dragState.offsetY;
    const movedX = Math.abs(event.clientX - dragState.startClientX);
    const movedY = Math.abs(event.clientY - dragState.startClientY);
    if (!dragState.moved && (movedX > DRAG_THRESHOLD || movedY > DRAG_THRESHOLD)) {
      dragState.moved = true;
    }
    const clamped = clampPosition(nextX, nextY, uiState.open, uiState.width, uiState.height);
    api.patchUiState({ x: clamped.x, y: clamped.y });
    api.applyState();
  }

  function endDrag() {
    if (!dragState) return;
    if (dragState.source === 'launcher' && dragState.moved) {
      api.setSuppressLauncherClick(true);
    }
    dragState = null;
    api.syncInteraction(false, false);
    api.scheduleSave();
  }

  function getDragState() {
    return dragState;
  }

  function clearDragState() {
    dragState = null;
  }

  return { beginDrag, beginResize, onPointerMove, endDrag, getDragState, clearDragState };
}
