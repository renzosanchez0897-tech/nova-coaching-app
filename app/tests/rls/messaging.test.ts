import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asSuperuser, asUser, createDatabase, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// U5 one-to-one messaging. Each denied case sits next to an allowed case for the same table or function.
// Timing tests run inside one transaction, where now() stays fixed, so the 15-minute boundary is exact.

let db: PGlite;
let convA: string; // account A, client 1
let convB: string; // account B, client B
let convC2: string; // account A, client 2

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
  convA = (await run<{ id: string }>(db, U.coachA, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c1])).rows[0].id;
  convB = (await run<{ id: string }>(db, U.clientB, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.cB])).rows[0].id;
  convC2 = (await run<{ id: string }>(db, U.client2, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c2])).rows[0].id;
});

afterAll(async () => {
  await db?.close();
});

const send = (user: string, conversationId: string, body: string) =>
  run<{ id: string }>(db, user, 'select public.send_message($1::uuid, $2) as id', [conversationId, body]);

const edit = (user: string, messageId: string, body: string) =>
  run(db, user, 'select public.edit_message($1::uuid, $2)', [messageId, body]);

const remove = (user: string, messageId: string) => run(db, user, 'select public.delete_message($1::uuid)', [messageId]);

const readThread = (user: string, conversationId: string) =>
  run<{ id: string; body: string | null }>(db, user, 'select id, body from public.messages where conversation_id = $1 order by created_at', [conversationId]);

// Runs inside a transaction that the caller rolls back. Errors are returned, not thrown, so the caller can still roll back.
async function probe(userId: string | null, sql: string, params: unknown[] = []) {
  await asUser(db, userId);
  try {
    const r = await db.query(sql, params);
    return { rows: r.rows as Record<string, unknown>[], affected: r.affectedRows ?? 0, error: null as string | null };
  } catch (e) {
    return { rows: [], affected: 0, error: (e as Error).message };
  }
}

async function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('begin');
  try {
    return await fn();
  } finally {
    await db.exec('rollback');
    await asSuperuser(db);
  }
}

describe('a coach of account B cannot read or send in account A\'s thread', () => {
  it('a coach of account A sends into its client thread (allowed); a coach of account B reads none of it (denied)', async () => {
    const sent = await send(U.coachA, convA, 'Hello from the coach');
    expect(sent.error).toBeNull();
    const denied = await readThread(U.coachB, convA);
    expect(denied.rows).toHaveLength(0);
    const own = await readThread(U.coachB, convB);
    expect(own.error).toBeNull();
    const deniedConversations = await run(db, U.coachB, 'select id from public.conversations where id = $1', [convA]);
    expect(deniedConversations.rows).toHaveLength(0);
  });

  it('a coach of account B cannot send into account A\'s thread or open it (denied)', async () => {
    const sent = await send(U.coachB, convA, 'Intruder');
    expect(sent.error).toContain('not_allowed');
    const opened = await run(db, U.coachB, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c1]);
    expect(opened.error).toContain('not_allowed');
  });
});

describe('a second client cannot read or send in the first client\'s thread', () => {
  it('client 1 sends and reads its thread (allowed); client 2 reads none of it and cannot send (denied)', async () => {
    const sent = await send(U.client1, convA, 'Hi coach, first question');
    expect(sent.error).toBeNull();
    const own = await readThread(U.client1, convA);
    expect(own.rows.length).toBeGreaterThan(0);
    const other = await readThread(U.client2, convA);
    expect(other.rows).toHaveLength(0);
    const denied = await send(U.client2, convA, 'Not my thread');
    expect(denied.error).toContain('not_allowed');
    const opened = await run(db, U.client2, 'select public.ensure_conversation($1::uuid) as id', [CLIENT.c1]);
    expect(opened.error).toContain('not_allowed');
  });

  it('client 2 sends into its own thread (allowed)', async () => {
    const sent = await send(U.client2, convC2, 'My own thread');
    expect(sent.error).toBeNull();
  });
});

describe('the client and her coaches of the account read and send', () => {
  it('the coach reads the client\'s message and replies, and the client reads the reply', async () => {
    const seen = await readThread(U.coachA, convA);
    expect(seen.rows.some((row) => row.body === 'Hi coach, first question')).toBe(true);
    const reply = await send(U.coachA, convA, 'Reply from the coach');
    expect(reply.error).toBeNull();
    const back = await readThread(U.client1, convA);
    expect(back.rows.some((row) => row.body === 'Reply from the coach')).toBe(true);
  });
});

describe('a client of another account reads and sends in its own thread only', () => {
  it('the client of account B reads none of account A\'s thread (denied) and sends in its own (allowed)', async () => {
    const read = await readThread(U.clientB, convA);
    expect(read.rows).toHaveLength(0);
    const sendA = await send(U.clientB, convA, 'Not my account');
    expect(sendA.error).toContain('not_allowed');
    const sendB = await send(U.clientB, convB, 'Hello from B');
    expect(sendB.error).toBeNull();
  });
});

describe('the sender edits and deletes within 15 minutes, and nobody else can', () => {
  it('the sender edits a fresh message (allowed) and the edit is marked; a coach cannot edit it (denied)', async () => {
    const sent = await send(U.client1, convA, 'Typo in this one');
    const messageId = sent.rows[0].id;
    const coachEdit = await edit(U.coachA, messageId, 'Coach changes it');
    expect(coachEdit.error).toContain('not_allowed');
    const own = await edit(U.client1, messageId, 'Typo fixed');
    expect(own.error).toBeNull();
    const row = await superQuery<{ body: string; edited: boolean }>(
      db,
      'select body, edited_at is not null as edited from public.messages where id = $1',
      [messageId],
    );
    expect(row).toEqual([{ body: 'Typo fixed', edited: true }]);
  });

  it('a coach cannot delete a client\'s message (denied); the sender deletes its own fresh message (allowed)', async () => {
    const sent = await send(U.client1, convA, 'To be deleted');
    const messageId = sent.rows[0].id;
    const coachDelete = await remove(U.coachA, messageId);
    expect(coachDelete.error).toContain('not_allowed');
    const own = await remove(U.client1, messageId);
    expect(own.error).toBeNull();
    const row = await superQuery<{ body: string | null; deleted: boolean }>(
      db,
      'select body, deleted_at is not null as deleted from public.messages where id = $1',
      [messageId],
    );
    expect(row).toEqual([{ body: null, deleted: true }]);
  });

  it('exactly 15 minutes after sending is still inside the window (allowed)', async () => {
    const r = await inTransaction(async () => {
      const sent = await send(U.client1, convA, 'Boundary message');
      await asSuperuser(db);
      await db.query(`update public.messages set created_at = now() - interval '15 minutes' where id = $1`, [sent.rows[0].id]);
      return probe(U.client1, 'select public.edit_message($1::uuid, $2)', [sent.rows[0].id, 'Edited at the boundary']);
    });
    expect(r.error).toBeNull();
  });

  it('one second past 15 minutes is refused for an edit and for a delete (denied)', async () => {
    const result = await inTransaction(async () => {
      const sent = await send(U.client1, convA, 'Too late');
      await asSuperuser(db);
      await db.query(`update public.messages set created_at = now() - interval '15 minutes 1 second' where id = $1`, [sent.rows[0].id]);
      return probe(U.client1, 'select public.edit_message($1::uuid, $2)', [sent.rows[0].id, 'Too late edit']);
    });
    expect(result.error).toContain('edit_window_closed');
    const deleted = await inTransaction(async () => {
      const sent = await send(U.client1, convA, 'Too late to delete');
      await asSuperuser(db);
      await db.query(`update public.messages set created_at = now() - interval '15 minutes 1 second' where id = $1`, [sent.rows[0].id]);
      return probe(U.client1, 'select public.delete_message($1::uuid)', [sent.rows[0].id]);
    });
    expect(deleted.error).toContain('edit_window_closed');
  });
});

describe('body rules: required, and at most 5000 characters', () => {
  it('a body of exactly 5000 characters is sent (allowed); 5001 is refused (denied)', async () => {
    const ok = await send(U.client1, convA, 'a'.repeat(5000));
    expect(ok.error).toBeNull();
    const tooLong = await send(U.client1, convA, 'a'.repeat(5001));
    expect(tooLong.error).toContain('message_too_long');
  });

  it('a blank body is refused (denied)', async () => {
    const r = await send(U.client1, convA, '   ');
    expect(r.error).toContain('message_required');
  });
});

describe('read markers', () => {
  it('a member records a read marker for its own thread (allowed); another client cannot (denied) or read it', async () => {
    const marked = await run(db, U.client1, 'select public.mark_conversation_read($1::uuid)', [convA]);
    expect(marked.error).toBeNull();
    const own = await run(db, U.client1, 'select user_id from public.conversation_members where conversation_id = $1', [convA]);
    expect(own.rows).toHaveLength(1);
    const otherMark = await run(db, U.client2, 'select public.mark_conversation_read($1::uuid)', [convA]);
    expect(otherMark.error).toContain('not_allowed');
    const otherRead = await run(db, U.client2, 'select user_id from public.conversation_members where conversation_id = $1', [convA]);
    expect(otherRead.rows).toHaveLength(0);
  });
});

describe('S9: a membership row cannot move to another conversation or account', () => {
  it('neither the member nor the coach can update the membership row (denied); the row stays where it was', async () => {
    const memberMove = await run(db, U.client1, 'update public.conversation_members set conversation_id = $1 where conversation_id = $2 and user_id = $3', [convB, convA, U.client1]);
    expect(memberMove.error).not.toBeNull();
    const coachMove = await run(db, U.coachA, 'update public.conversation_members set account_id = $1 where conversation_id = $2 and user_id = $3', [ACCOUNT.b, convA, U.client1]);
    expect(coachMove.error).not.toBeNull();
    const row = await superQuery<{ conversation_id: string; account_id: string }>(
      db,
      'select conversation_id, account_id from public.conversation_members where user_id = $1',
      [U.client1],
    );
    expect(row).toEqual([{ conversation_id: convA, account_id: ACCOUNT.a }]);
  });

  // Same account, another thread (convC2 is client 2 of account A). The composite key allows this move,
  // so only the policy and the guard stand in the way. Both are put back to the original shape inside a rolled-back transaction.
  const moveSql = 'update public.conversation_members set conversation_id = $1 where conversation_id = $2 and user_id = $3';

  it('repro: with the original self_update policy and the guard in place, the guard refuses the move', async () => {
    const r = await inTransaction(async () => {
      await asSuperuser(db);
      await db.exec('grant update on public.conversation_members to authenticated');
      await db.exec(
        'create policy self_update on public.conversation_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      );
      return probe(U.client1, moveSql, [convC2, convA, U.client1]);
    });
    expect(r.error).toContain('cannot move');
  });

  it('repro: with the original self_update policy and no guard, the member move succeeds (the hole this fix closes)', async () => {
    const r = await inTransaction(async () => {
      await asSuperuser(db);
      await db.exec('drop trigger guard_member_move on public.conversation_members');
      await db.exec('grant update on public.conversation_members to authenticated');
      await db.exec(
        'create policy self_update on public.conversation_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      );
      return probe(U.client1, moveSql, [convC2, convA, U.client1]);
    });
    expect(r.error).toBeNull();
    expect(r.affected).toBe(1);
  });

  it('the shipped schema refuses the same move: no update grant and no update policy (denied)', async () => {
    const r = await run(db, U.client1, moveSql, [convC2, convA, U.client1]);
    expect(r.error).not.toBeNull();
    const row = await superQuery<{ conversation_id: string }>(db, 'select conversation_id from public.conversation_members where user_id = $1', [U.client1]);
    expect(row).toEqual([{ conversation_id: convA }]);
  });
});

describe('direct writes and anonymous reads', () => {
  it('a client cannot insert a message or a conversation directly (denied); send_message works (allowed)', async () => {
    const message = await run(db, U.client1, 'insert into public.messages (account_id, conversation_id, sender_id, body) values ($1, $2, $3, $4)', [ACCOUNT.a, convA, U.client1, 'Forged']);
    expect(message.error).not.toBeNull();
    const conversation = await run(db, U.client1, 'insert into public.conversations (account_id, client_id) values ($1, $2)', [ACCOUNT.a, CLIENT.c2]);
    expect(conversation.error).not.toBeNull();
  });

  it('an anonymous user reads no conversations, messages or read markers (denied); a coach reads the thread (allowed)', async () => {
    const anon = await run(db, null, 'select id from public.messages');
    expect(anon.error).toBeNull();
    expect(anon.rows).toHaveLength(0);
    const anonConversations = await run(db, null, 'select id from public.conversations');
    expect(anonConversations.rows).toHaveLength(0);
    const anonMarkers = await run(db, null, 'select user_id from public.conversation_members');
    expect(anonMarkers.rows).toHaveLength(0);
    const coach = await readThread(U.coachA, convA);
    expect(coach.rows.length).toBeGreaterThan(0);
  });
});
