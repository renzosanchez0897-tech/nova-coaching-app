import { describe, expect, it } from 'vitest';
import {
  birthDateCheck,
  parseDate,
  parseEmail,
  parseGrams,
  parseMeasurement,
  parseTimeZone,
  parseUtcTimestamp,
  parseWholeNumber,
  sniffPhoto,
  toCanonical,
} from '@/lib/import/values';

describe('units: pounds to kilograms, inches to centimetres, rounded to two decimals', () => {
  it('181.2 lb is 82.19 kg, and 176 lb is 79.83 kg', () => {
    expect(toCanonical('weight', 181.2, 'lb')).toBe(82.19);
    expect(parseMeasurement('weight', '176', 'lb')).toEqual({ ok: true, value: { original: 176, unit: 'lb', canonical: 79.83 } });
  });

  it('41.5 in is 105.41 cm, and kilograms and centimetres are kept as they are', () => {
    expect(toCanonical('hips', 41.5, 'in')).toBe(105.41);
    expect(toCanonical('weight', 80.5, 'kg')).toBe(80.5);
    expect(toCanonical('waist', 84, 'cm')).toBe(84);
  });

  it('refuses a unit that does not fit the metric, a value of 0 or less, and a value outside the range', () => {
    expect(parseMeasurement('body_fat', '20', 'lb')).toEqual({ ok: false, code: 'bad_unit' });
    expect(parseMeasurement('weight', '0', 'kg')).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseMeasurement('weight', '600', 'kg')).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseMeasurement('weight', '10', 'kg')).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseMeasurement('body_fat', '75', '%')).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseMeasurement('waist', 'abc', 'cm')).toEqual({ ok: false, code: 'bad_number' });
  });
});

describe('dates, timestamps and time zones', () => {
  it('accepts a real calendar date only, in ISO form', () => {
    expect(parseDate('2026-09-07')).toEqual({ ok: true, value: '2026-09-07' });
    expect(parseDate('2026-02-30')).toEqual({ ok: false, code: 'bad_date' });
    expect(parseDate('07/09/2026')).toEqual({ ok: false, code: 'bad_date' });
  });

  it('accepts a timestamp only in UTC with Z, and refuses a local offset', () => {
    expect(parseUtcTimestamp('2026-09-07T18:30:00Z')).toEqual({ ok: true, value: '2026-09-07T18:30:00Z' });
    expect(parseUtcTimestamp('2026-09-07T18:30:00+01:00')).toEqual({ ok: false, code: 'bad_timestamp' });
    expect(parseUtcTimestamp('')).toEqual({ ok: true, value: null });
  });

  it('accepts an IANA time zone name, and refuses an abbreviation or a made-up name', () => {
    expect(parseTimeZone('Europe/London')).toEqual({ ok: true, value: 'Europe/London' });
    expect(parseTimeZone('America/New_York')).toEqual({ ok: true, value: 'America/New_York' });
    expect(parseTimeZone('BST')).toEqual({ ok: false, code: 'bad_timezone' });
    expect(parseTimeZone('Mars/Olympus')).toEqual({ ok: false, code: 'bad_timezone' });
  });
});

describe('the age rule: 18 or over, with a one-case exception on the batch list', () => {
  it('refuses a client under 18, and accepts one who is 18 on that day', () => {
    expect(birthDateCheck('2015-03-03', '2026-11-19')).toBe('under_minimum');
    expect(birthDateCheck('2008-11-19', '2026-11-19')).toBe('ok');
    expect(birthDateCheck('2008-11-20', '2026-11-19')).toBe('under_minimum');
    expect(birthDateCheck('2030-01-01', '2026-11-19')).toBe('future');
    expect(birthDateCheck(null, '2026-11-19')).toBe('missing');
  });
});

describe('numbers, emails, grams and photos', () => {
  it('parses whole numbers within a range, and grams above 0 up to 5000', () => {
    expect(parseWholeNumber('7', 1, 20)).toEqual({ ok: true, value: 7 });
    expect(parseWholeNumber('21', 1, 20)).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseGrams('200')).toEqual({ ok: true, value: 200 });
    expect(parseGrams('0')).toEqual({ ok: false, code: 'out_of_range' });
    expect(parseGrams('5001')).toEqual({ ok: false, code: 'out_of_range' });
  });

  it('checks an email shape, and blank is not an error', () => {
    expect(parseEmail('ana@example.test')).toEqual({ ok: true, value: 'ana@example.test' });
    expect(parseEmail('not-an-email')).toEqual({ ok: false, code: 'bad_email' });
    expect(parseEmail('')).toEqual({ ok: true, value: null });
  });

  it('tells a PNG, a JPEG and a WebP from anything else by their first bytes', () => {
    expect(sniffPhoto(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffPhoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffPhoto(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(sniffPhoto(new TextEncoder().encode('GIF89a'))).toBeNull();
  });
});
