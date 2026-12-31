'use server';

import { registry, buildToolContext } from '@/lib/tools';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Runs a registry tool for the signed-in coach. The page calls these instead of the database, so the same rules apply.

export type SearchResult =
  | { ok: true; pages: Array<{ href: string; label: string }>; clients: Array<{ id: string; name: string }> }
  | { ok: false; message: string };

export async function searchApp(query: string): Promise<SearchResult> {
  const viewer = await requireCoach();
  const supabase = await createClient();
  const ctx = await buildToolContext({ supabase, accountId: viewer.accountId, userId: viewer.userId, isOwner: viewer.isOwner });
  const outcome = await registry.run('search_app', ctx, { query: String(query ?? '') });
  if (!outcome.ok) return { ok: false, message: outcome.message };
  const value = outcome.value as { pages: Array<{ href: string; label: string }>; clients: Array<{ id: string; name: string }> };
  return { ok: true, pages: value.pages, clients: value.clients };
}
