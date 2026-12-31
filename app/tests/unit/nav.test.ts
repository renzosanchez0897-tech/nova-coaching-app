import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { allNavItems, COACH_NAV, placeholderHrefs, searchPages } from '@/lib/nav';

const APP = path.resolve(process.cwd(), 'src', 'app');

// A nav link must lead to a real page: either the page itself, or a placeholder page for a later build phase. A link may end
// in #section to open a part of that page; only the part before the # names the page file.
function pageFor(href: string): string {
  return path.join(APP, href.split('#')[0], 'page.tsx');
}

describe('the coach navigation', () => {
  it('has four groups, and every link is unique', () => {
    expect(COACH_NAV.map((group) => group.title)).toEqual(['Main', 'Program', 'Tools', 'Account']);
    const hrefs = allNavItems().map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('lists Meal plans in the Program group, right under Workouts', () => {
    const program = COACH_NAV.find((group) => group.title === 'Program')?.items.map((item) => item.label);
    expect(program?.slice(program.indexOf('Workouts'), program.indexOf('Workouts') + 2)).toEqual(['Workouts', 'Meal plans']);
  });

  it('has a page file behind every link', () => {
    const missing = allNavItems().map((item) => item.href).filter((href) => !existsSync(pageFor(href)));
    expect(missing).toEqual([]);
  });

  it('marks only the pages still waiting for their build phase as placeholders', () => {
    expect(placeholderHrefs()).toEqual(expect.arrayContaining(['/coach/connected-ai']));
    for (const built of ['/coach', '/coach/clients', '/coach/check-ins', '/coach/messages', '/coach/calendar', '/coach/templates', '/coach/labs', '/coach/automations']) {
      expect(placeholderHrefs()).not.toContain(built);
    }
  });

  it('searches the pages by label, and finds nothing for an empty query', () => {
    expect(searchPages('  ')).toEqual([]);
    expect(searchPages('Calendar')).toEqual([{ href: '/coach/calendar', label: 'Calendar' }]);
  });
});
