import { describe, expect, it } from 'vitest';
import { canDeleteForm } from '@/lib/forms';

describe('deleting a form', () => {
  it('lets the coach delete a form they made', () => {
    expect(canDeleteForm(null)).toBe(true);
    expect(canDeleteForm(undefined)).toBe(true);
    expect(canDeleteForm('')).toBe(true);
  });

  it('never deletes the default forms the app relies on', () => {
    expect(canDeleteForm('weekly_check_in')).toBe(false);
    expect(canDeleteForm('daily_log')).toBe(false);
    expect(canDeleteForm('client_intake')).toBe(false);
  });
});
