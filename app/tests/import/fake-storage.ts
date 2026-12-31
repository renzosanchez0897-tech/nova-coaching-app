import type { MediaStorage, RawPut } from '@/lib/media/storage';

// An in-memory stand-in for Supabase storage, for the tests. Objects keep the size and type they were PUT with.
export type FakeStorage = ReturnType<typeof fakeStorage>;

export function fakeStorage() {
  const objects = new Map<string, { size: number; contentType: string | null }>();
  const removed: string[] = [];
  const viewCalls: { path: string; seconds: number }[] = [];
  const storage: MediaStorage = {
    async createUploadUrl(path) {
      return `https://fake.test/upload/${path}`;
    },
    async info(path) {
      return objects.get(path) ?? null;
    },
    async createViewUrl(path, seconds) {
      viewCalls.push({ path, seconds });
      return `https://fake.test/view/${path}?expires=${seconds}`;
    },
    async remove(paths) {
      for (const path of paths) {
        removed.push(path);
        objects.delete(path);
      }
    },
    async download() {
      throw new Error('not used in these tests');
    },
  };
  // A PUT that succeeds unless the script says otherwise. The script gets the call number (from 1) and the path.
  function put(script: (call: number, path: string) => number | 'throw' = () => 201): RawPut {
    let call = 0;
    return async (url, body, contentType) => {
      call += 1;
      const path = url.replace('https://fake.test/upload/', '');
      const outcome = script(call, path);
      if (outcome === 'throw') throw new Error('network down');
      if (outcome >= 200 && outcome < 300) objects.set(path, { size: body.length, contentType });
      return { status: outcome };
    };
  }
  return { storage, objects, removed, viewCalls, put };
}
