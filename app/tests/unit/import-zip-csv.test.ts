import { describe, expect, it } from 'vitest';
import { crc32, isSafeEntryName, readZip, ZipReadError } from '@/lib/import/zip';
import { decodeUtf8, parseCsvText, readCsv } from '@/lib/import/csv';
import { writeZip } from '../import/zip-writer';

const enc = (text: string) => new TextEncoder().encode(text);

describe('readZip: reads stored zips, keeps a bad entry as unreadable, refuses a damaged zip', () => {
  it('reads every file back, byte for byte', () => {
    const zip = writeZip({ 'clients.csv': 'a,b\n1,2\n', 'media/x.bin': new Uint8Array([0, 1, 2, 255]) });
    const { files, unreadable } = readZip(zip);
    expect(new TextDecoder().decode(files.get('clients.csv'))).toBe('a,b\n1,2\n');
    expect(Array.from(files.get('media/x.bin') ?? [])).toEqual([0, 1, 2, 255]);
    expect(unreadable.size).toBe(0);
  });

  it('keeps an entry with a bad CRC as unreadable, and reads the others', () => {
    const zip = writeZip({ 'good.csv': 'x\n', 'bad.csv': 'y\n' });
    const copy = new Uint8Array(zip);
    // Flip one byte of the stored data of bad.csv (its local header is 30 bytes + the name, then the data).
    const index = Buffer.from(copy).indexOf(Buffer.from('y\n'));
    copy[index] = 0x7a;
    const { files, unreadable } = readZip(copy);
    expect(files.has('good.csv')).toBe(true);
    expect(unreadable.get('bad.csv')).toBe('bad_crc');
  });

  it('refuses something that is not a zip, and a path that tries to leave the folder', () => {
    expect(() => readZip(enc('not a zip at all, just text'))).toThrow(ZipReadError);
    expect(isSafeEntryName('media/photos/a.png')).toBe(true);
    expect(isSafeEntryName('../evil.csv')).toBe(false);
    expect(isSafeEntryName('/abs.csv')).toBe(false);
    expect(() => readZip(writeZip({ '../evil.csv': 'x' }))).toThrow(ZipReadError);
  });

  it('computes the standard CRC-32 of a known string', () => {
    expect(crc32(enc('123456789'))).toBe(0xcbf43926);
  });
});

describe('readCsv: UTF-8, a header row, quotes, a byte-order mark, and a missing required column refuses the file', () => {
  it('splits quoted cells that hold commas and doubled quotes', () => {
    expect(parseCsvText('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });

  it('removes a leading byte-order mark that Excel adds', () => {
    expect(decodeUtf8(enc('﻿name\nAna\n'))).toBe('name\nAna\n');
  });

  it('refuses bytes that are not UTF-8', () => {
    const result = readCsv(new Uint8Array([0xff, 0xfe, 0x00]), 'clients.csv', { required: ['external_id'], known: ['external_id'] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('not_utf8');
  });

  it('refuses a file with no required column, and names the column but not any value', () => {
    const result = readCsv(enc('name\nSecret Person\n'), 'clients.csv', { required: ['external_id', 'name'], known: ['external_id', 'name'] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('missing_column');
      expect(result.message).toContain('external_id');
      expect(result.message).not.toContain('Secret Person');
    }
  });

  it('reports an unknown column, and a row with the wrong number of cells', () => {
    const result = readCsv(enc('external_id,name,extra\nA,Ann,1\nB,Bob\n'), 'clients.csv', { required: ['external_id', 'name'], known: ['external_id', 'name'] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.table.unknownColumns).toEqual(['extra']);
      expect(result.table.records.map((record) => record.row)).toEqual([2]);
      expect(result.table.badWidthRows).toEqual([3]);
    }
  });
});
