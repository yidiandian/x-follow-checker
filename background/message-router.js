import {
  startCheck,
  continueCheck,
  stopCheck,
  getStatus,
  getCachedResults,
  detectUsername
} from './check-handlers.js';
import { openUrl } from './action-handler.js';

export async function handleMessage(request) {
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
      return { success: true };

    case 'OPEN_URL':
      return await openUrl(request.url);

    default:
      throw new Error(`Unknown message type: ${request.type}`);
  }
}
