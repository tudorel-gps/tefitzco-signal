/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import headers from '../public/_headers?raw';
import privacyHtml from '../public/privacy.html?raw';
import indexHtml from '../index.html?raw';
import interfaceTexts from '../src/ui/i18n.ts?raw';

const TRACKER = 'https://track.tefitzco.com';

describe('visitor statistics', () => {
  it.each([
    ['index.html', indexHtml],
    ['privacy.html', privacyHtml],
  ])('%s loads the tracker as tefitzco-signal', (_name, html) => {
    expect(html).toContain(`src="${TRACKER}/t.js" data-site="tefitzco-signal"`);
  });

  it('the security headers let the tracker load and report with an origin', () => {
    expect(headers).toMatch(new RegExp(`script-src [^;]*${TRACKER}`));
    expect(headers).toMatch(new RegExp(`connect-src [^;]*${TRACKER}`));
    expect(headers).toContain('Referrer-Policy: strict-origin-when-cross-origin');
  });

  it('the interface does not claim that there is no tracking', () => {
    expect(interfaceTexts).not.toMatch(/no tracking|fără tracking/i);
  });
});
