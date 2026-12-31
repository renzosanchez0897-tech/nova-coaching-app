import type { SupabaseClient } from '@supabase/supabase-js';
import type { ThreadMessage } from '@/components/message-item';
import { signThreadVideos } from '@/lib/message-video-files';
import { toThreadItems, type ThreadRow } from '@/lib/messages';

// One client's conversation as the coach sees it. The messages page, the inbox and the side chat all open a thread through
// this function, so they make the thread the same way and read the same rows.
export type CoachThread = { clientId: string; clientName: string; joined: boolean; items: ThreadMessage[] };

export const THREAD_LIMIT = 200;

// Opens one client's thread for the coach: creates it if it does not exist, marks it read, and loads the newest messages in
// order. Null when the id is not a client this coach can see.
export async function loadCoachThread(
  supabase: SupabaseClient,
  clientId: string,
  viewerId: string,
  limit: number = THREAD_LIMIT,
): Promise<CoachThread | null> {
  const { data: client, error: clientError } = await supabase
    .from('clients')
    .select('id, name, user_id, status')
    .eq('id', clientId)
    .maybeSingle();
  if (clientError) throw clientError;
  if (!client) return null;

  const { data: conversationId, error: openError } = await supabase.rpc('ensure_conversation', { p_client_id: clientId });
  if (openError || !conversationId) throw openError ?? new Error('The thread could not be opened.');
  const { error: readError } = await supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (readError) throw readError;

  const { data, error } = await supabase
    .from('messages')
    .select('id, sender_id, body, created_at, edited_at, deleted_at, video_path, video_seconds')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = ((data ?? []) as ThreadRow[]).reverse();
  const videoUrls = await signThreadVideos(supabase, rows);

  const clientName = client.name as string;
  return {
    clientId,
    clientName,
    joined: client.status === 'active',
    items: toThreadItems(rows, {
      viewerId,
      clientUserId: (client.user_id as string | null) ?? null,
      clientName,
      videoUrls,
    }),
  };
}
