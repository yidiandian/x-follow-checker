// Scan helpers barrel — pure helpers + checkpoint + re-export alarms

import * as storage from '../utils/storage.js';
import { session } from './session-state.js';
import {
  normalizeAccountKey,
  isSameAccount,
  createInitialScanState,
  mergeUniqueFollowing,
  buildProgressState,
  buildStatusFromCheckpoint,
  sendProgress
} from './scan-helpers-core.js';
import {
  getFollowingScanAlarmKeys,
  buildFollowingScanAlarmName,
  clearFollowingScanAlarm,
  clearFollowingScanAlarms,
  shouldAutoResumeFollowingScan,
  scheduleFollowingScanResume
} from './alarms.js';

export {
  normalizeAccountKey,
  isSameAccount,
  createInitialScanState,
  mergeUniqueFollowing,
  buildProgressState,
  buildStatusFromCheckpoint,
  sendProgress,
  getFollowingScanAlarmKeys,
  buildFollowingScanAlarmName,
  clearFollowingScanAlarm,
  clearFollowingScanAlarms,
  shouldAutoResumeFollowingScan,
  scheduleFollowingScanResume
};

export async function loadCheckpointForCurrentUser(currentUser) {
  const checkpoint = await storage.getCheckpoint();
  if (!checkpoint?.user?.screenName) {
    return null;
  }

  if (!isSameAccount(checkpoint.user, currentUser)) {
    return null;
  }

  return checkpoint;
}

export async function markCheckpointPaused(checkpoint, lastError = null) {
  if (!checkpoint?.user?.screenName) {
    return null;
  }

  const pausedCheckpoint = {
    ...checkpoint,
    status: 'paused',
    nextResumeAt: null,
    updatedAt: Date.now()
  };

  if (lastError) {
    pausedCheckpoint.lastError = lastError;
  }

  await storage.saveCheckpoint(pausedCheckpoint);
  session.currentCheck = buildStatusFromCheckpoint(pausedCheckpoint);
  return pausedCheckpoint;
}
