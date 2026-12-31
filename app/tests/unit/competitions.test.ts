import { describe, expect, it } from 'vitest';
import { GRADE_MAX, LOCATION_MAX, NAME_MAX, RESULT_MAX, validateCompetition, validateGrade } from '@/lib/competitions';

const valid = { name: 'Open meet', eventDate: '2026-12-10', location: 'Lima' };

describe('validateCompetition', () => {
  it('accepts a name and a date, and a blank place becomes null', () => {
    const result = validateCompetition({ ...valid, location: '' });
    expect(result).toEqual({ ok: true, value: { name: 'Open meet', eventDate: '2026-12-10', location: null } });
  });

  it('keeps the place when one is typed', () => {
    const result = validateCompetition(valid);
    expect(result).toEqual({ ok: true, value: { name: 'Open meet', eventDate: '2026-12-10', location: 'Lima' } });
  });

  it('refuses a blank or long name, a bad date and a long place', () => {
    expect(validateCompetition({ ...valid, name: '' })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    expect(validateCompetition({ ...valid, name: 'x'.repeat(NAME_MAX + 1) })).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
    expect(validateCompetition({ ...valid, eventDate: '2026-02-30' })).toMatchObject({ ok: false, errors: { eventDate: expect.any(String) } });
    expect(validateCompetition({ ...valid, eventDate: '' })).toMatchObject({ ok: false, errors: { eventDate: expect.any(String) } });
    expect(validateCompetition({ ...valid, location: 'x'.repeat(LOCATION_MAX + 1) })).toMatchObject({
      ok: false,
      errors: { location: expect.any(String) },
    });
  });
});

describe('validateGrade', () => {
  it('a blank grade and result mean not graded yet', () => {
    expect(validateGrade({ result: '', grade: '' })).toEqual({ ok: true, value: { result: null, grade: null } });
  });

  it('keeps a result and a whole-number grade from 1 to 10', () => {
    expect(validateGrade({ result: '2nd', grade: '8' })).toEqual({ ok: true, value: { result: '2nd', grade: 8 } });
    expect(validateGrade({ result: '', grade: '1' })).toEqual({ ok: true, value: { result: null, grade: 1 } });
    expect(validateGrade({ result: '', grade: String(GRADE_MAX) })).toEqual({ ok: true, value: { result: null, grade: GRADE_MAX } });
  });

  it('refuses a grade outside 1 to 10, or one that is not a whole number', () => {
    for (const grade of ['0', '11', '7.5', '-2', 'eight']) {
      expect(validateGrade({ result: '', grade })).toMatchObject({ ok: false, errors: { grade: expect.any(String) } });
    }
  });

  it('refuses a result that is too long', () => {
    expect(validateGrade({ result: 'x'.repeat(RESULT_MAX + 1), grade: '' })).toMatchObject({
      ok: false,
      errors: { result: expect.any(String) },
    });
  });
});
