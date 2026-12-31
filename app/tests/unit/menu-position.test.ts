import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MENU_GAP, MENU_MARGIN, placeMenu } from '@/lib/menu-position';

const viewport = { width: 1200, height: 800 };
const menu = { width: 176, height: 210 };

describe('placeMenu', () => {
  it('opens below the button, lined up with its right edge', () => {
    const anchor = { top: 100, bottom: 144, left: 1000, right: 1044 };
    expect(placeMenu(anchor, menu, viewport)).toEqual({ top: 144 + MENU_GAP, left: 1044 - 176, above: false });
  });

  it('lines up with the left edge when asked', () => {
    const anchor = { top: 100, bottom: 144, left: 300, right: 344 };
    expect(placeMenu(anchor, menu, viewport, 'start').left).toBe(300);
  });

  it('opens above the button when there is no room below', () => {
    const anchor = { top: 700, bottom: 744, left: 1000, right: 1044 };
    expect(placeMenu(anchor, menu, viewport)).toEqual({ top: 700 - MENU_GAP - 210, left: 868, above: true });
  });

  it('stays inside the window when it fits on neither side', () => {
    const short = { width: 1200, height: 300 };
    const anchor = { top: 120, bottom: 164, left: 10, right: 54 };
    const placed = placeMenu(anchor, menu, short, 'start');
    expect(placed.above).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(MENU_MARGIN);
    expect(placed.top + menu.height).toBeLessThanOrEqual(short.height - MENU_MARGIN);
  });

  it('never goes past the left or right side of the window', () => {
    expect(placeMenu({ top: 100, bottom: 144, left: 0, right: 44 }, menu, viewport).left).toBe(MENU_MARGIN);
    expect(placeMenu({ top: 100, bottom: 144, left: 1150, right: 1194 }, menu, viewport, 'start').left).toBe(1200 - MENU_MARGIN - 176);
  });
});

// The bug this guards: a ⋯ menu drawn inside a frosted-glass card (backdrop-filter makes each card its own layer) went
// under the next card, so Duplicate, Replace and Delete could not be clicked. Menus that open over the page go through
// FloatingMenu, which draws them at the end of the page. The quick tools menu sits in its own fixed corner panel.
describe('menus that open over the page', () => {
  const src = join(__dirname, '..', '..', 'src');
  const allowed = new Set(['components/ui/floating-menu.tsx', 'components/coach-shell/quick-tools.tsx']);

  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : [];
    });
  }

  it('are all drawn by FloatingMenu, never inside a card', () => {
    const drawnInPlace = files(src)
      .filter((path) => readFileSync(path, 'utf8').includes('role="menu"'))
      .map((path) => relative(src, path))
      .filter((path) => !allowed.has(path));
    expect(drawnInPlace).toEqual([]);
  });
});
