import { describe, expect, it } from 'vitest';
import { SUMMARY_DAYS, coversDay, summaryCell, summaryDays } from '@/lib/log-summary';

describe('summaryDays: the last 14 days, newest first, ending on the given day', () => {
  it('lists 14 days from the end date back, across a month boundary', () => {
    const days = summaryDays('2026-03-02');
    expect(days).toHaveLength(SUMMARY_DAYS);
    expect(days[0]).toBe('2026-03-02');
    expect(days[1]).toBe('2026-03-01');
    expect(days[13]).toBe('2026-02-17');
  });
});

describe('coversDay: the start and end days are inside, and a null end is open-ended', () => {
  it('includes both ends and nothing outside', () => {
    const a = { startsOn: '2026-11-10', endsOn: '2026-11-12' };
    expect(coversDay(a, '2026-11-09')).toBe(false);
    expect(coversDay(a, '2026-11-10')).toBe(true);
    expect(coversDay(a, '2026-11-12')).toBe(true);
    expect(coversDay(a, '2026-11-13')).toBe(false);
  });

  it('treats a null end as open', () => {
    expect(coversDay({ startsOn: '2026-11-10', endsOn: null }, '2030-01-01')).toBe(true);
  });
});

describe('summaryCell: the word for each day', () => {
  const open = { startsOn: '2026-11-10', endsOn: null };

  it('shows Taken or Done for a day ticked, and Not taken for an unticked day', () => {
    expect(summaryCell(open, '2026-11-11', true, 'Taken')).toBe('Taken');
    expect(summaryCell(open, '2026-11-11', true, 'Done')).toBe('Done');
    expect(summaryCell(open, '2026-11-11', false, 'Taken')).toBe('Not taken');
  });

  it('shows No entry for a day inside the assignment with no log', () => {
    expect(summaryCell(open, '2026-11-11', undefined, 'Taken')).toBe('No entry');
  });

  it('shows a dash for a day outside the assignment, even if a log exists there', () => {
    const ended = { startsOn: '2026-11-10', endsOn: '2026-11-12' };
    expect(summaryCell(ended, '2026-11-13', true, 'Taken')).toBe('–');
    expect(summaryCell(ended, '2026-11-09', undefined, 'Done')).toBe('–');
  });
});
