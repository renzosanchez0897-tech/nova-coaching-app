import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The sign-in page puts Client first, then Coach, and opens on the first one. A coach who comes from an invite link opens
// on Coach.

vi.mock('@/lib/session', () => ({ getViewer: async () => null }));
vi.mock('@/app/_actions/auth', () => ({ signIn: async () => null, signInAsClient: async () => null }));
// The page asks for the person's language, which needs a request. English here.
vi.mock('@/lib/language/server', async () => {
  const { makeTranslate } = await import('@/lib/language/translate');
  return { getLanguage: async () => 'en', getT: async () => makeTranslate('en') };
});

import SignInPage from '@/app/sign-in/page';

async function switchButtons(params: { next?: string; error?: string }) {
  const html = renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve(params) }));
  const group = html.slice(html.indexOf('role="group"'));
  return [...group.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)].map((found) => ({
    label: found[2],
    chosen: found[1] === 'true',
  }));
}

const onClient = [
  { label: 'Sign in as Client', chosen: true },
  { label: 'Sign in as Coach', chosen: false },
];
const onCoach = [
  { label: 'Sign in as Client', chosen: false },
  { label: 'Sign in as Coach', chosen: true },
];

describe('the sign-in switch', () => {
  it('shows Client first and opens on it', async () => {
    expect(await switchButtons({})).toEqual(onClient);
  });

  it('opens on Client after the confirmation email', async () => {
    expect(await switchButtons({ error: 'confirmed' })).toEqual(onClient);
    expect(await switchButtons({ error: 'join' })).toEqual(onClient);
  });

  it('opens on Coach for a coach who comes from an invite link', async () => {
    expect(await switchButtons({ next: '/invite/abc' })).toEqual(onCoach);
  });
});
