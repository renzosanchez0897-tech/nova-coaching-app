import { describe, expect, it } from 'vitest';
import {
  csvCell,
  csvText,
  problemRows,
  problemsCsv,
  PROBLEM_HEADERS,
  SUMMARY_HEADERS,
  summaryCsv,
  summaryRows,
  type DbCount,
  type SavedReport,
} from '@/lib/import/report';

const SAVED: SavedReport = {
  version: 1,
  counts: {},
  clients: { new: 2, matched: 0 },
  matching: {} as SavedReport['matching'],
  exercisesCreated: [],
  skipped: [
    { file: 'body_metrics.csv', row: 7, code: 'bad_date', message: 'measured_on: must be a date.', clientExternalId: 'SC-002' },
    { file: 'check_ins.csv', row: 3, code: 'unknown_client', message: 'client_external_id: must match a client.' },
  ],
  photos: { uploaded: 1, failed: [{ path: 'media/a.jpg', reason: 'bad_type', attempts: 0, clientExternalId: 'SC-001' }] },
};

const COUNTS: DbCount[] = [
  { client_external_id: 'SC-002', client_name: 'Beta', data_table: 'clients', logged_action: 'created', row_count: 1 },
  { client_external_id: 'SC-001', client_name: 'Alpha', data_table: 'clients', logged_action: 'created', row_count: 1 },
  { client_external_id: 'SC-001', client_name: 'Alpha', data_table: 'imported_submissions', logged_action: 'created', row_count: '4' },
  { client_external_id: 'SC-001', client_name: 'Alpha', data_table: 'imported_submissions', logged_action: 'updated', row_count: 1 },
  { client_external_id: null, client_name: null, data_table: 'exercises', logged_action: 'created', row_count: 2 },
];

describe('csvCell', () => {
  it('leaves a plain value as it is, and quotes a value with a comma, a quote or a line break', () => {
    expect(csvCell('Alpha')).toBe('Alpha');
    expect(csvCell('Smith, Jo')).toBe('"Smith, Jo"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('stops a spreadsheet from running a formula, from a name or a message', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1 555')).toBe(`'+1 555`);
    expect(csvCell('-3')).toBe(`'-3`);
    expect(csvCell('@sum')).toBe(`'@sum`);
  });

  it('writes numbers as they are', () => {
    expect(csvCell(0)).toBe('0');
    expect(csvCell(12)).toBe('12');
  });
});

describe('csvText', () => {
  it('writes the header and each row, with CRLF line ends', () => {
    expect(csvText(['a', 'b'], [[1, 'x'], ['y', 2]])).toBe('a,b\r\n1,x\r\ny,2\r\n');
  });
});

describe('summaryRows', () => {
  it('gives one line per client and table, with created and updated from the database', () => {
    const rows = summaryRows(COUNTS, SAVED);
    expect(rows.find((row) => row.clientExternalId === 'SC-001' && row.table === 'imported_submissions')).toEqual({
      clientExternalId: 'SC-001',
      clientName: 'Alpha',
      table: 'imported_submissions',
      created: 4,
      updated: 1,
      skipped: 0,
      failed: 0,
    });
  });

  it('adds the skipped rows and the failed photos to their client', () => {
    const rows = summaryRows(COUNTS, SAVED);
    expect(rows.find((row) => row.clientExternalId === 'SC-002' && row.table === 'body_metrics')).toMatchObject({ skipped: 1, created: 0 });
    expect(rows.find((row) => row.clientExternalId === 'SC-001' && row.table === 'check_in_media')).toMatchObject({ failed: 1 });
  });

  it('keeps a skipped row with no client, and the library rows, with no client id', () => {
    const rows = summaryRows(COUNTS, SAVED);
    expect(rows.find((row) => row.clientExternalId === '' && row.table === 'check_ins')).toBeUndefined();
    expect(rows.find((row) => row.clientExternalId === '' && row.table === 'imported_submissions')).toMatchObject({ skipped: 1 });
    expect(rows.find((row) => row.clientExternalId === '' && row.table === 'exercises')).toMatchObject({ created: 2 });
  });

  it('lists the clients in order, and the rows with no client last', () => {
    const order = summaryRows(COUNTS, SAVED).map((row) => `${row.clientExternalId}|${row.table}`);
    expect(order.indexOf('SC-001|clients')).toBeLessThan(order.indexOf('SC-002|clients'));
    expect(order.at(-1)?.startsWith('|')).toBe(true);
  });
});

describe('the CSV files', () => {
  it('the summary has the summary headers and one line per row, with the data label', () => {
    const lines = summaryCsv(summaryRows(COUNTS, SAVED)).trimEnd().split('\r\n');
    expect(lines[0]).toBe(SUMMARY_HEADERS.join(','));
    expect(lines).toContain('SC-001,Alpha,Check-ins and intakes,4,1,0,0');
    expect(lines).toContain('SC-002,Beta,Clients,1,0,0,0');
    expect(lines).toContain('SC-002,Beta,Weight and measurements,0,0,1,0');
  });

  it('lists each skipped row and each failed photo, with the client where it has one', () => {
    const rows = problemRows(SAVED);
    expect(rows).toEqual([
      { kind: 'skipped', file: 'body_metrics.csv', row: '7', clientExternalId: 'SC-002', code: 'bad_date', message: 'measured_on: must be a date.' },
      { kind: 'skipped', file: 'check_ins.csv', row: '3', clientExternalId: '', code: 'unknown_client', message: 'client_external_id: must match a client.' },
      { kind: 'photo_failed', file: 'media/a.jpg', row: '', clientExternalId: 'SC-001', code: 'bad_type', message: '' },
    ]);
    const lines = problemsCsv(rows).trimEnd().split('\r\n');
    expect(lines[0]).toBe(PROBLEM_HEADERS.join(','));
    expect(lines).toHaveLength(4);
  });

  it('a report with nothing skipped has only the header and the client rows', () => {
    const clean: SavedReport = { ...SAVED, skipped: [], photos: { uploaded: 0, failed: [] } };
    expect(problemsCsv(problemRows(clean))).toBe(`${PROBLEM_HEADERS.join(',')}\r\n`);
  });
});
