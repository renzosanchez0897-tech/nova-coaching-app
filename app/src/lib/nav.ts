// The coach app's navigation, in groups. The shell draws it, the ⌘K search reads it, and a test checks that every link
// has a page. A page whose build phase has not run yet shows a placeholder, so no link leads to a missing route.

export type NavItem = { href: string; label: string; phase?: number };
export type NavGroup = { title: string; items: NavItem[] };

export const COACH_NAV: NavGroup[] = [
  {
    title: 'Main',
    items: [
      { href: '/coach', label: 'Dashboard' },
      { href: '/coach/check-ins', label: 'Check-ins' },
      { href: '/coach/messages', label: 'Messages' },
      { href: '/coach/calendar', label: 'Calendar' },
    ],
  },
  {
    title: 'Program',
    items: [
      { href: '/coach/templates', label: 'Templates' },
      { href: '/coach/workouts', label: 'Workouts' },
      { href: '/coach/templates/meal-plans', label: 'Meal plans' },
      { href: '/coach/exercises', label: 'Exercises' },
      { href: '/coach/supplements', label: 'Supplements' },
      { href: '/coach/forms', label: 'Forms' },
    ],
  },
  {
    title: 'Tools',
    items: [
      { href: '/coach/automations', label: 'Automations' },
      { href: '/coach/documents', label: 'Library' },
      { href: '/coach/labs', label: 'Labs' },
      { href: '/coach/record', label: 'Record' },
    ],
  },
  {
    title: 'Account',
    items: [
      { href: '/coach/connected-ai', label: 'Connected AI', phase: 14 },
      { href: '/coach/settings', label: 'Settings' },
    ],
  },
];

export function allNavItems(): NavItem[] {
  return COACH_NAV.flatMap((group) => group.items);
}

// The pages that are only placeholders until their build phase runs.
export function placeholderHrefs(): string[] {
  return allNavItems().filter((item) => item.phase !== undefined).map((item) => item.href);
}

// Pages whose name matches the query, for the search.
export function searchPages(query: string): Array<{ href: string; label: string }> {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [];
  return allNavItems()
    .filter((item) => item.label.toLowerCase().includes(needle))
    .map((item) => ({ href: item.href, label: item.label }));
}
