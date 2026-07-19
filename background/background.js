// Background service worker for Twitter Assistant

import {
  getAuthTokens,
  getCurrentUser,
  fetchAllFollowing,
  XApiError,
  ErrorTypes
} from '../utils/api.js';
import * as storage from '../utils/storage.js';

// Track current check operation
let currentCheck = null;
let abortController = null;
let activeScanSessionId = 0;
let manualStopRequested = false;
const FOLLOWING_SCAN_ALARM_PREFIX = 'resume-following-scan:';
const FOLLOWING_SCAN_RESUME_DELAY_MS = 15000;
const FOLLOWING_SCAN_CHUNK_LIMITS = {
  maxUsers: 400,
  maxPages: 20,
  maxDurationMs: 25000
};
const FOLLOWING_SCAN_RETRYABLE_ERROR_TYPES = new Set([
  ErrorTypes.NETWORK_ERROR,
  ErrorTypes.RATE_LIMITED
]);
const X_PAGE_URL_RE = /^https:\/\/(www\.)?(x|twitter)\.com\//i;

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

// Message handler
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handleMessage(request, sender)
    .then(sendResponse)
    .catch(error => {
      console.error('Message handler error:', error);
      sendResponse({
        success: false,
        error: {
          type: error.type || ErrorTypes.API_ERROR,
          message: error.message
        }
      });
    });
  return true; // Keep channel open for async response
});

async function handleActionClick(tab) {
  if (!tab?.id) {
    return;
  }

  if (X_PAGE_URL_RE.test(tab.url || '')) {
    await toggleFloatingPanelOnTab(tab.id);
    return;
  }

  const createdTab = await chrome.tabs.create({
    url: 'https://x.com/home'
  });

  if (!createdTab?.id) {
    return;
  }

  const onUpdated = async (updatedTabId, changeInfo) => {
    if (updatedTabId !== createdTab.id || changeInfo.status !== 'complete') {
      return;
    }

    chrome.tabs.onUpdated.removeListener(onUpdated);

    try {
      await toggleFloatingPanelOnTab(createdTab.id);
    } catch (error) {
      console.error('[Action] Failed to toggle floating panel on new X tab:', error);
    }
  };

  chrome.tabs.onUpdated.addListener(onUpdated);
}

async function toggleFloatingPanelOnTab(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: 'TOGGLE_FLOATING_PANEL'
    });

    if (response?.success) {
      return true;
    }
  } catch (error) {
    console.warn('[Action] Floating panel message failed, reinjecting content script:', error);
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/content.js']
  });

  const response = await chrome.tabs.sendMessage(tabId, {
    type: 'TOGGLE_FLOATING_PANEL'
  });

  return Boolean(response?.success);
}

async function handleMessage(request, sender) {
  switch (request.type) {
    case 'START_CHECK':
      return await startCheck(request.screenName);

    case 'CONTINUE_CHECK':
      return await continueCheck();

    case 'STOP_CHECK':
      return stopCheck();

    case 'GET_STATUS':
      return getStatus();

    case 'GET_CACHED_RESULTS':
      return await getCachedResults();

    case 'DETECT_USERNAME':
      return await detectUsername();

    case 'USER_LOGGED_IN':
      // Content script notifies when user is logged in - acknowledge silently
      return { success: true };

    case 'OPEN_URL':
      return await openUrl(request.url);

    default:
      throw new Error(`Unknown message type: ${request.type}`);
  }
}

async function openUrl(url) {
  if (!/^https?:\/\//i.test(String(url || ''))) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'Invalid URL'
      }
    };
  }

  await chrome.tabs.create({ url });
  return { success: true };
}

function normalizeAccountKey(screenName) {
  return String(screenName || '').trim().toLowerCase();
}

function isSameAccount(checkpointUser, currentUser) {
  if (!checkpointUser || !currentUser) return false;

  if (checkpointUser.id && currentUser.id) {
    return String(checkpointUser.id) === String(currentUser.id);
  }

  return normalizeAccountKey(checkpointUser.screenName) === normalizeAccountKey(currentUser.screenName);
}

function getFollowingScanAlarmKeys(user) {
  const keys = new Set();

  if (user?.id) {
    keys.add(`id:${user.id}`);
  }

  if (user?.screenName) {
    keys.add(`screen:${normalizeAccountKey(user.screenName)}`);
  }

  return Array.from(keys);
}

function buildFollowingScanAlarmName(accountKey) {
  return `${FOLLOWING_SCAN_ALARM_PREFIX}${accountKey}`;
}

function createInitialScanState(currentUser) {
  const now = Date.now();
  return {
    status: 'running',
    user: currentUser,
    cursor: null,
    following: [],
    loadedCount: 0,
    pageCount: 0,
    chunkCount: 0,
    seenCursors: [],
    startedAt: now,
    updatedAt: now,
    nextResumeAt: null
  };
}

function mergeUniqueFollowing(existingUsers, newUsers) {
  const merged = [];
  const seen = new Set();
  const pushUser = (user) => {
    if (!user) return;
    const key = user.id ? `id:${user.id}` : `screen:${normalizeAccountKey(user.screenName)}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(user);
  };

  (Array.isArray(existingUsers) ? existingUsers : []).forEach(pushUser);
  (Array.isArray(newUsers) ? newUsers : []).forEach(pushUser);

  return merged;
}

async function clearFollowingScanAlarm(accountKey) {
  if (!chrome.alarms?.clear) return;
  await chrome.alarms.clear(buildFollowingScanAlarmName(accountKey));
}

async function clearFollowingScanAlarms(users = []) {
  const userList = Array.isArray(users) ? users : [users];
  const keys = new Set();

  userList.forEach((user) => {
    if (!user) return;
    if (typeof user === 'string') {
      keys.add(user);
      return;
    }

    getFollowingScanAlarmKeys(user).forEach((key) => keys.add(key));
  });

  await Promise.all(Array.from(keys).map((key) => clearFollowingScanAlarm(key)));
}

function shouldAutoResumeFollowingScan(errorPayload) {
  return FOLLOWING_SCAN_RETRYABLE_ERROR_TYPES.has(errorPayload?.type);
}

async function scheduleFollowingScanResume(accountKey, when) {
  if (!chrome.alarms?.create) return;
  await chrome.alarms.clear(buildFollowingScanAlarmName(accountKey));
  chrome.alarms.create(buildFollowingScanAlarmName(accountKey), {
    when
  });
}

async function loadCheckpointForCurrentUser(currentUser) {
  const checkpoint = await storage.getCheckpoint();
  if (!checkpoint?.user?.screenName) {
    return null;
  }

  if (!isSameAccount(checkpoint.user, currentUser)) {
    return null;
  }

  return checkpoint;
}

async function markCheckpointPaused(checkpoint, lastError = null) {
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
  currentCheck = buildStatusFromCheckpoint(pausedCheckpoint);
  return pausedCheckpoint;
}

function buildProgressState(currentUser, scanState) {
  return {
    status: scanState?.status || 'running',
    screenName: currentUser.screenName,
    user: currentUser,
    progress: {
      loaded: scanState?.loadedCount || 0,
      page: scanState?.pageCount || 0
    },
    totalEstimate: currentUser.followingCount || 0,
    nextResumeAt: scanState?.nextResumeAt || null
  };
}

async function executeFollowingScanStep(currentUser, tokens, scanState, signal, sessionId) {
  const loadedOffset = scanState.loadedCount || 0;
  const pageOffset = scanState.pageCount || 0;
  const chunk = await fetchAllFollowing(
    currentUser.id,
    tokens.csrfToken,
    (progress) => {
      if (sessionId !== activeScanSessionId) {
        return;
      }

      currentCheck = {
        ...(currentCheck || {}),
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

  await storage.setCachedResults(results);
  await storage.setLastCheck(Date.now());
  await storage.clearCheckpoint();
  await clearFollowingScanAlarms(currentUser);

  currentCheck = {
    status: 'completed',
    screenName: currentUser.screenName,
    user: currentUser,
    results
  };

  sendProgress({ status: 'completed', results });

  return {
    success: true,
    data: {
      status: 'completed',
      results
    }
  };
}

async function pauseFollowingScan(currentUser, scanState) {
  const accountKey = currentUser?.id ? `id:${currentUser.id}` : `screen:${normalizeAccountKey(currentUser.screenName)}`;
  const nextResumeAt = scanState.nextResumeAt || (Date.now() + FOLLOWING_SCAN_RESUME_DELAY_MS);
  const checkpoint = {
    ...scanState,
    user: currentUser,
    status: 'cooldown',
    nextResumeAt,
    updatedAt: Date.now()
  };

  await storage.saveCheckpoint(checkpoint);
  await scheduleFollowingScanResume(accountKey, nextResumeAt);

  currentCheck = {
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
      status: 'paused',
      loaded: checkpoint.loadedCount || 0,
      page: checkpoint.pageCount || 0,
      totalEstimate: currentUser.followingCount || 0,
      nextResumeAt
    }
  };
}

async function runFollowingScanSession({ currentUser, tokens, resume = false }) {
  const sessionId = ++activeScanSessionId;
  if (abortController) {
    abortController.abort();
  }

  manualStopRequested = false;
  abortController = new AbortController();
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

    currentCheck = buildProgressState(currentUser, scanState);
    sendProgress({ status: 'fetching_following', ...currentCheck.progress, totalEstimate: currentUser.followingCount || 0 });

    const nextScanState = await executeFollowingScanStep(
      currentUser,
      tokens,
      scanState,
      abortController.signal,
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

    if (sessionId !== activeScanSessionId) {
      return { success: false, error: errorPayload };
    }

    if (error.message === 'Check cancelled' && manualStopRequested) {
      currentCheck = {
        status: 'stopped',
        message: 'Check cancelled by user'
      };
      return { success: false, error: errorPayload };
    }

    const checkpoint = await storage.getCheckpoint();
    if (checkpoint?.user?.screenName && isSameAccount(checkpoint.user, currentUser)) {
      const autoResume = shouldAutoResumeFollowingScan(errorPayload);
      const nextResumeAt = autoResume ? Date.now() + FOLLOWING_SCAN_RESUME_DELAY_MS : null;
      const accountKey = currentUser?.id ? `id:${currentUser.id}` : `screen:${normalizeAccountKey(currentUser.screenName)}`;
      const resumedCheckpoint = {
        ...checkpoint,
        user: currentUser,
        status: autoResume ? 'cooldown' : 'paused',
        nextResumeAt,
        lastError: errorPayload,
        updatedAt: Date.now()
      };

      await storage.saveCheckpoint(resumedCheckpoint);

      if (autoResume && nextResumeAt) {
        await scheduleFollowingScanResume(accountKey, nextResumeAt);
      } else {
        await clearFollowingScanAlarms([currentUser, checkpoint.user]);
      }

      currentCheck = {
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

    currentCheck = {
      status: 'error',
      error: errorPayload
    };

    if (error.message !== 'Check cancelled') {
      sendProgress({
        status: 'error',
        error: currentCheck.error
      });
    }

    return {
      success: false,
      error: currentCheck.error
    };
  } finally {
    if (sessionId === activeScanSessionId) {
      abortController = null;
      if (manualStopRequested) {
        manualStopRequested = false;
      }
    }
  }
}

async function startCheck() {
  const tokens = await getAuthTokens();
  if (!tokens.csrfToken) {
    throw new XApiError(
      ErrorTypes.NOT_AUTHENTICATED,
      'Please log in to X.com first'
    );
  }

  sendProgress({ status: 'getting_user_info' });
  const currentUser = await getCurrentUser(tokens.csrfToken);
  return await runFollowingScanSession({
    currentUser,
    tokens,
    resume: false
  });
}

async function continueCheck() {
  const tokens = await getAuthTokens();
  if (!tokens.csrfToken) {
    throw new XApiError(
      ErrorTypes.NOT_AUTHENTICATED,
      'Please log in to X.com first'
    );
  }

  const checkpoint = await storage.getCheckpoint();
  if (!checkpoint?.user?.screenName) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'No scan checkpoint found. Please start a new check.'
      }
    };
  }

  const currentUser = await getCurrentUser(tokens.csrfToken);
  if (!isSameAccount(checkpoint.user, currentUser)) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'The checkpoint belongs to another account. Please start a new check.'
      }
    };
  }

  return await runFollowingScanSession({
    currentUser,
    tokens,
    resume: true
  });
}

async function resumeFollowingScanFromCheckpoint(alarmName = null) {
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

async function stopCheck() {
  manualStopRequested = true;
  if (abortController) {
    abortController.abort();
    abortController = null;
  }

  const checkpoint = await storage.getCheckpoint();
  const accountScreenName = currentCheck?.user?.screenName || checkpoint?.user?.screenName || '';

  if (accountScreenName) {
    await clearFollowingScanAlarms([currentCheck?.user, checkpoint?.user, accountScreenName]);
    await storage.clearCheckpoint();
  }

  currentCheck = {
    status: 'stopped',
    message: 'Check cancelled by user'
  };

  return { success: true };
}

function buildStatusFromCheckpoint(checkpoint) {
  if (!checkpoint?.user?.screenName) {
    return { status: 'idle' };
  }

  return {
    status: checkpoint.status || 'cooldown',
    screenName: checkpoint.user.screenName,
    user: checkpoint.user,
    progress: {
      loaded: checkpoint.loadedCount || 0,
      page: checkpoint.pageCount || 0
    },
    totalEstimate: checkpoint.user.followingCount || 0,
    nextResumeAt: checkpoint.nextResumeAt || null,
    lastError: checkpoint.lastError || null,
    canContinue: true
  };
}

async function getStatus() {
  if (currentCheck && currentCheck.status !== 'stopped') {
    return {
      success: true,
      data: {
        ...currentCheck,
        totalEstimate: currentCheck.user?.followingCount || 0
      }
    };
  }

  const checkpoint = await storage.getCheckpoint();
  if (checkpoint?.user?.screenName) {
    return {
      success: true,
      data: buildStatusFromCheckpoint(checkpoint)
    };
  }

  return {
    success: true,
    data: { status: 'idle' }
  };
}

async function getCachedResults() {
  // Get the most recent cached result (for backward compatibility)
  const cached = await storage.getMostRecentCachedResults();
  const lastCheck = await storage.getLastCheck();

  return {
    success: true,
    data: {
      cached: cached,
      lastCheck: lastCheck
    }
  };
}

async function detectUsername() {
  try {
    // Check if we have auth tokens
    const tokens = await getAuthTokens();

    if (!tokens.csrfToken) {
      return {
        success: false,
        error: {
          type: ErrorTypes.NOT_AUTHENTICATED,
          message: 'Please log in to X.com first'
        }
      };
    }

    // Get current logged-in user
    const user = await getCurrentUser(tokens.csrfToken);

    return {
      success: true,
      data: {
        screenName: user.screenName,
        name: user.name,
        profileImage: user.profileImage,
        verified: user.verified
      }
    };
  } catch (error) {
    return {
      success: false,
      error: {
        type: error.type || ErrorTypes.API_ERROR,
        message: error.message
      }
    };
  }
}

// Send progress updates to popup
function sendProgress(progress) {
  chrome.runtime.sendMessage({
    type: 'PROGRESS_UPDATE',
    ...progress
  }).catch(() => {
    // Popup might be closed, ignore error
  });
}
