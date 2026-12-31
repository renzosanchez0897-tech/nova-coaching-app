import { describe, expect, it } from 'vitest';
import { isAllowedCheckInWeek } from '@/lib/checkin-date';

// 2026-12-07 is a Monday, 2026-12-13 a Sunday, 2026-12-14 the next Monday.
describe('which check-in weeks can be sent', () => {
  it('allows this week and the weeks before it', () => {
    expect(isAllowedCheckInWeek('2026-12-07', '2026-12-07')).toBe(true);
    expect(isAllowedCheckInWeek('2026-11-30', '2026-12-07')).toBe(true);
  });

  it('allows the next Monday when a device is a day ahead of the server', () => {
    expect(isAllowedCheckInWeek('2026-12-14', '2026-12-13')).toBe(true);
  });

  it('refuses a week that starts after tomorrow', () => {
    expect(isAllowedCheckInWeek('2026-12-14', '2026-12-07')).toBe(false);
    expect(isAllowedCheckInWeek('2026-12-21', '2026-12-13')).toBe(false);
  });
});
