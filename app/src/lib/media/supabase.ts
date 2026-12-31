import type { createClient } from '@/lib/supabase/server';
import type { MediaStorage, RawPut } from './storage';

// The Supabase adapters for storage. The calls run with the coach's session, so storage's own policies apply.
export type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export function supabaseMediaStorage(supabase: SupabaseServerClient, bucket: string): MediaStorage {
  return {
    async createUploadUrl(objectPath) {
      const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(objectPath);
      return error || !data ? null : data.signedUrl;
    },
    async info(objectPath) {
      const { data, error } = await supabase.storage.from(bucket).info(objectPath);
      if (error || !data) return null;
      return { size: typeof data.size === 'number' ? data.size : -1, contentType: data.contentType ?? null };
    },
    async createViewUrl(objectPath, expiresInSeconds) {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(objectPath, expiresInSeconds);
      if (error || !data) throw new Error('view_url_failed');
      return data.signedUrl;
    },
    async remove(objectPaths) {
      if (objectPaths.length === 0) return;
      await supabase.storage.from(bucket).remove(objectPaths);
    },
    async download(objectPath) {
      const { data, error } = await supabase.storage.from(bucket).download(objectPath);
      if (error || !data) throw new Error('download_failed');
      return new Uint8Array(await data.arrayBuffer());
    },
  };
}

// One PUT of the body to a signed URL. Resolves with the status. A network failure rejects.
export const fetchPut: RawPut = async (url, body, contentType) => {
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'content-type': contentType, 'x-upsert': 'false' },
    body: new Blob([new Uint8Array(body)], { type: contentType }),
  });
  return { status: response.status };
};
