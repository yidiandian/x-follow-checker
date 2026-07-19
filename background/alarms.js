// Following-scan chrome.alarms helpers

import {
  FOLLOWING_SCAN_ALARM_PREFIX,
  FOLLOWING_SCAN_RETRYABLE_ERROR_TYPES
} from './constants.js';
import { normalizeAccountKey } from './scan-helpers-core.js';

export function getFollowingScanAlarmKeys(user) {
  const keys = new Set();

  if (user?.id) {
    keys.add(`id:${user.id}`);
  }

  if (user?.screenName) {
    keys.add(`screen:${normalizeAccountKey(user.screenName)}`);
  }

  return Array.from(keys);
}

export function buildFollowingScanAlarmName(accountKey) {
  return `${FOLLOWING_SCAN_ALARM_PREFIX}${accountKey}`;
}

export async function clearFollowingScanAlarm(accountKey) {
  if (!chrome.alarms?.clear) return;
  await chrome.alarms.clear(buildFollowingScanAlarmName(accountKey));
}

export async function clearFollowingScanAlarms(users = []) {
  const userList = Array.isArray(users) ? users : [users];
  const keys = new Set();

  userList.forEach((user) => {
    if (!user) return;
    if (typeof user === 'string') {
      keys.add(`screen:${normalizeAccountKey(user)}`);
      return;
    }
    getFollowingScanAlarmKeys(user).forEach((key) => keys.add(key));
  });

  await Promise.all(Array.from(keys).map((key) => clearFollowingScanAlarm(key)));
}

export function shouldAutoResumeFollowingScan(errorPayload) {
  return FOLLOWING_SCAN_RETRYABLE_ERROR_TYPES.has(errorPayload?.type);
}

export async function scheduleFollowingScanResume(accountKey, when) {
  if (!chrome.alarms?.create) return;
  const name = buildFollowingScanAlarmName(accountKey);
  await chrome.alarms.clear(name);

  const delayMs = Math.max(1000, Number(when) - Date.now());
  // Prefer delayInMinutes: Chrome often clamps/ignores very-near `when` timestamps.
  // Floor at 0.5 min (~30s) for packaged reliability; unpacked may allow shorter.
  const delayInMinutes = Math.max(0.5, delayMs / 60000);

  try {
    chrome.alarms.create(name, { delayInMinutes });
  } catch (error) {
    console.warn('[Alarm] delayInMinutes failed, fallback to when:', error);
    chrome.alarms.create(name, { when: Date.now() + Math.max(delayMs, 30000) });
  }
}
