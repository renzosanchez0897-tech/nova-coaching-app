// The plain name of a device ("Chrome on Mac") and a rough place, for the separate watchman (coaching-platform/watchman).

const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'Chromebook'],
  [/Linux/, 'Linux'],
];

const nameFrom = (list: [RegExp, string][], userAgent: string) => list.find(([pattern]) => pattern.test(userAgent))?.[1];

export function deviceName(userAgent: string | null): string {
  const browser = nameFrom(BROWSERS, userAgent ?? '');
  const system = nameFrom(SYSTEMS, userAgent ?? '');
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Unknown device';
}

// Vercel gives the city percent-encoded and the country as two letters. Both are guesses from the internet address.
export function placeName(city: string | null, country: string | null): string | null {
  let town: string | null = null;
  try {
    town = city ? decodeURIComponent(city).trim() : null;
  } catch {
    // A broken city name is left out.
  }
  const nation = country && /^[A-Z]{2}$/.test(country) ? (new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? null) : null;
  return [town, nation].filter(Boolean).join(', ') || null;
}
