import { describe, expect, it } from 'vitest';
import { ageOn, birthDateProblem, birthdayInYear, isAdult } from '@/lib/age';

describe('isAdult (18 or over, decision 4)', () => {
  it('refuses a client who is 17 years and 364 days old', () => {
    // Born 2008-11-12. On 2026-11-11 they are 17 and their 18th birthday is tomorrow.
    expect(ageOn('2008-11-12', '2026-11-11')).toBe(17);
    expect(isAdult('2008-11-12', '2026-11-11')).toBe(false);
  });

  it('accepts a client on the day of their 18th birthday', () => {
    expect(ageOn('2008-11-11', '2026-11-11')).toBe(18);
    expect(isAdult('2008-11-11', '2026-11-11')).toBe(true);
  });

  it('accepts a client who is well over 18', () => {
    expect(isAdult('1990-05-01', '2026-11-11')).toBe(true);
  });

  it('refuses a future birth date', () => {
    expect(isAdult('2026-11-12', '2026-11-11')).toBe(false);
    expect(birthDateProblem('2026-11-12', '2026-11-11')).toBe('future');
  });

  it('refuses a missing birth date', () => {
    expect(isAdult(null, '2026-11-11')).toBe(false);
    expect(isAdult(undefined, '2026-11-11')).toBe(false);
    expect(isAdult('', '2026-11-11')).toBe(false);
    expect(birthDateProblem('', '2026-11-11')).toBe('missing');
  });

  it('refuses a value that is not a real ISO date', () => {
    expect(isAdult('11/11/2008', '2026-11-11')).toBe(false);
    expect(isAdult('2008-02-30', '2026-11-11')).toBe(false);
    expect(birthDateProblem('2008-02-30', '2026-11-11')).toBe('invalid');
  });

  it('reports under_minimum for a client under 18', () => {
    expect(birthDateProblem('2008-11-12', '2026-11-11')).toBe('under_minimum');
  });

  it('accepts a different minimum age when one is given', () => {
    expect(isAdult('2010-01-01', '2026-01-01', 16)).toBe(true);
    expect(isAdult('2010-01-01', '2026-01-01')).toBe(false);
  });
});

describe('29 February birthdays', () => {
  it('counts a person born on 29 February as 17 on 28 February of a non-leap year', () => {
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(isAdult('2008-02-29', '2026-02-28')).toBe(false);
  });

  it('counts them as 18 from 1 March of a non-leap year', () => {
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
    expect(isAdult('2008-02-29', '2026-03-01')).toBe(true);
  });

  it('keeps 29 February as the birthday in a leap year', () => {
    expect(birthdayInYear('2008-02-29', 2028)).toBe('2028-02-29');
    expect(ageOn('2008-02-29', '2028-02-28')).toBe(19);
    expect(ageOn('2008-02-29', '2028-02-29')).toBe(20);
  });

  it('uses 1 March for the 18th birthday in every year where the birthday is in a non-leap year', () => {
    expect(birthdayInYear('2004-02-29', 2022)).toBe('2022-03-01');
    expect(isAdult('2004-02-29', '2022-02-28')).toBe(false);
    expect(isAdult('2004-02-29', '2022-03-01')).toBe(true);
  });
});
