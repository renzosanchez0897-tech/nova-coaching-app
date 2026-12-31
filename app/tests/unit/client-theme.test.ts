import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTheme, parseTheme, themeColor } from '@/components/client-app/theme';

const clientCss = readFileSync('src/app/app/client-theme.css', 'utf8');
const coachCss = readFileSync('src/app/coach/coach-theme.css', 'utf8');

// The `--name: value` pairs inside the first block that starts with this selector.
function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

describe('client theme', () => {
  it('opens in the light look when the client has not chosen, or the cookie is not one of the three', () => {
    expect(parseTheme(undefined)).toBe('light');
    expect(parseTheme('purple')).toBe('light');
  });

  it('keeps the look a client chose', () => {
    for (const theme of ['light', 'system', 'dark'] as const) expect(parseTheme(theme)).toBe(theme);
  });

  it('goes light, system, dark and round again', () => {
    expect([nextTheme('light'), nextTheme('system'), nextTheme('dark')]).toEqual(['system', 'dark', 'light']);
  });

  it('gives the phone bar the colour at the top of the page', () => {
    expect(themeColor('dark')).toBe('#0b1a1f');
    expect(themeColor('light')).toBe('#0f424b');
  });

  it('uses the same light colours for Light and for System on a light phone', () => {
    const light = tokens(clientCss, ".client-app[data-theme='light']");
    expect(Object.keys(light).length).toBeGreaterThan(20);
    expect(tokens(clientCss, ".client-app[data-theme='system']")).toEqual(light);
  });

  it('shares its main colours with the coach side', () => {
    const light = tokens(clientCss, ".client-app[data-theme='light']");
    const coach = tokens(coachCss, 'body:has(.coach-app, .auth-page)');
    expect([light['--page'], light['--card'], light['--card-line'], light['--brand-strong'], light['--brand-tint'], light['--ink'], light['--hero-base']]).toEqual([
      coach['--color-canvas'],
      coach['--color-surface'],
      coach['--color-line'],
      coach['--color-primary'],
      coach['--color-primary-soft'],
      coach['--color-ink'],
      coach['--coach-deep'],
    ]);
  });
});
