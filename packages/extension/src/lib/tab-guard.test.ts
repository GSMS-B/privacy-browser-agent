import { describe, expect, it } from 'vitest';
import { formatCaptureError, isRestrictedUrl } from './tab-guard';

describe('tab-guard helpers', () => {
  it('does not treat undefined URL as restricted (activeTab may simply not be granted yet)', () => {
    expect(isRestrictedUrl(undefined)).toBe(false);
    expect(isRestrictedUrl('https://en.wikipedia.org/wiki/Privacy')).toBe(false);
  });

  it('flags chrome:// and Web Store URLs as restricted', () => {
    expect(isRestrictedUrl('chrome://extensions')).toBe(true);
    expect(isRestrictedUrl('edge://settings')).toBe(true);
    expect(isRestrictedUrl('https://chromewebstore.google.com/detail/test')).toBe(true);
  });

  it('translates Chrome activeTab permission errors into clear instructions', () => {
    const msg = formatCaptureError(
      new Error('Cannot access contents of the page. Extension manifest must request permission.'),
    );
    expect(msg).toContain('Click the Privacy Browser Agent icon');
  });
});
