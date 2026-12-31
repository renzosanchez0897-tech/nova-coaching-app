import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The sample import zip and the format document it follows. The zip is read with the system unzip command.
const ZIP = path.resolve(process.cwd(), 'public', 'templates', 'import-sample.zip');
const DOC = path.resolve(process.cwd(), '..', 'docs', 'IMPORT_FORMAT.md');

const REQUIRED_FILES = [
  'clients.csv',
  'body_metrics.csv',
  'check_ins.csv',
  'check_in_answers.csv',
  'check_in_media.csv',
  'intake_answers.csv',
  'exercises.csv',
  'supplements.csv',
  'programs.json',
  'nutrition_plans.json',
  'forms.json',
];
// The optional files of the sample are checked against the format document too.
const CSV_FILES = [
  ...REQUIRED_FILES.filter((name) => name.endsWith('.csv')),
  'supplement_assignments.csv',
  'habit_answers.csv',
  'coach_notes.csv',
];

const unzip = (args: string[]): string => execFileSync('unzip', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const entryNames = (): string[] => unzip(['-Z1', ZIP]).split('\n').filter((name) => name !== '');
const readEntry = (name: string): string => unzip(['-p', ZIP, name]);

// A quote-aware CSV reader, with the same rules as the format document.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// The column names listed in the table under "### <file>" in IMPORT_FORMAT.md, in order.
function documentedColumns(doc: string, file: string): string[] {
  const lines = doc.split('\n');
  // The heading is the file name, with an optional note after it, such as "(optional)".
  const start = lines.findIndex((line) => line.trim() === `### ${file}` || line.trim().startsWith(`### ${file} `));
  if (start < 0) throw new Error(`IMPORT_FORMAT.md has no section "### ${file}"`);
  const columns: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ') || line.startsWith('### ')) break;
    if (!line.startsWith('|')) continue;
    const first = (line.split('|')[1] ?? '').trim().replace(/`/g, '');
    if (first === '' || first === 'Column' || /^-+$/.test(first)) continue;
    columns.push(first);
  }
  return columns;
}

describe('the sample import zip', () => {
  it('contains every required file, and a media folder with photos', () => {
    const names = entryNames();
    for (const file of REQUIRED_FILES) {
      expect(names, file).toContain(file);
    }
    expect(names.some((name) => name.startsWith('media/'))).toBe(true);
  });

  it('has a header row in each CSV that matches the columns documented in IMPORT_FORMAT.md, in the same order', () => {
    const doc = readFileSync(DOC, 'utf8');
    for (const file of CSV_FILES) {
      const header = parseCsv(readEntry(file))[0];
      expect(header, file).toEqual(documentedColumns(doc, file));
    }
  });

  it('has the same number of cells in every row as in the header, and an external_id that is set and unique in each CSV', () => {
    for (const file of CSV_FILES) {
      const [header, ...rows] = parseCsv(readEntry(file));
      rows.forEach((row, index) => {
        expect(row.length, `${file} row ${index + 2}`).toBe(header.length);
      });
      const external = header.indexOf('external_id');
      const ids = rows.map((row) => row[external]);
      expect(ids.every((id) => id !== ''), `${file} external_id`).toBe(true);
      expect(new Set(ids).size, `${file} external_id unique`).toBe(ids.length);
    }
  });

  it('has JSON files that parse, each with its top-level list', () => {
    expect(Array.isArray(JSON.parse(readEntry('forms.json')).forms)).toBe(true);
    expect(Array.isArray(JSON.parse(readEntry('programs.json')).programs)).toBe(true);
    expect(Array.isArray(JSON.parse(readEntry('nutrition_plans.json')).plans)).toBe(true);
  });

  it('points every check_in_media path at a file in media/', () => {
    const names = entryNames();
    const [header, ...rows] = parseCsv(readEntry('check_in_media.csv'));
    const pathColumn = header.indexOf('path');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const relative = row[pathColumn];
      expect(relative.startsWith('/') || relative.includes('..'), relative).toBe(false);
      expect(names, relative).toContain(`media/${relative}`);
    }
  });

  it('has references that resolve: client, check-in, exercise and form ids all point at rows that exist', () => {
    // The external_id column of a CSV file, as a list.
    const idsIn = (file: string): string[] => {
      const [header, ...rows] = parseCsv(readEntry(file));
      return rows.map((row) => row[header.indexOf('external_id')]);
    };
    // The value of one column, for every data row of a CSV file.
    const column = (file: string, name: string): string[] => {
      const [header, ...rows] = parseCsv(readEntry(file));
      return rows.map((row) => row[header.indexOf(name)]);
    };
    const clientIds = idsIn('clients.csv');
    const checkInIds = idsIn('check_ins.csv');
    const exerciseIds = idsIn('exercises.csv');
    const formIds: string[] = JSON.parse(readEntry('forms.json')).forms.map((form: { external_id: string }) => form.external_id);
    const programs: { client_external_id: string; weeks: { days: { exercises: { exercise_external_id?: string }[] }[] }[] }[] =
      JSON.parse(readEntry('programs.json')).programs;
    const plans: { client_external_id: string }[] = JSON.parse(readEntry('nutrition_plans.json')).plans;

    const clientRefs = [
      ...column('body_metrics.csv', 'client_external_id'),
      ...column('check_ins.csv', 'client_external_id'),
      ...column('intake_answers.csv', 'client_external_id'),
      ...programs.map((program) => program.client_external_id),
      ...plans.map((plan) => plan.client_external_id),
    ];
    for (const id of clientRefs) expect(clientIds, `client ${id}`).toContain(id);

    for (const id of [...column('check_in_answers.csv', 'check_in_external_id'), ...column('check_in_media.csv', 'check_in_external_id')]) {
      expect(checkInIds, `check-in ${id}`).toContain(id);
    }

    for (const formId of column('check_ins.csv', 'form_external_id')) {
      if (formId !== '') expect(formIds, `form ${formId}`).toContain(formId);
    }

    for (const program of programs) {
      for (const week of program.weeks) {
        for (const day of week.days) {
          for (const exercise of day.exercises) {
            if (exercise.exercise_external_id !== undefined) {
              expect(exerciseIds, `exercise ${exercise.exercise_external_id}`).toContain(exercise.exercise_external_id);
            }
          }
        }
      }
    }
  });
});
