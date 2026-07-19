import {
  getAuthTokens,
  getCurrentUser,
  fetchAllFollowing,
  XApiError,
  ErrorTypes
} from '../utils/api.js';
import * as storage from '../utils/storage.js';
import { session } from './session-state.js';
import { FOLLOWING_SCAN_CHUNK_LIMITS, FOLLOWING_SCAN_RESUME_DELAY_MS } from './constants.js';
import {
  normalizeAccountKey,
  isSameAccount,
  createInitialScanState,
  mergeUniqueFollowing,
  clearFollowingScanAlarms,
  shouldAutoResumeFollowingScan,
  loadCheckpointForCurrentUser,
  markCheckpointPaused,
  buildProgressState,
  sendProgress
} from './scan-helpers.js';

async function executeFollowingScanStep(currentUser, tokens, scanState, signal, sessionId) {
  const loadedOffset = scanState.loadedCount || 0;
  const pageOffset = scanState.pageCount || 0;
  const chunk = await fetchAllFollowing(
    currentUser.id,
    tokens.csrfToken,
    (progress) => {
      if (sessionId !== session.activeScanSessionId) {
        return;
      }

      session.currentCheck = {
        ...(session.currentCheck || {}),
        status: 'running',
        screenName: currentUser.screenName,
        user: currentUser,
        progress: {
          loaded: loadedOffset + progress.loaded,
          page: pageOffset + progress.page
        },
        totalEstimate: currentUser.followingCount || 0
      };

      sendProgress({
        status: 'fetching_following',
        loaded: loadedOffset + progress.loaded,
        page: pageOffset + progress.page,
        totalEstimate: currentUser.followingCount || 0
      });
    },
    signal,
    scanState.cursor,
    {
      maxUsers: FOLLOWING_SCAN_CHUNK_LIMITS.maxUsers,
      maxPages: FOLLOWING_SCAN_CHUNK_LIMITS.maxPages,
      maxDurationMs: FOLLOWING_SCAN_CHUNK_LIMITS.maxDurationMs,
      seenCursors: scanState.seenCursors || []
    }
  );

  const mergedFollowing = mergeUniqueFollowing(scanState.following, chunk.users);
  if (chunk.hasMore && mergedFollowing.length <= (scanState.loadedCount || 0)) {
    throw new XApiError(
      ErrorTypes.API_ERROR,
      'Following scan did not make progress. Please retry later.'
    );
  }

  return {
    ...scanState,
    status: chunk.hasMore ? 'cooldown' : 'running',
    following: mergedFollowing,
    cursor: chunk.hasMore ? chunk.nextCursor : null,
    loadedCount: mergedFollowing.length,
    pageCount: pageOffset + chunk.pageCount,
    chunkCount: (scanState.chunkCount || 0) + 1,
    seenCursors: Array.isArray(chunk.seenCursors) ? chunk.seenCursors : (scanState.seenCursors || []),
    updatedAt: Date.now(),
    nextResumeAt: chunk.hasMore ? Date.now() + FOLLOWING_SCAN_RESUME_DELAY_MS : null,
    lastChunkHitLimit: Boolean(chunk.hitLimit),
    lastChunkHasMore: Boolean(chunk.hasMore)
  };
}

async function finalizeFollowingScan(currentUser, scanState) {
  const baseResults = {
    user: currentUser,
    following: scanState.following || [],
    isComplete: true,
    timestamp: Date.now()
  };
  const results = await storage.prepareResultsWithMutualTracking(baseResults);

  // Always persist first — popup will load full lists from storage.
  // Passing thousands of users through chrome.runtime messaging often fails/truncates.
  await storage.setCachedResults(results);
  await storage.setLastCheck(Date.now());
  await storage.clearCheckpoint();
  await clearFollowingScanAlarms(currentUser);

  const summary = {
    status: 'completed',
    screenName: currentUser.screenName,
    user: {
      screenName: currentUser.screenName,
      name: currentUser.name,
      id: currentUser.id,
      profileImage: currentUser.profileImage
    },
    stats: results?.stats || {
      total: Array.isArray(results?.following) ? results.following.length : 0,
      mutualCount: Array.isArray(results?.mutual) ? results.mutual.length : 0,
      notFollowingBackCount: Array.isArray(results?.notFollowingBack) ? results.notFollowingBack.length : 0
    },
    followingCount: Array.isArray(results?.following) ? results.following.length : 0,
    timestamp: results?.timestamp || Date.now()
  };

  session.currentCheck = {
    ...summary,
    // Keep in-memory full results for same-session getStatus; not required for popup.
    results
  };

  // Lightweight progress payload only (no full following array).
  sendProgress({
    status: 'completed',
    screenName: summary.screenName,
    user: summary.user,
    stats: summary.stats,
    followingCount: summary.followingCount,
    timestamp: summary.timestamp
  });

  return {
    success: true,
    data: summary
  };
}

async function pauseFollowingScan(currentUser, scanState) {
  const nextResumeAt = scanState.nextResumeAt || (Date.now() + FOLLOWING_SCAN_RESUME_DELAY_MS);
  const checkpoint = {
    ...scanState,
    user: currentUser,
    status: 'cooldown',
    nextResumeAt,
    updatedAt: Date.now()
  };

  await storage.saveCheckpoint(checkpoint);
  // Popup owns the continue loop while open. Clear alarms so only CONTINUE_CHECK advances.
  await clearFollowingScanAlarms([currentUser, { screenName: currentUser.screenName, id: currentUser.id }]);

  session.currentCheck = {
    status: 'cooldown',
    screenName: currentUser.screenName,
    user: currentUser,
    progress: {
      loaded: checkpoint.loadedCount || 0,
      page: checkpoint.pageCount || 0
    },
    totalEstimate: currentUser.followingCount || 0,
    nextResumeAt
  };

  sendProgress({
    status: 'cooldown',
    loaded: checkpoint.loadedCount || 0,
    page: checkpoint.pageCount || 0,
    totalEstimate: currentUser.followingCount || 0,
    nextResumeAt
  });

  return {
    success: true,
    data: {
      // Keep status as cooldown so popup treats this as auto-resumable pause.
      status: 'cooldown',
      loaded: checkpoint.loadedCount || 0,
      page: checkpoint.pageCount || 0,
      totalEstimate: currentUser.followingCount || 0,
      nextResumeAt,
      canContinue: true,
      progress: {
        loaded: checkpoint.loadedCount || 0,
        page: checkpoint.pageCount || 0
      }
    }
  };
}

export async function runFollowingScanSession({ currentUser, tokens, resume = false }) {
  const sessionId = ++session.activeScanSessionId;
  if (session.abortController) {
    session.abortController.abort();
  }

  session.manualStopRequested = false;
  session.abortController = new AbortController();
  let scanState = null;

  try {
    if (!resume) {
      const existingCheckpoint = await storage.getCheckpoint();
      await clearFollowingScanAlarms([currentUser, existingCheckpoint?.user]);
      await storage.clearCheckpoint();
      scanState = createInitialScanState(currentUser);
    } else {
      const checkpoint = await loadCheckpointForCurrentUser(currentUser);
      if (!checkpoint) {
        throw new XApiError(ErrorTypes.API_ERROR, 'No scan checkpoint found. Please start a new check.');
      }
      await clearFollowingScanAlarms([currentUser, checkpoint.user]);
      scanState = {
        ...checkpoint,
        user: currentUser
      };
    }

    session.currentCheck = buildProgressState(currentUser, scanState);
    sendProgress({ status: 'fetching_following', ...session.currentCheck.progress, totalEstimate: currentUser.followingCount || 0 });

    const nextScanState = await executeFollowingScanStep(
      currentUser,
      tokens,
      scanState,
      session.abortController.signal,
      sessionId
    );

    if (nextScanState.lastChunkHasMore) {
      return await pauseFollowingScan(currentUser, nextScanState);
    }

    return await finalizeFollowingScan(currentUser, nextScanState);
  } catch (error) {
    const errorPayload = {
      type: error.type || ErrorTypes.API_ERROR,
      message: error.message,
      details: error.details
    };

    if (sessionId !== session.activeScanSessionId) {
      return { success: false, error: errorPayload };
    }

    if (error.message === 'Check cancelled' && session.manualStopRequested) {
      session.currentCheck = {
        status: 'stopped',
        message: 'Check cancelled by user'
      };
      return { success: false, error: errorPayload };
    }

    const checkpoint = await storage.getCheckpoint();
    if (checkpoint?.user?.screenName && isSameAccount(checkpoint.user, currentUser)) {
      const autoResume = shouldAutoResumeFollowingScan(errorPayload);
      const nextResumeAt = autoResume ? Date.now() + FOLLOWING_SCAN_RESUME_DELAY_MS : null;
      const resumedCheckpoint = {
        ...checkpoint,
        user: currentUser,
        status: autoResume ? 'cooldown' : 'paused',
        nextResumeAt,
        lastError: errorPayload,
        updatedAt: Date.now()
      };

      await storage.saveCheckpoint(resumedCheckpoint);
      // Popup loop handles retry after cooldown; do not also arm chrome.alarms.
      await clearFollowingScanAlarms([currentUser, checkpoint.user]);

      session.currentCheck = {
        status: resumedCheckpoint.status,
        screenName: currentUser.screenName,
        user: currentUser,
        progress: {
          loaded: resumedCheckpoint.loadedCount || 0,
          page: resumedCheckpoint.pageCount || 0
        },
        totalEstimate: currentUser.followingCount || 0,
        nextResumeAt,
        lastError: errorPayload,
        canContinue: true
      };

      sendProgress({
        status: resumedCheckpoint.status,
        loaded: resumedCheckpoint.loadedCount || 0,
        page: resumedCheckpoint.pageCount || 0,
        totalEstimate: currentUser.followingCount || 0,
        nextResumeAt,
        error: errorPayload,
        canContinue: true
      });

      return {
        success: true,
        data: {
          status: resumedCheckpoint.status,
          loaded: resumedCheckpoint.loadedCount || 0,
          page: resumedCheckpoint.pageCount || 0,
          totalEstimate: currentUser.followingCount || 0,
          nextResumeAt,
          error: errorPayload,
          canContinue: true
        }
      };
    }

    session.currentCheck = {
      status: 'error',
      error: errorPayload
    };

    if (error.message !== 'Check cancelled') {
      sendProgress({
        status: 'error',
        error: session.currentCheck.error
      });
    }

    return {
      success: false,
      error: session.currentCheck.error
    };
  } finally {
    if (sessionId === session.activeScanSessionId) {
      session.abortController = null;
      if (session.manualStopRequested) {
        session.manualStopRequested = false;
      }
    }
  }
}

export async function resumeFollowingScanFromCheckpoint(alarmName = null) {
  // Skip if a scan is already running (e.g. popup auto-continue raced the alarm).
  if (session.abortController || session.currentCheck?.status === 'running') {
    if (alarmName && chrome.alarms?.clear) {
      await chrome.alarms.clear(alarmName);
    }
    return;
  }

  const checkpoint = await storage.getCheckpoint();
  if (!checkpoint?.user?.screenName) {
    if (alarmName && chrome.alarms?.clear) {
      await chrome.alarms.clear(alarmName);
    }
    return;
  }

  const tokens = await getAuthTokens();
  if (!tokens.csrfToken) {
    await markCheckpointPaused(checkpoint, {
      type: ErrorTypes.NOT_AUTHENTICATED,
      message: 'Please log in to X.com first'
    });
    return;
  }

  let currentUser = null;
  try {
    currentUser = await getCurrentUser(tokens.csrfToken);
  } catch (error) {
    await markCheckpointPaused(checkpoint, {
      type: error.type || ErrorTypes.API_ERROR,
      message: error.message,
      details: error.details
    });
    return;
  }

  if (!isSameAccount(checkpoint.user, currentUser)) {
    await markCheckpointPaused(checkpoint, {
      type: ErrorTypes.API_ERROR,
      message: 'The checkpoint belongs to another account. Please switch back to the original account to continue.'
    });
    if (alarmName && chrome.alarms?.clear) {
      await chrome.alarms.clear(alarmName);
    }
    return;
  }

  await runFollowingScanSession({
    currentUser,
    tokens,
    resume: true
  });
}
