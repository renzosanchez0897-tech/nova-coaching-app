import { describe, expect, it } from 'vitest';
import { installHintPlatform } from '@/lib/install-hint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';

describe('installHintPlatform', () => {
  it('shows the iPhone steps on iPhone Safari outside the home-screen app', () => {
    expect(installHintPlatform({ userAgent: IPHONE, standalone: false, dismissed: false })).toBe('ios');
  });

  it('shows the Android install hint on Android Chrome', () => {
    expect(installHintPlatform({ userAgent: ANDROID, standalone: false, dismissed: false })).toBe('android');
  });

  it('shows nothing inside the home-screen app', () => {
    expect(installHintPlatform({ userAgent: IPHONE, standalone: true, dismissed: false })).toBeNull();
  });

  it('shows nothing once dismissed', () => {
    expect(installHintPlatform({ userAgent: ANDROID, standalone: false, dismissed: true })).toBeNull();
  });

  it('shows nothing on desktop browsers', () => {
    expect(installHintPlatform({ userAgent: DESKTOP, standalone: false, dismissed: false })).toBeNull();
  });
});
