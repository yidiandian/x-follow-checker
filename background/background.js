// Background service worker entry — registers listeners only.
// Scan / message / action logic lives in sibling modules.

import { ErrorTypes } from '../utils/api.js';
import { FOLLOWING_SCAN_ALARM_PREFIX } from './constants.js';
import { handleActionClick } from './action-handler.js';
import { handleMessage } from './message-router.js';
import { resumeFollowingScanFromCheckpoint } from './scan-engine.js';

if (chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm?.name?.startsWith(FOLLOWING_SCAN_ALARM_PREFIX)) {
      return;
    }

    resumeFollowingScanFromCheckpoint(alarm.name).catch((error) => {
      console.error('[Alarm] Failed to resume following scan:', error);
    });
  });
}

chrome.action.onClicked.addListener((tab) => {
  handleActionClick(tab).catch((error) => {
    console.error('[Action] Failed to open floating panel:', error);
  });
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handleMessage(request, sender)
    .then(sendResponse)
    .catch((error) => {
      console.error('Message handler error:', error);
      sendResponse({
        success: false,
        error: {
          type: error.type || ErrorTypes.API_ERROR,
          message: error.message
        }
      });
    });
  return true;
});
