import { describe, expect, it } from 'vitest';
import { checkLabUpload, labPathOwned, planLabPath, sniffLab } from '@/lib/lab-uploads';

const TODAY = '2026-12-08';
const base = { title: 'Blood test, March', takenOn: '2026-11-30', mime: 'application/pdf', size: 2048 };

describe('checkLabUpload', () => {
  it('accepts a PDF with a name, a date taken and a size in range', () => {
    const checked = checkLabUpload(base, TODAY);
    expect(checked).toEqual({ ok: true, value: { title: 'Blood test, March', takenOn: '2026-11-30', mime: 'application/pdf', size: 2048 } });
  });

  it('trims the name and accepts JPEG and PNG', () => {
    expect(checkLabUpload({ ...base, title: '  Panel  ', mime: 'image/jpeg' }, TODAY)).toMatchObject({ ok: true, value: { title: 'Panel' } });
    expect(checkLabUpload({ ...base, mime: 'image/png' }, TODAY).ok).toBe(true);
  });

  it('refuses a blank name and a name over 120 characters', () => {
    expect(checkLabUpload({ ...base, title: '   ' }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, title: 'x'.repeat(121) }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, title: 'x'.repeat(120) }, TODAY).ok).toBe(true);
  });

  it('refuses a date that is not a date', () => {
    expect(checkLabUpload({ ...base, takenOn: '30/11/2026' }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, takenOn: '' }, TODAY).ok).toBe(false);
  });

  it('allows a date one day ahead (time zones) and refuses two days ahead', () => {
    expect(checkLabUpload({ ...base, takenOn: '2026-12-09' }, TODAY).ok).toBe(true);
    expect(checkLabUpload({ ...base, takenOn: '2026-12-10' }, TODAY).ok).toBe(false);
  });

  it('refuses a type other than PDF, JPEG or PNG', () => {
    expect(checkLabUpload({ ...base, mime: 'text/plain' }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, mime: 'image/gif' }, TODAY).ok).toBe(false);
  });

  it('refuses an empty file, a file over 15 MB, and a size that is not a whole number', () => {
    expect(checkLabUpload({ ...base, size: 0 }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, size: 15 * 1024 * 1024 }, TODAY).ok).toBe(true);
    expect(checkLabUpload({ ...base, size: 15 * 1024 * 1024 + 1 }, TODAY).ok).toBe(false);
    expect(checkLabUpload({ ...base, size: 10.5 }, TODAY).ok).toBe(false);
  });
});

describe('planLabPath', () => {
  it('puts the file under the account and the client, with a random name and the right extension', () => {
    expect(planLabPath('acc', 'cli', 'application/pdf', () => 'id-1')).toBe('acc/cli/id-1.pdf');
    expect(planLabPath('acc', 'cli', 'image/jpeg', () => 'id-2')).toBe('acc/cli/id-2.jpg');
    expect(planLabPath('acc', 'cli', 'image/png', () => 'id-3')).toBe('acc/cli/id-3.png');
  });

  it('uses a random id by default, so no client file name reaches storage', () => {
    const first = planLabPath('acc', 'cli', 'application/pdf');
    const second = planLabPath('acc', 'cli', 'application/pdf');
    expect(first).toMatch(/^acc\/cli\/[0-9a-f-]{36}\.pdf$/);
    expect(first).not.toBe(second);
  });
});

describe('labPathOwned', () => {
  it('accepts a path under this account and this client', () => {
    expect(labPathOwned('acc/cli/id-1.pdf', 'acc', 'cli')).toBe(true);
  });

  it('refuses a path in another client’s or another account’s folder', () => {
    expect(labPathOwned('acc/other/id-1.pdf', 'acc', 'cli')).toBe(false);
    expect(labPathOwned('other/cli/id-1.pdf', 'acc', 'cli')).toBe(false);
    expect(labPathOwned('acc/cli2/id-1.pdf', 'acc', 'cli')).toBe(false);
  });

  it('refuses a path that climbs out of the folder or has an empty segment', () => {
    expect(labPathOwned('acc/cli/../other/id.pdf', 'acc', 'cli')).toBe(false);
    expect(labPathOwned('acc/cli//id.pdf', 'acc', 'cli')).toBe(false);
  });

  it('refuses a path over 300 characters', () => {
    expect(labPathOwned(`acc/cli/${'a'.repeat(300)}.pdf`, 'acc', 'cli')).toBe(false);
  });
});

describe('sniffLab', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);

  it('recognises a PDF by its %PDF- header', () => {
    expect(sniffLab(new TextEncoder().encode('%PDF-1.7\n'))).toBe('application/pdf');
  });

  it('recognises a JPEG by its first three bytes', () => {
    expect(sniffLab(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
  });

  it('recognises a PNG by its eight-byte signature', () => {
    expect(sniffLab(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
  });

  it('returns null for anything else, including a file too short to tell', () => {
    expect(sniffLab(new TextEncoder().encode('hello world'))).toBeNull();
    expect(sniffLab(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull();
    expect(sniffLab(new Uint8Array(0))).toBeNull();
  });
});
