import type { CheckInState } from './schedule';
import type { RosterRow } from './workspace';

// The filters of the client list. They live in the page's address, so a filtered view can be bookmarked and the list
// works without JavaScript. Anything that does not parse falls back to its default.

export const STATUS_FILTERS = ['all', 'invited', 'active'] as const;
export const CHECKIN_FILTERS = ['all', 'overdue', 'due', 'on_time', 'no_check_in', 'not_scheduled'] as const;
export const VIEWS = ['cards', 'table'] as const;

export type ListFilters = {
  q: string;
  status: (typeof STATUS_FILTERS)[number];
  // The imported phase value (paused, finished and so on).
  phase: string;
  // The coach's program phase, by id.
  program: string;
  tag: string;
  checkIn: (typeof CHECKIN_FILTERS)[number];
  view: (typeof VIEWS)[number];
};

export const DEFAULT_FILTERS: ListFilters = { q: '', status: 'all', phase: '', program: '', tag: '', checkIn: 'all', view: 'cards' };

type Params = Record<string, string | string[] | undefined>;

const SEARCH_MAX = 80;
const PHASE_MAX = 40;
const TAG_MAX = 30;

function one(params: Params, key: string, max: number): string {
  const value = params[key];
  const text = Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
  return text.trim().slice(0, max);
}

function oneOf<T extends string>(params: Params, key: string, allowed: readonly T[], fallback: T): T {
  const value = one(params, key, 40);
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function parseListFilters(params: Params): ListFilters {
  return {
    q: one(params, 'q', SEARCH_MAX),
    status: oneOf(params, 'status', STATUS_FILTERS, DEFAULT_FILTERS.status),
    phase: one(params, 'phase', PHASE_MAX),
    program: one(params, 'program', 40),
    tag: one(params, 'tag', TAG_MAX),
    checkIn: oneOf(params, 'checkIn', CHECKIN_FILTERS, DEFAULT_FILTERS.checkIn),
    view: oneOf(params, 'view', VIEWS, DEFAULT_FILTERS.view),
  };
}

// The check-in state each filter value keeps. 'due' is the state due today.
const CHECKIN_STATE: Record<Exclude<ListFilters['checkIn'], 'all'>, CheckInState> = {
  overdue: 'overdue',
  due: 'due',
  on_time: 'on_time',
  no_check_in: 'no_check_in',
  not_scheduled: 'not_scheduled',
};

export function applyListFilters(rows: readonly RosterRow[], filters: ListFilters): RosterRow[] {
  const search = filters.q.toLowerCase();
  return rows.filter((row) => {
    if (search !== '' && !row.name.toLowerCase().includes(search)) return false;
    if (filters.status !== 'all' && row.status !== filters.status) return false;
    if (filters.phase !== '' && row.phase !== filters.phase) return false;
    if (filters.program !== '' && row.program_phase_id !== filters.program) return false;
    if (filters.tag !== '' && !row.tags.includes(filters.tag)) return false;
    if (filters.checkIn !== 'all' && row.checkIn.state !== CHECKIN_STATE[filters.checkIn]) return false;
    return true;
  });
}

// The count of clients in each check-in state, for the chips above the list. Counted before the check-in filter.
export function checkInCounts(rows: readonly RosterRow[]): Record<Exclude<ListFilters['checkIn'], 'all'>, number> & { all: number } {
  const counts = { all: rows.length, overdue: 0, due: 0, on_time: 0, no_check_in: 0, not_scheduled: 0 };
  for (const row of rows) {
    if (row.checkIn.state === 'overdue') counts.overdue += 1;
    else if (row.checkIn.state === 'due') counts.due += 1;
    else if (row.checkIn.state === 'on_time') counts.on_time += 1;
    else if (row.checkIn.state === 'no_check_in') counts.no_check_in += 1;
    else counts.not_scheduled += 1;
  }
  return counts;
}

export function distinctTags(rows: readonly RosterRow[]): string[] {
  return [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) => a.localeCompare(b));
}

export function distinctPhases(rows: readonly RosterRow[]): string[] {
  return [...new Set(rows.map((row) => row.phase).filter((phase): phase is string => phase !== null))].sort();
}

// The program phases in use on the roster, by name, for the filter.
export function distinctProgramPhases(rows: readonly RosterRow[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (row.program_phase_id !== null && row.program_phase_name !== null) byId.set(row.program_phase_id, row.program_phase_name);
  }
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

// The list's address with one client's side chat open. The filters stay, so closing the chat returns to the same view.
export function listChatHref(filters: Partial<ListFilters>, clientId: string): string {
  const base = listHref(filters);
  return `${base}${base.includes('?') ? '&' : '?'}chat=${encodeURIComponent(clientId)}`;
}

// The list's address for a set of filters. Defaults are left out, so the plain list is /coach.
export function listHref(filters: Partial<ListFilters>): string {
  const merged = { ...DEFAULT_FILTERS, ...filters };
  const query = new URLSearchParams();
  if (merged.q !== '') query.set('q', merged.q);
  if (merged.status !== 'all') query.set('status', merged.status);
  if (merged.phase !== '') query.set('phase', merged.phase);
  if (merged.program !== '') query.set('program', merged.program);
  if (merged.tag !== '') query.set('tag', merged.tag);
  if (merged.checkIn !== 'all') query.set('checkIn', merged.checkIn);
  if (merged.view !== 'cards') query.set('view', merged.view);
  const text = query.toString();
  return text === '' ? '/coach' : `/coach?${text}`;
}
