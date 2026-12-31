import type { NextConfig } from 'next';

// Sent with every page (security check, 2026-12-29). Other sites may not show NOVA inside their own page, so a fake page
// cannot sit on top of the sign-in form; the app's own Client view frame is still allowed. Browsers stay on HTTPS, do not
// guess file types, and send no full page address to other sites. Location, payment and USB are switched off because NOVA
// uses none of them (photos come from the file picker, which these do not affect). The camera, the microphone and screen
// sharing are for NOVA's own pages only: the coach's screen recorder (Record, under Tools) needs all three.
export const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), display-capture=(self), geolocation=(), microphone=(self), payment=(), usb=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  experimental: {
    // Documents (U4): a PDF of up to 10 MB goes through a server action and the request proxy.
    // Both limits must allow the file plus form overhead. The app checks the 10 MB limit itself.
    serverActions: { bodySizeLimit: '11mb' },
    proxyClientMaxBodySize: '11mb',
  },
};

export default nextConfig;
