import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, id, run, superQuery } from './harness';
import { ACCOUNT, U, seed } from './fixtures';

// Exercise clips in the coach's library. The bucket is public, so a clip plays from its address. Only the coaches of the
// account can add, change or remove a clip, and only in that account's folder.

let db: PGlite;

const CLIP_A = `${ACCOUNT.a}/${id('v', 1)}.mp4`;
const CLIP_B = `${ACCOUNT.b}/${id('v', 2)}.mov`;

const putClip = (user: string, name: string) =>
  run(db, user, `insert into storage.objects (bucket_id, name) values ('exercise-videos', $1)`, [name]);

const readClip = (user: string, name: string) =>
  run<{ name: string }>(db, user, `select name from storage.objects where bucket_id = 'exercise-videos' and name = $1`, [name]);

const removeClip = (user: string, name: string) =>
  run(db, user, `delete from storage.objects where bucket_id = 'exercise-videos' and name = $1`, [name]);

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

describe('the exercise-videos bucket', () => {
  it('is public, limited to 100 MB, and takes only videos', async () => {
    const rows = await superQuery<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      db,
      `select public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id = 'exercise-videos'`,
    );
    expect(rows).toEqual([
      { public: true, file_size_limit: '104857600', allowed_mime_types: ['video/mp4', 'video/quicktime', 'video/webm'] },
    ]);
  });
});

describe('who can add and remove a clip', () => {
  it('a coach can add a clip in their own account folder', async () => {
    expect((await putClip(U.coachA, CLIP_A)).error).toBeNull();
  });

  it('a coach cannot add a clip in another account folder', async () => {
    expect((await putClip(U.coachA, CLIP_B)).error).not.toBeNull();
    expect((await putClip(U.coachB, CLIP_B)).error).toBeNull();
  });

  it('a client cannot add a clip, even in their coach account folder', async () => {
    expect((await putClip(U.client1, `${ACCOUNT.a}/${id('v', 3)}.mp4`)).error).not.toBeNull();
  });

  it('a coach can read their own clip, and a coach of another account cannot', async () => {
    expect((await readClip(U.coachA, CLIP_A)).rows).toHaveLength(1);
    expect((await readClip(U.coachB, CLIP_A)).rows).toHaveLength(0);
  });

  it('a coach of another account cannot remove the clip', async () => {
    await removeClip(U.coachB, CLIP_A);
    expect((await readClip(U.coachA, CLIP_A)).rows).toHaveLength(1);
  });

  it('a coach can remove their own clip', async () => {
    expect((await removeClip(U.coachA, CLIP_A)).error).toBeNull();
    expect((await readClip(U.coachA, CLIP_A)).rows).toHaveLength(0);
  });
});
