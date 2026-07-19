import { ErrorTypes } from '../utils/api.js';

export const FOLLOWING_SCAN_ALARM_PREFIX = 'resume-following-scan:';
// Chrome MV3 alarms are unreliable under ~30s; keep UI countdown aligned with this floor.
export const FOLLOWING_SCAN_RESUME_DELAY_MS = 30000;
export const FOLLOWING_SCAN_CHUNK_LIMITS = {
  maxUsers: 400,
  maxPages: 20,
  maxDurationMs: 25000
};
export const FOLLOWING_SCAN_RETRYABLE_ERROR_TYPES = new Set([
  ErrorTypes.NETWORK_ERROR,
  ErrorTypes.RATE_LIMITED
]);
export const X_PAGE_URL_RE = /^https:\/\/(www\.)?(x|twitter)\.com\//i;
