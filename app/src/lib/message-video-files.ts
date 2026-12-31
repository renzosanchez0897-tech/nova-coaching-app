import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MESSAGE_VIDEO_BUCKET,
  isVideoExpired,
  storedVideoBytes,
  videosToRemove,
  type StoredVideo,
  type VideoColumns,
} from '@/lib/message-video';

// The server's side of the videos in Messages: signed addresses for a thread, and the clean-up that keeps the bucket small.

// Long enough for a chat left open for an afternoon. Opening the thread again makes new ones.
const SIGNED_SECONDS = 3 * 60 * 60;

/** Signed addresses for the videos in these rows that are not past their 14 days. A video that cannot be signed has none. */
export async function signThreadVideos(supabase: SupabaseClient, rows: readonly VideoColumns[], now: Date = new Date()): Promise<Map<string, string>> {
  const paths = rows.flatMap((row) => (row.video_path && !isVideoExpired(row.created_at, now) ? [row.video_path] : []));
  if (paths.length === 0) return new Map();
  const { data, error } = await supabase.storage.from(MESSAGE_VIDEO_BUCKET).createSignedUrls(paths, SIGNED_SECONDS);
  if (error || !data) return new Map();
  return new Map(data.flatMap((entry) => (entry.path && entry.signedUrl ? [[entry.path, entry.signedUrl] as const] : [])));
}

type ListedFile = { name: string; created_at: string | null; metadata: { size?: number } | null };

/**
 * Removes the account's videos that were sent more than 14 days ago, and uploads that were never sent, then says how much
 * space the rest take. Runs with the coach's own sign-in before each new upload, so the bucket never holds more than the
 * last 14 days of videos.
 */
export async function tidyMessageVideos(supabase: SupabaseClient, accountId: string, now: Date = new Date()): Promise<{ storedBytes: number }> {
  const { data, error } = await supabase.storage
    .from(MESSAGE_VIDEO_BUCKET)
    .list(accountId, { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } });
  if (error) throw error;
  const files: StoredVideo[] = ((data ?? []) as ListedFile[])
    .filter((file) => file.created_at)
    .map((file) => ({ path: `${accountId}/${file.name}`, createdAt: file.created_at as string, size: Number(file.metadata?.size ?? 0) }));
  if (files.length === 0) return { storedBytes: 0 };

  const { data: sentRows, error: sentError } = await supabase
    .from('messages')
    .select('video_path')
    .in('video_path', files.map((file) => file.path));
  if (sentError) throw sentError;
  const sent = new Set(((sentRows ?? []) as { video_path: string }[]).map((row) => row.video_path));

  const removing = videosToRemove(files, sent, now);
  if (removing.length > 0) {
    const { error: removeError } = await supabase.storage.from(MESSAGE_VIDEO_BUCKET).remove(removing);
    if (removeError) throw removeError;
  }
  return { storedBytes: storedVideoBytes(files, removing) };
}
