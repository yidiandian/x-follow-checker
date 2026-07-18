// Background service worker for Twitter Assistant

import {
  getAuthTokens,
  getUserByScreenName,
  getCurrentUser,
  fetchAllFollowing,
  XApiError,
  ErrorTypes
} from '../utils/api.js';
import * as storage from '../utils/storage.js';

// Track current check operation
let currentCheck = null;
let abortController = null;
const X_PAGE_URL_RE = /^https:\/\/(www\.)?(x|twitter)\.com\//i;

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
      return await continueCheck(request.username);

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

async function startCheck(screenName) {
  // Cancel any existing check
  if (abortController) {
    abortController.abort();
  }

  abortController = new AbortController();
  currentCheck = {
    status: 'running',
    screenName: screenName,
    progress: { loaded: 0, page: 0 },
    startTime: Date.now()
  };

  try {
    // Get auth tokens
    const tokens = await getAuthTokens();
    if (!tokens.csrfToken) {
      throw new XApiError(
        ErrorTypes.NOT_AUTHENTICATED,
        'Please log in to X.com first'
      );
    }

    // Get current user info
    sendProgress({ status: 'getting_user_info' });
    const currentUser = await getUserByScreenName(screenName, tokens.csrfToken, abortController.signal);
    currentCheck.userId = currentUser.id;
    currentCheck.user = currentUser;

    // Fetch all following
    sendProgress({
      status: 'fetching_following',
      totalEstimate: currentUser.followingCount
    });

    const followingResult = await fetchAllFollowing(
      currentUser.id,
      tokens.csrfToken,
      (progress) => {
        currentCheck.progress = progress;
        sendProgress({
          status: 'fetching_following',
          loaded: progress.loaded,
          page: progress.page,
          totalEstimate: currentUser.followingCount,
          hitLimit: progress.hitLimit
        });
      },
      abortController.signal
    );

    // Extract users array and metadata from result
    const { users: following, hitLimit, nextCursor, hasMore } = followingResult;

    // Separate results
    const mutual = following.filter(u => u.followedBy);
    const notFollowingBack = following.filter(u => !u.followedBy);

    const results = {
      user: currentUser,
      following: following,
      mutual: mutual,
      notFollowingBack: notFollowingBack,
      stats: {
        total: following.length,
        mutualCount: mutual.length,
        notFollowingBackCount: notFollowingBack.length
      },
      hitLimit: hitLimit,
      nextCursor: nextCursor,
      hasMore: hasMore,
      timestamp: Date.now()
    };

    // Cache results
    await storage.setCachedResults(results);
    await storage.setLastCheck(Date.now());
    await storage.clearCheckpoint();

    currentCheck = {
      status: 'completed',
      results: results
    };

    sendProgress({ status: 'completed', results: results });

    return {
      success: true,
      data: results
    };

  } catch (error) {
    currentCheck = {
      status: 'error',
      error: {
        type: error.type || ErrorTypes.API_ERROR,
        message: error.message,
        details: error.details
      }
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
    abortController = null;
  }
}

async function continueCheck(username) {
  // Get cached results for specific username
  const cached = username
    ? await storage.getCachedResults(username)
    : await storage.getMostRecentCachedResults();

  if (!cached) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'No cached results found. Please run a check first.'
      }
    };
  }

  if (!cached.hasMore || !cached.nextCursor) {
    return {
      success: false,
      error: {
        type: ErrorTypes.API_ERROR,
        message: 'All users have been loaded. No more data to fetch.'
      }
    };
  }

  // Cancel any existing check
  if (abortController) {
    abortController.abort();
  }

  abortController = new AbortController();
  currentCheck = {
    status: 'running',
    progress: { loaded: cached.following.length, page: 0 },
    startTime: Date.now()
  };

  try {
    // Get auth tokens
    const tokens = await getAuthTokens();
    if (!tokens.csrfToken) {
      throw new XApiError(
        ErrorTypes.NOT_AUTHENTICATED,
        'Please log in to X.com first'
      );
    }

    // Continue fetching from cursor
    sendProgress({
      status: 'fetching_following',
      loaded: cached.following.length,
      totalEstimate: cached.user.followingCount
    });

    const followingResult = await fetchAllFollowing(
      cached.user.id,
      tokens.csrfToken,
      (progress) => {
        currentCheck.progress = {
          loaded: cached.following.length + progress.loaded,
          page: progress.page
        };
        sendProgress({
          status: 'fetching_following',
          loaded: cached.following.length + progress.loaded,
          page: progress.page,
          totalEstimate: cached.user.followingCount,
          hitLimit: progress.hitLimit
        });
      },
      abortController.signal,
      cached.nextCursor // Continue from where we left off
    );

    // Merge new users with existing
    const { users: newUsers, hitLimit, nextCursor, hasMore } = followingResult;
    const allFollowing = [...cached.following, ...newUsers];

    // Recalculate mutual/notFollowingBack with all users
    const mutual = allFollowing.filter(u => u.followedBy);
    const notFollowingBack = allFollowing.filter(u => !u.followedBy);

    const results = {
      user: cached.user,
      following: allFollowing,
      mutual: mutual,
      notFollowingBack: notFollowingBack,
      stats: {
        total: allFollowing.length,
        mutualCount: mutual.length,
        notFollowingBackCount: notFollowingBack.length
      },
      hitLimit: hitLimit,
      nextCursor: nextCursor,
      hasMore: hasMore,
      timestamp: Date.now()
    };

    // Cache updated results
    await storage.setCachedResults(results);
    await storage.setLastCheck(Date.now());

    currentCheck = {
      status: 'completed',
      results: results
    };

    sendProgress({ status: 'completed', results: results });

    return {
      success: true,
      data: results
    };

  } catch (error) {
    currentCheck = {
      status: 'error',
      error: {
        type: error.type || ErrorTypes.API_ERROR,
        message: error.message,
        details: error.details
      }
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
    abortController = null;
  }
}

function stopCheck() {
  if (abortController) {
    abortController.abort();
    abortController = null;
  }

  currentCheck = {
    status: 'stopped',
    message: 'Check cancelled by user'
  };

  return { success: true };
}

function getStatus() {
  // Include totalEstimate from user info if available
  const data = currentCheck ? {
    ...currentCheck,
    totalEstimate: currentCheck.user?.followingCount || 0
  } : { status: 'idle' };

  return {
    success: true,
    data: data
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
