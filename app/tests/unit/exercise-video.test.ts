import { describe, expect, it } from 'vitest';
import { isSecureLink, videoKind } from '@/lib/exercise-video';

describe('videoKind', () => {
  it('a direct video file plays on the page', () => {
    expect(videoKind('https://novacoachingapp.vercel.app/exercise-videos/hip-thrust.mp4')).toBe('file');
    expect(videoKind('https://example.com/clip.WEBM?v=2')).toBe('file');
    expect(videoKind('https://example.com/clip.mov')).toBe('file');
  });

  it('any other secure link opens in a new tab', () => {
    expect(videoKind('https://www.youtube.com/shorts/MZZdgDdxZWg')).toBe('link');
    expect(videoKind('https://iframe.mediadelivery.net/embed/1/abc')).toBe('link');
  });

  it('a link that is not secure is not shown at all', () => {
    expect(videoKind('http://example.com/clip.mp4')).toBeNull();
    expect(videoKind('javascript:alert(1)')).toBeNull();
    expect(videoKind('')).toBeNull();
    expect(videoKind(null)).toBeNull();
    expect(videoKind(undefined)).toBeNull();
  });
});

describe('isSecureLink', () => {
  it('accepts https and rejects everything else', () => {
    expect(isSecureLink('https://example.com/a.jpg')).toBe(true);
    expect(isSecureLink('http://example.com/a.jpg')).toBe(false);
    expect(isSecureLink('https://')).toBe(false);
    expect(isSecureLink(null)).toBe(false);
  });
});
