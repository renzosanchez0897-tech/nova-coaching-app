// The client app's theme choice. Kept in a cookie so the server draws the right colours on the first paint.

export const THEME_COOKIE = 'client_theme';
export const THEMES = ['light', 'system', 'dark'] as const;
export type ClientTheme = (typeof THEMES)[number];

// Light ("Teal mist", the same look as the coach side) is the default. A client who picked Dark or System keeps it.
export function parseTheme(value: string | undefined): ClientTheme {
  return value === 'system' || value === 'dark' ? value : 'light';
}

// The browser bar on a phone takes the colour at the top of the page: near black in Dark, teal in the others.
export function themeColor(theme: ClientTheme): string {
  return theme === 'dark' ? '#0b1a1f' : '#0f424b';
}

// Light, then System, then Dark, then Light again.
export function nextTheme(theme: ClientTheme): ClientTheme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
}

export const THEME_LABEL: Record<ClientTheme, string> = { light: 'Light', system: 'System', dark: 'Dark' };
