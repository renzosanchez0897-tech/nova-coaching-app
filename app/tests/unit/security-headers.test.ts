import { describe, expect, it } from 'vitest';
import nextConfig, { SECURITY_HEADERS } from '../../next.config';

// The security check of 2026-12-29: every page goes out with headers that stop other sites framing NOVA (a fake page over
// the sign-in form), keep browsers on HTTPS and stop file-type guessing. The camera, microphone and screen sharing are for
// NOVA's own pages only, for the coach's screen recorder.

describe('security headers', () => {
  it('are sent with every page', async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([{ source: '/:path*', headers: SECURITY_HEADERS }]);
  });

  it('let only NOVA itself show its pages in a frame, which Client view needs', () => {
    const byKey = Object.fromEntries(SECURITY_HEADERS.map((header) => [header.key, header.value]));
    expect(byKey['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(byKey['Content-Security-Policy']).toBe("frame-ancestors 'self'");
    expect(byKey['X-Content-Type-Options']).toBe('nosniff');
    expect(byKey['Strict-Transport-Security']).toMatch(/^max-age=\d{8}/);
  });

  it('let only NOVA itself use the camera, the microphone and screen sharing, which the screen recorder needs', () => {
    const policy = SECURITY_HEADERS.find((header) => header.key === 'Permissions-Policy')?.value ?? '';
    const rules = Object.fromEntries(policy.split(',').map((rule) => rule.trim().split('=') as [string, string]));
    expect(rules).toEqual({
      camera: '(self)',
      'display-capture': '(self)',
      geolocation: '()',
      microphone: '(self)',
      payment: '()',
      usb: '()',
    });
  });
});
