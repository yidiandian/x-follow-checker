import { saveQueryIds } from '../utils/api.js';
import { escapeHtml } from './formatters.js';

const APP_VERSION = '1.0.0';
const VERSION_CHECK_URL = 'https://version-check.x-follow-checker.com/is-latest-version';

/**
 * Fetch version / notification / dynamic queryIds and update footer UI.
 * Phase 2: extracted from app.js bootstrap shell.
 */
export async function checkForUpdates({ elements, t } = {}) {
  try {
    let currentVersion = APP_VERSION;
    if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
      currentVersion = chrome.runtime.getManifest().version;
    }

    if (elements?.versionInfo) {
      elements.versionInfo.textContent = `v${currentVersion}`;
    }

    const response = await fetch(`${VERSION_CHECK_URL}?v=${currentVersion}`);
    if (!response.ok) return;

    const data = await response.json();

    if (elements?.serverNotification && data.notificationMessage?.trim()) {
      elements.serverNotification.innerHTML = `<span class="marquee-content">${escapeHtml(data.notificationMessage)}</span>`;
      elements.serverNotification.classList.remove('hidden');
    }

    if (data.queryIds && Object.keys(data.queryIds).length > 0) {
      await saveQueryIds(data.queryIds);
    }

    const isLatest = data.isLatest === true || data.isLatest === 'true' || data.isLatest === 1;
    if (isLatest && elements?.versionInfo) {
      elements.versionInfo.textContent = `v${currentVersion} ${t?.('latestVersion') || 'latest'}`;
      elements.versionInfo.classList.add('version-latest');
    } else if (data.downloadUrl && elements?.updateMessage && elements?.updateLink) {
      elements.updateMessage.textContent = t?.('newVersionAvailable', {
        version: data.latestVersion || 'new'
      }) || 'New version available';
      elements.updateLink.href = data.downloadUrl;
      elements.updateLink.classList.remove('hidden');
    }
  } catch (error) {
    console.error('[VersionCheck] Error:', error);
  }
}
