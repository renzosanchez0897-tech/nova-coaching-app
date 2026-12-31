// The tabs of one client's profile, in the four groups of the build script. The slug is the route under /coach/clients/[id].
// The overview is the empty slug. A tab whose phase has not run yet still has its route, so nothing links to a missing page.

export type ClientTab = { slug: string; label: string };
export type ClientTabGroup = { label: string; tabs: ClientTab[] };

export const CLIENT_TAB_GROUPS: ClientTabGroup[] = [
  {
    label: 'Client',
    tabs: [
      { slug: '', label: 'Overview' },
      { slug: 'goals', label: 'Goals' },
    ],
  },
  {
    label: 'Health',
    tabs: [
      { slug: 'check-ins', label: 'Check-ins' },
      { slug: 'scorecard', label: 'Scorecard' },
      { slug: 'labs', label: 'Labs' },
      { slug: 'health-data', label: 'Health data' },
    ],
  },
  {
    label: 'Programming',
    tabs: [
      { slug: 'instructions', label: 'Instructions' },
      { slug: 'nutrition', label: 'Nutrition' },
      { slug: 'training', label: 'Training' },
      { slug: 'habits', label: 'Habits' },
      { slug: 'forms', label: 'Forms' },
      { slug: 'supplements', label: 'Supplements' },
    ],
  },
  {
    label: 'Coaching',
    tabs: [
      { slug: 'sessions', label: 'Sessions' },
      { slug: 'notes', label: 'Notes' },
      { slug: 'memory', label: 'Memory' },
    ],
  },
];

export function clientTabHref(clientId: string, slug: string): string {
  return slug === '' ? `/coach/clients/${clientId}` : `/coach/clients/${clientId}/${slug}`;
}
