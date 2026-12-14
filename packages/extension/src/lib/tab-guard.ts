/**
 * Checks only URLs that are definitely browser-internal or store pages where
 * chrome.scripting is forbidden. Leaves `undefined` URLs to executeScript so
 * Chrome tells us if `activeTab` has not been granted yet.
 */
export function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) {
    return false;
  }
  return (
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('https://chromewebstore.google.com/') ||
    url.startsWith('https://chrome.google.com/webstore')
  );
}

/** Formats chrome.scripting errors into clear user-facing guidance. */
export function formatCaptureError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (
    lower.includes('cannot access contents of') ||
    lower.includes('must request permission') ||
    lower.includes('cannot access a chrome://')
  ) {
    return (
      'Page access not granted yet. Click the Privacy Browser Agent icon in ' +
      "Chrome's top toolbar while on this page, then click Capture page again."
    );
  }
  return message;
}
