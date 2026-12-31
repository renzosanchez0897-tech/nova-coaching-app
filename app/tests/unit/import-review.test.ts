import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildImportPlan } from '@/lib/import/plan';
import { reviewProblems, summarizePlan } from '@/lib/import/review';
import type { ImportReader } from '@/lib/import/types';
import { readZip } from '@/lib/import/zip';
import { writeZip } from '../import/zip-writer';

// The review rules, on plans built from the sample with a fake reader (no database).

const SAMPLE = readZip(new Uint8Array(readFileSync(path.resolve(process.cwd(), 'public/templates/import-sample.zip')))).files;
const TEMPLATES = path.resolve(process.cwd(), 'templates', 'import-sample');
const TODAY = '2026-11-19';

const empty: ImportReader = {
  clients: async () => [],
  exerciseNames: async () => [],
  forms: async () => [],
  foods: async () => [],
  supplements: async () => [],
  habitAnswers: async () => [],
  coachNotes: async () => [],
  foodAliases: async () => [],
};

function zipWith(clients: string) {
  const files: Record<string, Uint8Array | string> = Object.fromEntries(SAMPLE);
  files['clients.csv'] = clients;
  return writeZip(files);
}

const MINOR = `${readFileSync(path.join(TEMPLATES, 'clients.csv'), 'utf8').trim()}\nSC-010,Minor Brother,minor.one@example.test,,2015-03-03,male,,,,kg,,,,\n`;

describe('under 18: refused until its box is ticked, and only that row', () => {
  it('an under-18 row is flagged, not imported by default, and imported once its external_id is ticked', async () => {
    const zip = zipWith(MINOR);
    const untick = await buildImportPlan({ zip, source: 'review-2026', today: TODAY, reader: empty, allowUnder18ExternalIds: [] });
    const summaryUntick = summarizePlan(untick);
    expect(summaryUntick.under18).toEqual([{ row: 5, externalId: 'SC-010', allowed: false }]);
    expect(untick.payload.clients.map((client) => client.external_id)).not.toContain('SC-010');

    const tick = await buildImportPlan({ zip, source: 'review-2026', today: TODAY, reader: empty, allowUnder18ExternalIds: ['SC-010'] });
    expect(summarizePlan(tick).under18).toEqual([{ row: 5, externalId: 'SC-010', allowed: true }]);
    expect(tick.payload.clients.map((client) => client.external_id)).toContain('SC-010');
  });

  it('a row that is not flagged under 18 cannot be ticked through the review', async () => {
    const summary = summarizePlan(await buildImportPlan({ zip: zipWith(MINOR), source: 'review-2026', today: TODAY, reader: empty }));
    const problems = reviewProblems(summary, { allowed: ['SC-001'], consentTicked: true });
    expect(problems).toContain('Only a client flagged under 18 can be ticked here.');
  });
});

describe('conflicts: reported, and cannot be ticked through', () => {
  it('a conflicting email is listed as a conflict, and ticking it is refused in the review', async () => {
    const existing: ImportReader = {
      ...empty,
      clients: async () => [{ id: 'existing-1', import_source: null, external_id: null, email: 'sample.a@example.test', status: 'invited' }],
    };
    const summary = summarizePlan(await buildImportPlan({ zip: writeZip(Object.fromEntries(SAMPLE)), source: 'review-2026', today: TODAY, reader: existing }));
    expect(summary.conflicts).toEqual([{ row: 2, externalId: 'SC-001' }]);
    const problems = reviewProblems(summary, { allowed: ['SC-001'], consentTicked: true });
    expect(problems.some((problem) => problem.startsWith('A conflict cannot be imported'))).toBe(true);
  });
});

describe('the confirm rule and the file rules', () => {
  it('the run needs the consent box ticked', async () => {
    const summary = summarizePlan(await buildImportPlan({ zip: writeZip(Object.fromEntries(SAMPLE)), source: 'review-2026', today: TODAY, reader: empty }));
    expect(reviewProblems(summary, { allowed: [], consentTicked: false })).toContain('Tick the box that confirms the consent before the import runs.');
    expect(reviewProblems(summary, { allowed: [], consentTicked: true })).toEqual([]);
  });

  it('a file that cannot be read stops the run, and the summary says why', async () => {
    const summary = summarizePlan(await buildImportPlan({ zip: new TextEncoder().encode('not a zip'), source: 'review-2026', today: TODAY, reader: empty }));
    expect(summary.canApply).toBe(false);
    expect(reviewProblems(summary, { allowed: [], consentTicked: true })).toContain('The file has problems. Fix them and check it again.');
  });

  it('the sample, reviewed with nothing ticked, has no blocking problems', async () => {
    const library: ImportReader = { ...empty, exerciseNames: async () => ['Romanian deadlift'] };
    const summary = summarizePlan(await buildImportPlan({ zip: writeZip(Object.fromEntries(SAMPLE)), source: 'review-2026', today: TODAY, reader: library }));
    expect(reviewProblems(summary, { allowed: [], consentTicked: true })).toEqual([]);
    expect(summary.missingExercises.map((item) => item.name).sort()).toEqual(['Bench press', 'Goblet squat', 'Sample unassigned lift', 'Seated row']);
    expect(summary.missingExercises).toEqual(expect.arrayContaining([
      { name: 'Sample unassigned lift', muscle_group: 'Unassigned' },
      { name: 'Bench press', muscle_group: 'Chest' },
    ]));
    expect(summary.counts.supplements.ready).toBe(2);
    expect(summary.unsupported).toEqual([]);
  });
});
