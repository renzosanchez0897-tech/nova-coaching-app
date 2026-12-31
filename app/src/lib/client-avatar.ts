import { AVATAR_VIEW_SECONDS, avatarFolder, avatarNamesNewestFirst } from '@/lib/media/avatar';
import { CLIENT_MEDIA_BUCKET } from '@/lib/media/storage';
import type { SupabaseServerClient } from '@/lib/media/supabase';

// The client's profile photo files: every photo in their profile folder, newest first.
export async function listAvatarFiles(supabase: SupabaseServerClient, accountId: string, clientId: string): Promise<string[]> {
  const folder = avatarFolder(accountId, clientId);
  const { data, error } = await supabase.storage.from(CLIENT_MEDIA_BUCKET).list(folder, { limit: 20, sortBy: { column: 'created_at', order: 'desc' } });
  if (error || !data) return [];
  return avatarNamesNewestFirst(data.map((file) => ({ name: file.name, created_at: file.created_at ?? null }))).map((name) => `${folder}/${name}`);
}

// A view link for the client's current profile photo, or null when they have none. A failure only means no photo.
export async function loadAvatarUrl(supabase: SupabaseServerClient, accountId: string, clientId: string): Promise<string | null> {
  const [newest] = await listAvatarFiles(supabase, accountId, clientId);
  if (!newest) return null;
  const { data, error } = await supabase.storage.from(CLIENT_MEDIA_BUCKET).createSignedUrl(newest, AVATAR_VIEW_SECONDS);
  return error || !data ? null : data.signedUrl;
}
