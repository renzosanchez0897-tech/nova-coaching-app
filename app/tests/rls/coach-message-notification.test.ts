import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run } from './harness';
import { CLIENT, U, seed } from './fixtures';

// A message from the coach gives the client a notification; a message from the client does not give the coach one.

let db: PGlite;
let conversation = '';

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  conversation = (await run<{ id: string }>(db, U.coachA, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c1])).rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

const coachNotes = (user: string) =>
  run<{ title: string; body: string | null; link: string | null }>(
    db,
    user,
    `select title, body, link from public.notifications where kind = 'coach_message' order by created_at`,
  );

describe('a message from the coach', () => {
  it('gives the client a notification with the start of the message', async () => {
    const sent = await run(db, U.coachA, 'select public.send_message($1::uuid, $2) as id', [conversation, 'Your plan for this week is ready. Check Today.']);
    expect(sent.error).toBeNull();

    const seen = await coachNotes(U.client1);
    expect(seen.rows).toHaveLength(1);
    expect(seen.rows[0]).toEqual({
      title: 'New message from your coach',
      body: 'Your plan for this week is ready. Check Today.',
      link: '/app/messages',
    });
  });

  it('a message from the client gives no notification, and another client sees none of it', async () => {
    const sent = await run(db, U.client1, 'select public.send_message($1::uuid, $2) as id', [conversation, 'Thank you!']);
    expect(sent.error).toBeNull();
    expect((await coachNotes(U.client1)).rows).toHaveLength(1);
    expect((await coachNotes(U.client2)).rows).toHaveLength(0);
  });
});
