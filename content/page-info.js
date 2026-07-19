// Page identity helpers for X.com

import { NON_PROFILE_PATHS } from './constants.js';

export function getCurrentUserScreenName() {
  const match = window.location.pathname.match(/^\/([^\/?#]+)$/);
  if (match && !NON_PROFILE_PATHS.has(match[1])) {
    return match[1];
  }

  const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
  if (profileLink) {
    const href = profileLink.getAttribute('href');
    if (href) {
      return href.replace(/^\//, '');
    }
  }

  return null;
}

export function getCsrfToken() {
  const cookies = document.cookie.split(';').reduce((acc, cookie) => {
    const [key, value] = cookie.trim().split('=');
    acc[key] = value;
    return acc;
  }, {});

  return cookies.ct0 || null;
}

export function isLoggedIn() {
  return !!getCsrfToken();
}
