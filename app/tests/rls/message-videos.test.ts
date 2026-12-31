import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, id, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Screen recordings sent in Messages (20261229110000_message_videos.sql). The file sits in the private message-videos
// bucket, in the account's folder. Only the coaches of the account add or remove one; a client reads only the videos sent
// in their own thread. Only a coach sends a video, and only a file that is already in the bucket and not sent before.

let db: PGlite;
let thread1 = '';
let thread2 = '';

const VIDEO_1 = `${ACCOUNT.a}/${id('c', 1)}.webm`;
const VIDEO_2 = `${ACCOUNT.a}/${id('c', 2)}.mp4`;
const VIDEO_B = `${ACCOUNT.b}/${id('c', 3)}.webm`;

const putVideo = (user: string, name: string) =>
  run(db, user, `insert into storage.objects (bucket_id, name, metadata) values ('message-videos', $1, '{"size": 1000}')`, [name]);

const readVideo = (user: string, name: string) =>
  run<{ name: string }>(db, user, `select name from storage.objects where bucket_id = 'message-videos' and name = $1`, [name]);

const sendVideo = (user: string, thread: string, path: string, seconds: number, body: string | null = null) =>
  run<{ id: string }>(db, user, 'select public.send_video_message($1::uuid, $2, $3, $4) as id', [thread, path, seconds, body]);

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  thread1 = (await run<{ id: string }>(db, U.coachA, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c1])).rows[0].id;
  thread2 = (await run<{ id: string }>(db, U.coachA, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c2])).rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

describe('the message-videos bucket', () => {
  it('is private, limited to 50 MB, and takes only WebM and MP4', async () => {
    const rows = await superQuery<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      db,
      `select public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id = 'message-videos'`,
    );
    expect(rows).toEqual([{ public: false, file_size_limit: '52428800', allowed_mime_types: ['video/mp4', 'video/webm'] }]);
  });

  it('takes a file from a coach in their own account folder only, and never from a client', async () => {
    expect((await putVideo(U.coachA, VIDEO_1)).error).toBeNull();
    expect((await putVideo(U.coachA, VIDEO_2)).error).toBeNull();
    expect((await putVideo(U.coachA, VIDEO_B)).error).not.toBeNull();
    expect((await putVideo(U.client1, `${ACCOUNT.a}/${id('c', 4)}.webm`)).error).not.toBeNull();
    expect((await putVideo(U.coachB, VIDEO_B)).error).toBeNull();
  });

  it('lets a coach of another account see nothing, and a client nothing before it is sent', async () => {
    expect((await readVideo(U.coachA, VIDEO_1)).rows).toHaveLength(1);
    expect((await readVideo(U.coachB, VIDEO_1)).rows).toHaveLength(0);
    expect((await readVideo(U.client1, VIDEO_1)).rows).toHaveLength(0);
  });
});

describe('sending a video', () => {
  it('a coach sends a video with no words; the client sees it, gets a notification and can read the file', async () => {
    const sent = await sendVideo(U.coachA, thread1, VIDEO_1, 125);
    expect(sent.error).toBeNull();

    const seen = await run<{ body: string | null; video_path: string; video_seconds: number }>(
      db,
      U.client1,
      'select body, video_path, video_seconds from public.messages where id = $1',
      [sent.rows[0].id],
    );
    expect(seen.rows).toEqual([{ body: null, video_path: VIDEO_1, video_seconds: 125 }]);
    const notes = await run<{ title: string; body: string }>(
      db,
      U.client1,
      `select title, body from public.notifications where kind = 'coach_message' order by created_at desc limit 1`,
    );
    expect(notes.rows[0]).toEqual({ title: 'New video from your coach', body: 'Watch it in Messages.' });

    expect((await readVideo(U.client1, VIDEO_1)).rows).toHaveLength(1);
    expect((await readVideo(U.client2, VIDEO_1)).rows).toHaveLength(0);
  });

  it('refuses the same file twice, a file in another account, a missing file and a video over 5 minutes', async () => {
    expect((await sendVideo(U.coachA, thread2, VIDEO_1, 60)).error).toContain('video_already_sent');
    expect((await sendVideo(U.coachA, thread2, VIDEO_B, 60)).error).toContain('video_not_found');
    expect((await sendVideo(U.coachA, thread2, `${ACCOUNT.a}/${id('c', 9)}.webm`, 60)).error).toContain('video_not_found');
    expect((await sendVideo(U.coachA, thread2, VIDEO_2, 301)).error).toContain('video_too_long');
    expect((await sendVideo(U.coachA, thread2, VIDEO_2, 0)).error).toContain('video_too_long');
  });

  it('does not let a client or a coach of another account send one', async () => {
    expect((await sendVideo(U.client2, thread2, VIDEO_2, 60)).error).toContain('not_allowed');
    expect((await sendVideo(U.coachB, thread2, VIDEO_2, 60)).error).toContain('not_allowed');
  });

  it('keeps the words that go with a video, trimmed', async () => {
    const sent = await sendVideo(U.coachA, thread2, VIDEO_2, 30, '  Your week 3 walk-through  ');
    expect(sent.error).toBeNull();
    const rows = await superQuery<{ body: string }>(db, 'select body from public.messages where id = $1', [sent.rows[0].id]);
    expect(rows[0].body).toBe('Your week 3 walk-through');
  });
});

describe('deleting a video message', () => {
  it('clears the video along with the words, so the client no longer reads the file', async () => {
    const message = (await superQuery<{ id: string }>(db, 'select id from public.messages where video_path = $1', [VIDEO_2]))[0];
    expect((await run(db, U.coachA, 'select public.delete_message($1::uuid)', [message.id])).error).toBeNull();
    const rows = await superQuery<{ body: string | null; video_path: string | null; video_seconds: number | null; deleted: boolean }>(
      db,
      'select body, video_path, video_seconds, deleted_at is not null as deleted from public.messages where id = $1',
      [message.id],
    );
    expect(rows[0]).toEqual({ body: null, video_path: null, video_seconds: null, deleted: true });
    expect((await readVideo(U.client2, VIDEO_2)).rows).toHaveLength(0);
  });

  it('still refuses an empty written message', async () => {
    expect((await run(db, U.coachA, 'select public.send_message($1::uuid, $2)', [thread1, '   '])).error).toContain('message_required');
    const empty = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.messages where deleted_at is null and body is null and video_path is null');
    expect(empty[0].n).toBe(0);
  });
});
