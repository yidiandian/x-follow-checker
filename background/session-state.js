/** Shared scan session singleton for the service worker. */
export const session = {
  currentCheck: null,
  abortController: null,
  activeScanSessionId: 0,
  manualStopRequested: false
};
