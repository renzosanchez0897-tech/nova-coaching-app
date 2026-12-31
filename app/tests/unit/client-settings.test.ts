import { describe, expect, it } from 'vitest';
import {
  bodyForDisplay,
  distanceForDisplay,
  inLeague,
  isConsentPurpose,
  isPrivacyRequestKind,
  isReminderValue,
  reminderSlots,
  temperatureForDisplay,
  weightForDisplay,
} from '@/lib/client-settings';

// Build phase C1: units change what is shown, never what is stored. The stored values are kg, cm, °C and km.

describe('units for display', () => {
  it('shows kilograms in pounds, and leaves kilograms as they are', () => {
    expect(weightForDisplay(100, 'lb')).toBe(220.5);
    expect(weightForDisplay(100, 'kg')).toBe(100);
  });

  it('shows centimetres in inches', () => {
    expect(bodyForDisplay(2.54, 'in')).toBe(1);
    expect(bodyForDisplay(180, 'cm')).toBe(180);
  });

  it('shows Celsius in Fahrenheit', () => {
    expect(temperatureForDisplay(100, 'f')).toBe(212);
    expect(temperatureForDisplay(0, 'f')).toBe(32);
    expect(temperatureForDisplay(37, 'c')).toBe(37);
  });

  it('shows kilometres in miles', () => {
    expect(distanceForDisplay(1.609344, 'mi')).toBe(1);
    expect(distanceForDisplay(5, 'km')).toBe(5);
  });
});

describe('the daily log reminder', () => {
  it('accepts the two choices and a time on a 15-minute slot', () => {
    expect(isReminderValue('follow_coach')).toBe(true);
    expect(isReminderValue('none')).toBe(true);
    expect(isReminderValue('07:15')).toBe(true);
    expect(isReminderValue('23:45')).toBe(true);
  });

  it('refuses any other time', () => {
    expect(isReminderValue('07:10')).toBe(false);
    expect(isReminderValue('24:00')).toBe(false);
    expect(isReminderValue('7:00')).toBe(false);
    expect(isReminderValue('')).toBe(false);
  });

  it('lists all 96 slots of the day', () => {
    const slots = reminderSlots();
    expect(slots).toHaveLength(96);
    expect(slots[0]).toBe('00:00');
    expect(slots[95]).toBe('23:45');
  });
});

describe('the league', () => {
  const today = '2026-11-23';

  it('includes an adult who has not opted out', () => {
    expect(inLeague('1990-05-01', false, today)).toBe(true);
  });

  it('leaves out an adult who has opted out', () => {
    expect(inLeague('1990-05-01', true, today)).toBe(false);
  });

  it('never includes a minor, whatever the opt-out says', () => {
    expect(inLeague('2012-01-01', false, today)).toBe(false);
  });

  it('never includes a client with no birth date on record', () => {
    expect(inLeague(null, false, today)).toBe(false);
  });
});

describe('purposes and request kinds', () => {
  it('knows the five purposes and nothing else', () => {
    expect(isConsentPurpose('ai')).toBe(true);
    expect(isConsentPurpose('sharing')).toBe(true);
    expect(isConsentPurpose('wellness')).toBe(false);
    expect(isConsentPurpose('ads')).toBe(false);
  });

  it('knows the five request kinds', () => {
    expect(isPrivacyRequestKind('deletion')).toBe(true);
    expect(isPrivacyRequestKind('sell')).toBe(false);
  });
});
