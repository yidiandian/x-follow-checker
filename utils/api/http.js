import { BEARER_TOKEN } from './constants.js';
import { ErrorTypes, XApiError } from './errors.js';

export async function getAuthTokens() {
  const ct0Cookie = await chrome.cookies.get({
    url: 'https://x.com',
    name: 'ct0'
  });

  const authToken = await chrome.cookies.get({
    url: 'https://x.com',
    name: 'auth_token'
  });

  return {
    csrfToken: ct0Cookie?.value || null,
    authToken: authToken?.value || null
  };
}

export function buildHeaders(csrfToken) {
  return {
    authorization: `Bearer ${BEARER_TOKEN}`,
    'x-csrf-token': csrfToken,
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'en',
    'content-type': 'application/json'
  };
}

export async function apiRequest(url, csrfToken, signal) {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildHeaders(csrfToken),
      credentials: 'include',
      signal
    });

    if (response.status === 401 || response.status === 403) {
      throw new XApiError(
        ErrorTypes.NOT_AUTHENTICATED,
        'Please log in to X.com first'
      );
    }

    if (response.status === 429) {
      const resetTime = response.headers.get('x-rate-limit-reset');
      throw new XApiError(
        ErrorTypes.RATE_LIMITED,
        'Rate limit exceeded. Please wait a few minutes.',
        { retryAfter: resetTime ? parseInt(resetTime) * 1000 : null }
      );
    }

    if (!response.ok) {
      let errorDetail = response.statusText;
      try {
        const errorBody = await response.json();
        if (errorBody.errors && errorBody.errors[0]) {
          errorDetail = errorBody.errors[0].message || errorBody.errors[0].code;
        }
      } catch {
        // Ignore JSON parse errors
      }
      throw new XApiError(
        ErrorTypes.API_ERROR,
        `HTTP ${response.status}: ${errorDetail}`
      );
    }

    const data = await response.json();

    if (data.errors && data.errors.length > 0) {
      const error = data.errors[0];
      if (error.code === 32 || error.code === 64) {
        throw new XApiError(
          ErrorTypes.NOT_AUTHENTICATED,
          'Please log in to X.com first'
        );
      }
      throw new XApiError(ErrorTypes.API_ERROR, error.message);
    }

    return data;
  } catch (error) {
    if (error instanceof XApiError) {
      throw error;
    }
    if (error?.name === 'AbortError') {
      throw new XApiError(ErrorTypes.API_ERROR, 'Check cancelled');
    }
    if (error instanceof TypeError && error.message.includes('fetch')) {
      throw new XApiError(
        ErrorTypes.NETWORK_ERROR,
        'Unable to connect to X.com. Please check your internet connection.'
      );
    }
    throw new XApiError(
      ErrorTypes.API_ERROR,
      `Unexpected error: ${error.message}`
    );
  }
}

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getRandomDelay(min, max) {
  const lower = Math.max(0, Number(min) || 0);
  const upper = Math.max(lower, Number(max) || lower);
  return Math.floor(Math.random() * (upper - lower + 1)) + lower;
}

export async function delayWithJitter(min, max) {
  await delay(getRandomDelay(min, max));
}
