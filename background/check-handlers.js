import {
  getAuthTokens,
  getCurrentUser,
  XApiError,
  ErrorTypes
} from '../utils/api.js';
import * as storage from '../utils/storage.js';
import { session } from './session-state.js';
import {
  isSameAccount,
  clearFollowingScanAlarms,
  buildStatusFromCheckpoint,
  sendProgress
} from './scan-helpers.js';
import { runFollowingScanSession } from './scan-engine.js';

export async function startCheck() {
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

export async function continueCheck() {
  // If a chunk is already running, wait briefly for it to finish instead of
  // returning a fake "running" payload that left the popup stuck.
  if (session.abortController || session.currentCheck?.status === 'running') {
    const started = Date.now();
    while ((session.abortController || session.currentCheck?.status === 'running')
      && Date.now() - started < 120000) {
      await new Promise((r) => setTimeout(r, 300));
    }
    const current = session.currentCheck;
    if (current?.status === 'completed') {
      return {
        success: true,
        data: {
          status: 'completed',
          screenName: current.screenName || current.user?.screenName,
          user: current.user,
          stats: current.stats || current.results?.stats,
          followingCount: current.followingCount,
          timestamp: current.timestamp || current.results?.timestamp
        }
      };
    }
    if (current?.status === 'cooldown' || current?.status === 'paused') {
      return {
        success: true,
        data: {
          status: current.status,
          loaded: current.progress?.loaded || 0,
          page: current.progress?.page || 0,
          totalEstimate: current.user?.followingCount || current.totalEstimate || 0,
          nextResumeAt: current.nextResumeAt,
          canContinue: true,
          progress: current.progress
        }
      };
    }
  }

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

export async function stopCheck() {
  session.manualStopRequested = true;
  if (session.abortController) {
    session.abortController.abort();
    session.abortController = null;
  }

  const checkpoint = await storage.getCheckpoint();
  const accountScreenName = session.currentCheck?.user?.screenName || checkpoint?.user?.screenName || '';

  if (accountScreenName) {
    await clearFollowingScanAlarms([session.currentCheck?.user, checkpoint?.user, accountScreenName]);
    await storage.clearCheckpoint();
  }

  session.currentCheck = {
    status: 'stopped',
    message: 'Check cancelled by user'
  };

  return { success: true };
}

export async function getStatus() {
  if (session.currentCheck && session.currentCheck.status !== 'stopped') {
    return {
      success: true,
      data: {
        ...session.currentCheck,
        totalEstimate: session.currentCheck.user?.followingCount || 0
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

export async function getCachedResults() {
  const cached = await storage.getMostRecentCachedResults();
  const lastCheck = await storage.getLastCheck();

  return {
    success: true,
    data: {
      cached,
      lastCheck
    }
  };
}

export async function detectUsername() {
  try {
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
