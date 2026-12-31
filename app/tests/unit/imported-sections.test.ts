import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ImportedSections, type ImportedSectionsProps } from '@/app/coach/clients/[id]/imported-sections';
import { EMPTY_STATES } from '@/lib/imported-history';
import { readSection, SECTION_UNAVAILABLE } from '@/lib/section-read';

// Invented fixtures only. The section markup is rendered on the server, the way the coach page renders it.
const WELLNESS_LINE = 'Educational wellness tool, not medical advice.';

const allPresent: ImportedSectionsProps = {
  profile: {
    birth_date: null,
    needs_dob: true,
    start_date: '2026-01-05',
    package: 'Sample package',
    goal: null,
    unit_pref: 'lb',
    timezone: null,
  },
  weight: { unit: 'lb', series: [{ measuredOn: '2026-01-05', value: 176.4 }] },
  checkIns: [],
  intakes: [],
  answers: new Map(),
  programs: [],
  mealPlans: [],
  workouts: [],
  clientId: 'client-fixture',
  canUsePlans: false,
  checkInPhotos: null,
  canUploadPhotos: false,
};

function countOf(html: string, text: string): number {
  return html.split(text).length - 1;
}

describe('ImportedSections with a failed read', () => {
  it('shows the notice for each section whose read failed and still renders the rest', () => {
    const html = renderToStaticMarkup(
      createElement(ImportedSections, { ...allPresent, profile: null, weight: null, checkIns: null }),
    );
    expect(countOf(html, SECTION_UNAVAILABLE)).toBe(3);
    // The sections that did not fail still show their own content.
    expect(html).toContain(EMPTY_STATES.intake);
    expect(html).toContain(EMPTY_STATES.programs);
    expect(html).toContain(EMPTY_STATES.mealPlans);
    expect(html).toContain(EMPTY_STATES.workouts);
  });

  it('keeps every section heading and its wellness line, even when every read failed', () => {
    const html = renderToStaticMarkup(
      createElement(ImportedSections, {
        ...allPresent,
        profile: null,
        weight: null,
        checkIns: null,
        intakes: null,
        programs: null,
        mealPlans: null,
        workouts: null,
      }),
    );
    expect(countOf(html, SECTION_UNAVAILABLE)).toBe(7);
    expect(countOf(html, WELLNESS_LINE)).toBe(7);
    for (const title of [
      'Imported profile',
      'Imported weight',
      'Imported check-ins',
      'Imported intake',
      'Imported programs',
      'Imported meal plans',
      'Imported workout history',
    ]) {
      expect(html).toContain(title);
    }
  });

  it('turns a missing column into the notice rather than a throw', () => {
    // The profile query selects a column the hosted database does not have yet. Its read fails, and the section shows the notice.
    const profileRead = readSection<NonNullable<ImportedSectionsProps['profile']>>({
      data: null,
      error: { code: '42703', message: 'column "needs_dob" does not exist' },
    });
    const profile = profileRead.ok ? (profileRead.rows[0] ?? null) : null;

    let html = '';
    expect(() => {
      html = renderToStaticMarkup(createElement(ImportedSections, { ...allPresent, profile }));
    }).not.toThrow();
    expect(countOf(html, SECTION_UNAVAILABLE)).toBe(1);
    expect(html).toContain('Imported weight');
    expect(html).not.toContain('Date of birth');
  });

  it('shows the weight in the client unit when the weight read succeeded', () => {
    const html = renderToStaticMarkup(createElement(ImportedSections, allPresent));
    expect(html).toContain('176.4 lb');
    expect(html).not.toContain(SECTION_UNAVAILABLE);
  });

  it('shows no chart and the notice when the weight read failed', () => {
    const html = renderToStaticMarkup(createElement(ImportedSections, { ...allPresent, weight: null }));
    expect(html).not.toContain('<svg');
    expect(countOf(html, SECTION_UNAVAILABLE)).toBe(1);
  });
});
