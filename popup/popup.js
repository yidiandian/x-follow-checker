import { mountPopupApp } from './app.js';

document.addEventListener('DOMContentLoaded', () => {
  mountPopupApp().catch((error) => {
    console.error('[Popup] Failed to mount popup app:', error);
  });
});
