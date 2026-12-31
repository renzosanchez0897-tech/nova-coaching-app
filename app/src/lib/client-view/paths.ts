import { isUuid } from '@/lib/input';

// Client view: a coach looks at one client's app, read only, in a phone beside the client's page. Its address is
// /client-view/<client id>/<page>. The proxy serves the real client page (/app/<page>) for it and adds the header below,
// so the coach sees the same screens as the client and not a copy of them.
export const CLIENT_VIEW_HEADER = 'x-nova-client-view';

const PREFIX = '/client-view';

// The pages a coach can open. The client's settings, privacy choices, notifications and lab files stay with the client.
const PAGES = [
  /^\/home$/,
  /^\/plans$/,
  /^\/workouts$/,
  /^\/workouts\/[0-9a-f-]{36}\/log$/i,
  /^\/diet$/,
  /^\/checkin$/,
  /^\/daily-log$/,
  /^\/today$/,
  /^\/progress$/,
  /^\/messages$/,
];

export function isClientViewPath(pathname: string): boolean {
  return pathname === PREFIX || pathname.startsWith(`${PREFIX}/`);
}

// The client and the client page behind a Client view address, or null when the address is not one of the allowed pages.
export function parseClientViewPath(pathname: string): { clientId: string; appPath: string } | null {
  const match = /^\/client-view\/([^/]+)(\/.+)$/.exec(pathname);
  if (!match || !isUuid(match[1]) || !PAGES.some((page) => page.test(match[2]))) return null;
  return { clientId: match[1], appPath: `/app${match[2]}` };
}

// The client app's own path for an address, in Client view or not. The frame lights its tabs with it.
export function appPathname(pathname: string): string {
  return isClientViewPath(pathname) ? pathname.replace(/^\/client-view\/[^/]+/, '/app') : pathname;
}

// The Client view address for a link of the client app ("/app/diet?date=..."), or null when that page is not shown there.
export function clientViewHref(clientId: string, appHref: string): string | null {
  const match = /^\/app(\/[^?#]+)([?#].*)?$/.exec(appHref);
  if (!match) return null;
  const path = `${PREFIX}/${clientId}${match[1]}`;
  return parseClientViewPath(path) ? `${path}${match[2] ?? ''}` : null;
}

// The client page that matches the tab the coach is on, so Client view opens on what the coach is talking about.
const START_PAGES: Record<string, string> = {
  nutrition: '/app/diet',
  training: '/app/workouts',
  'check-ins': '/app/checkin',
  forms: '/app/checkin',
  habits: '/app/daily-log',
  supplements: '/app/daily-log',
  messages: '/app/messages',
};

export function clientViewStart(coachPathname: string): string {
  const tab = /^\/coach\/clients\/[^/]+\/([^/]+)/.exec(coachPathname)?.[1] ?? '';
  return START_PAGES[tab] ?? '/app/home';
}
