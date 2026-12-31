import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import manifest from '@/app/manifest';
import { viewport } from '@/app/layout';

// Next's font loader runs only inside Next. The layout's font is stubbed here, so the layout can render in a test.
vi.mock('next/font/google', () => ({
  Geist: () => ({ variable: 'font-geist-sans-test', className: '' }),
  Geist_Mono: () => ({ variable: 'font-geist-mono-test', className: '' }),
}));


const APP_ROOT = process.cwd();

// Reads width and height from the PNG header (IHDR chunk, bytes 16 to 24).
function pngSize(relativePath: string): { width: number; height: number } {
  const bytes = readFileSync(path.join(APP_ROOT, 'public', relativePath));
  expect(bytes.subarray(1, 4).toString('ascii'), `${relativePath} is a PNG`).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('web app manifest (static check)', () => {
  const data = manifest();

  it('has a name and a short name', () => {
    expect(data.name).toBe('NOVA');
    expect(data.short_name).toBe('NOVA');
  });

  it('starts at the client Today page, and that page exists as a route', () => {
    expect(data.start_url).toBe('/app/home');
    expect(existsSync(path.join(APP_ROOT, 'src/app/app/home/page.tsx'))).toBe(true);
  });

  it('opens in standalone display', () => {
    expect(data.display).toBe('standalone');
  });

  it('sets theme and background colours as hex values, and the theme matches the page meta', () => {
    expect(data.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(data.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(viewport.themeColor).toBe(data.theme_color);
  });

  it('has 192 px, 512 px and maskable 512 px icons, each the size it declares', () => {
    const icons = data.icons ?? [];
    const bySize = (size: string, purpose: string) => icons.find((icon) => icon.sizes === size && icon.purpose === purpose);

    const icon192 = bySize('192x192', 'any');
    const icon512 = bySize('512x512', 'any');
    const maskable = bySize('512x512', 'maskable');
    expect(icon192, '192 px icon').toBeDefined();
    expect(icon512, '512 px icon').toBeDefined();
    expect(maskable, 'maskable 512 px icon').toBeDefined();

    for (const icon of [icon192, icon512, maskable]) {
      expect(icon!.type).toBe('image/png');
      const [declaredWidth, declaredHeight] = icon!.sizes!.split('x').map(Number);
      const actual = pngSize(icon!.src.replace(/^\//, ''));
      expect({ width: actual.width, height: actual.height }).toEqual({ width: declaredWidth, height: declaredHeight });
    }
  });

  it('registers a service worker with a fetch handler and no offline cache', () => {
    const sw = readFileSync(path.join(APP_ROOT, 'public/sw.js'), 'utf8');
    expect(sw).toContain("addEventListener('fetch'");
    expect(sw).not.toMatch(/caches\.open|cache\.addAll/);
  });
});
