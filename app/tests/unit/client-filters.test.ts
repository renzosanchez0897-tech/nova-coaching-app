import { describe, expect, it } from 'vitest';
import {
  applyListFilters,
  checkInCounts,
  DEFAULT_FILTERS,
  distinctPhases,
  distinctProgramPhases,
  distinctTags,
  listHref,
  parseListFilters,
} from '@/lib/clients/filters';
import type { CheckInState } from '@/lib/clients/schedule';
import type { RosterRow } from '@/lib/clients/workspace';

function row(name: string, overrides: Partial<RosterRow> & { state?: CheckInState } = {}): RosterRow {
  const { state = 'on_time', ...rest } = overrides;
  return {
    id: name,
    name,
    status: 'active',
    phase: null,
    program_phase_id: null,
    program_phase_name: null,
    tags: [],
    checkin_day: null,
    checkin_every_weeks: null,
    checkins_enabled: true,
    checkins_start_on: null,
    joined_at: null,
    checkIn: { state, dueOn: null, lastCheckIn: null },
    compliance: null,
    lastCheckIn: null,
    goals: { open: 0, done: 0, dropped: 0 },
    ...rest,
  };
}

const ROWS = [
  row('Alice Brown', { status: 'active', phase: 'paused', tags: ['vip', 'new'], state: 'overdue' }),
  row('Bob Green', { status: 'invited', phase: null, tags: ['new'], state: 'due' }),
  row('Carol Smith', { status: 'active', phase: 'paused', tags: [], state: 'on_time' }),
  row('dan jones', { status: 'active', phase: null, tags: ['vip'], state: 'no_check_in' }),
  row('Eve Adams', { status: 'active', phase: null, tags: [], state: 'not_scheduled' }),
];

describe('parseListFilters: any value that does not parse falls back to its default', () => {
  it('uses the defaults for an empty address', () => {
    expect(parseListFilters({})).toEqual(DEFAULT_FILTERS);
  });

  it('keeps a valid value and drops an unknown one', () => {
    expect(parseListFilters({ status: 'invited', checkIn: 'overdue', view: 'table' })).toMatchObject({
      status: 'invited',
      checkIn: 'overdue',
      view: 'table',
    });
    expect(parseListFilters({ status: 'imported', checkIn: 'soon', view: 'grid' })).toMatchObject({
      status: 'all',
      checkIn: 'all',
      view: 'cards',
    });
  });

  it('trims the search and takes the first value when a key repeats', () => {
    expect(parseListFilters({ q: '  alice  ' }).q).toBe('alice');
    expect(parseListFilters({ q: ['first', 'second'] }).q).toBe('first');
  });

  it('caps the search and the phase and tag lengths', () => {
    expect(parseListFilters({ q: 'x'.repeat(200) }).q).toHaveLength(80);
    expect(parseListFilters({ tag: 'y'.repeat(200) }).tag).toHaveLength(30);
  });
});

describe('applyListFilters', () => {
  it('leaves every client when no filter is set', () => {
    expect(applyListFilters(ROWS, DEFAULT_FILTERS)).toHaveLength(5);
  });

  it('searches the name, case-insensitively and without caring about the spaces around it', () => {
    expect(applyListFilters(ROWS, parseListFilters({ q: '  JONES ' })).map((r) => r.name)).toEqual(['dan jones']);
  });

  it('filters by status and by the imported phase', () => {
    expect(applyListFilters(ROWS, parseListFilters({ status: 'invited' })).map((r) => r.name)).toEqual(['Bob Green']);
    expect(applyListFilters(ROWS, parseListFilters({ phase: 'paused' })).map((r) => r.name)).toEqual(['Alice Brown', 'Carol Smith']);
  });

  it('filters by one tag', () => {
    expect(applyListFilters(ROWS, parseListFilters({ tag: 'vip' })).map((r) => r.name)).toEqual(['Alice Brown', 'dan jones']);
  });

  it('filters by the check-in state, where due means due today', () => {
    expect(applyListFilters(ROWS, parseListFilters({ checkIn: 'due' })).map((r) => r.name)).toEqual(['Bob Green']);
    expect(applyListFilters(ROWS, parseListFilters({ checkIn: 'overdue' })).map((r) => r.name)).toEqual(['Alice Brown']);
    expect(applyListFilters(ROWS, parseListFilters({ checkIn: 'not_scheduled' })).map((r) => r.name)).toEqual(['Eve Adams']);
  });

  it('combines the filters', () => {
    expect(applyListFilters(ROWS, parseListFilters({ status: 'active', tag: 'vip' })).map((r) => r.name)).toEqual(['Alice Brown', 'dan jones']);
    expect(applyListFilters(ROWS, parseListFilters({ status: 'active', tag: 'vip', checkIn: 'overdue' })).map((r) => r.name)).toEqual([
      'Alice Brown',
    ]);
  });
});

describe('the program phase filter', () => {
  const PHASED = [
    row('Alice Brown', { program_phase_id: 'p-build', program_phase_name: 'Build' }),
    row('Bob Green', { program_phase_id: 'p-start', program_phase_name: 'Start' }),
    row('Carol Smith', {}),
  ];

  it('keeps the clients in one program phase', () => {
    expect(applyListFilters(PHASED, parseListFilters({ program: 'p-build' })).map((r) => r.name)).toEqual(['Alice Brown']);
  });

  it('lists each program phase in use once, by name, and writes it into the address', () => {
    expect(distinctProgramPhases(PHASED)).toEqual([
      { id: 'p-build', name: 'Build' },
      { id: 'p-start', name: 'Start' },
    ]);
    expect(listHref({ program: 'p-build' })).toBe('/coach?program=p-build');
  });
});

describe('the chips, the tags and the phases', () => {
  it('counts the clients in each check-in state, with the total', () => {
    expect(checkInCounts(ROWS)).toEqual({ all: 5, overdue: 1, due: 1, on_time: 1, no_check_in: 1, not_scheduled: 1 });
  });

  it('lists each tag and each phase once, sorted', () => {
    expect(distinctTags(ROWS)).toEqual(['new', 'vip']);
    expect(distinctPhases(ROWS)).toEqual(['paused']);
  });
});

describe('listHref: the address of a filtered list', () => {
  it('is the plain list with no filters set', () => {
    expect(listHref({})).toBe('/coach');
  });

  it('keeps only the filters that differ from the default', () => {
    expect(listHref({ checkIn: 'overdue', view: 'table' })).toBe('/coach?checkIn=overdue&view=table');
  });

  it('encodes the search', () => {
    expect(listHref({ q: 'Anne & Co' })).toBe('/coach?q=Anne+%26+Co');
  });
});
