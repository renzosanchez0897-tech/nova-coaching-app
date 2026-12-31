import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, run, superQuery } from './harness';
import { ACCOUNT, ADULT_BIRTH_DATE, CLIENT, U, seed } from './fixtures';

// U2 privacy gate. Each denied case sits next to an allowed case for the same function or table.
// Health values must never appear in audit_events.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const count = async (sql: string, params: unknown[] = []): Promise<number> =>
  (await superQuery<{ n: number }>(db, sql, params))[0].n;

type Export = { client: { name: string }; assignments: { workout_name: string; exercises: unknown[] }[]; check_ins: unknown[]; consent_records: unknown[] };

describe('export_client: a coach of the account or the linked client gets the data, nobody else', () => {
  it('a coach of the account exports its own client (allowed)', async () => {
    const r = await run<{ data: Export }>(db, U.coachA, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(r.error).toBeNull();
    expect(r.rows[0].data.client.name).toBe('Client One');
    expect(r.rows[0].data.assignments.length).toBeGreaterThan(0);
    expect(r.rows[0].data.assignments[0].exercises.length).toBeGreaterThan(0);
  });

  it('a coach of account B cannot export a client of account A (denied)', async () => {
    const r = await run(db, U.coachB, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(r.error).toContain('not_allowed');
    expect(r.rows).toHaveLength(0);
  });

  it('the linked client exports its own data (allowed)', async () => {
    const r = await run<{ data: Export }>(db, U.client1, 'select public.export_client($1) as data', [CLIENT.c1]);
    expect(r.error).toBeNull();
    expect(r.rows[0].data.client.name).toBe('Client One');
  });

  it('a client cannot export another client (denied)', async () => {
    const r = await run(db, U.client1, 'select public.export_client($1) as data', [CLIENT.c2]);
    expect(r.error).toContain('not_allowed');
  });

  it('the export has no join code and no internal ids of the account', async () => {
    const r = await run<{ data: unknown }>(db, U.coachA, 'select public.export_client($1) as data', [CLIENT.c1]);
    const text = JSON.stringify(r.rows[0].data);
    expect(text).not.toContain('join_code');
    expect(text).not.toContain(ACCOUNT.a);
  });

  it('each export writes a client_export audit row for that client', async () => {
    const before = await count(`select count(*)::int as n from public.audit_events where action = 'client_export' and subject_id = $1`, [CLIENT.c1]);
    await run(db, U.coachA, 'select public.export_client($1) as data', [CLIENT.c1]);
    const after = await count(`select count(*)::int as n from public.audit_events where action = 'client_export' and subject_id = $1`, [CLIENT.c1]);
    expect(after).toBe(before + 1);
  });
});

describe('delete_client: a coach of the account deletes with the exact name', () => {
  it('a wrong confirm name is refused, with or without a stray space, and the client stays', async () => {
    const wrongCase = await run(db, U.coachA, 'select public.delete_client($1, $2)', [CLIENT.c2, 'client two']);
    expect(wrongCase.error).toContain('confirm_name_mismatch');
    const trailingSpace = await run(db, U.coachA, 'select public.delete_client($1, $2)', [CLIENT.c2, 'Client Two ']);
    expect(trailingSpace.error).toContain('confirm_name_mismatch');
    expect(await count('select count(*)::int as n from public.clients where id = $1', [CLIENT.c2])).toBe(1);
  });

  it('a coach of account B cannot delete a client of account A, even with the right name (denied)', async () => {
    const r = await run(db, U.coachB, 'select public.delete_client($1, $2)', [CLIENT.c2, 'Client Two']);
    expect(r.error).toContain('not_allowed');
    expect(await count('select count(*)::int as n from public.clients where id = $1', [CLIENT.c2])).toBe(1);
  });

  it('a linked client cannot delete its own client record (denied)', async () => {
    const r = await run(db, U.client2, 'select public.delete_client($1, $2)', [CLIENT.c2, 'Client Two']);
    expect(r.error).toContain('not_allowed');
  });

  it('the right name deletes the client and every linked row, and writes one audit row with no health values (allowed)', async () => {
    const made = await run<{ id: string }>(db, U.coachA, 'select public.add_client($1, $2, null, $3, $4) as id', [ACCOUNT.a, 'Delete Me', 'DELME234', ADULT_BIRTH_DATE]);
    expect(made.error).toBeNull();
    const clientId = made.rows[0].id;

    // Linked rows: a workout assignment with a logged set, a check-in, and a consent record.
    const assignment = await superQuery<{ id: string }>(
      db,
      `insert into public.assignments (account_id, client_id, workout_name, assigned_on)
       values ($1, $2, 'Doomed workout', '2026-11-09') returning id`,
      [ACCOUNT.a, clientId],
    );
    const exercise = await superQuery<{ id: string }>(
      db,
      `insert into public.assignment_exercises (account_id, client_id, assignment_id, position, exercise_name, muscle_group, sets, reps, rest_seconds)
       values ($1, $2, $3, 0, 'Squat', 'Legs', 3, '5', 90) returning id`,
      [ACCOUNT.a, clientId, assignment[0].id],
    );
    await superQuery(
      db,
      `insert into public.set_logs (account_id, client_id, assignment_exercise_id, set_number, reps_done, weight, done)
       values ($1, $2, $3, 1, 5, 100, true)`,
      [ACCOUNT.a, clientId, exercise[0].id],
    );
    await superQuery(
      db,
      `insert into public.check_ins (account_id, client_id, week_start, weight, weight_unit, energy)
       values ($1, $2, '2026-11-09', 80, 'kg', 3)`,
      [ACCOUNT.a, clientId],
    );
    await superQuery(
      db,
      `insert into public.consent_records (account_id, client_id, user_id, version) values ($1, $2, $3, 'test-delete')`,
      [ACCOUNT.a, clientId, U.newUser],
    );

    // Forms rows, added in the forms migration: an assigned form and a submission for this client.
    const form = await superQuery<{ id: string }>(
      db,
      `insert into public.forms (account_id, type, title) values ($1, 'questionnaire', 'Doomed form') returning id`,
      [ACCOUNT.a],
    );
    await superQuery(
      db,
      `insert into public.form_assignments (account_id, client_id, form_id, form_type) values ($1, $2, $3, 'questionnaire')`,
      [ACCOUNT.a, clientId, form[0].id],
    );
    await superQuery(
      db,
      `insert into public.form_submissions (account_id, client_id, form_id, for_date) values ($1, $2, $3, '2026-11-09')`,
      [ACCOUNT.a, clientId, form[0].id],
    );

    const wrong = await run(db, U.coachA, 'select public.delete_client($1, $2)', [clientId, 'Delete me']);
    expect(wrong.error).toContain('confirm_name_mismatch');

    const r = await run(db, U.coachA, 'select public.delete_client($1, $2)', [clientId, 'Delete Me']);
    expect(r.error).toBeNull();

    expect(await count('select count(*)::int as n from public.clients where id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.assignments where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.assignment_exercises where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.set_logs where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.check_ins where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.consent_records where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.form_assignments where client_id = $1', [clientId])).toBe(0);
    expect(await count('select count(*)::int as n from public.form_submissions where client_id = $1', [clientId])).toBe(0);

    const audit = await superQuery<{ action: string; subject_id: string; keys: string[]; row: string }>(
      db,
      `select a.action, a.subject_id, array(select jsonb_object_keys(to_jsonb(a)) order by 1) as keys, to_jsonb(a)::text as row
       from public.audit_events a where a.subject_id = $1 and a.action = 'client_delete'`,
      [clientId],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].keys).toEqual(['account_id', 'action', 'actor_user_id', 'created_at', 'id', 'subject_id']);
    expect(audit[0].row).not.toMatch(/weight|reps|energy|notes|Squat|Doomed|Delete Me/);
  });

  it('every table that references clients deletes its rows on cascade (checked in the catalog)', async () => {
    const fks = await superQuery<{ child: string; on_delete: string }>(
      db,
      `select r.relname as child, c.confdeltype::text as on_delete
       from pg_constraint c join pg_class r on r.oid = c.conrelid
       where c.confrelid = 'public.clients'::regclass and c.contype = 'f' order by 1`,
    );
    const children = fks.map((row) => row.child);
    // Later modules add children (forms, documents). The check is that the core children are present and that
    // every child cascades. form_answers cascades from form_submissions, and document_shares from clients.
    expect(children).toEqual(expect.arrayContaining(['assignments', 'check_ins', 'consent_records']));
    expect(fks.every((row) => row.on_delete === 'c')).toBe(true);
  });
});

describe('consent_records and audit_events: clients cannot write them, accept_consent is the writer', () => {
  it('row-level security is on for both new tables', async () => {
    const rls = await superQuery<{ relname: string; relrowsecurity: boolean }>(
      db,
      `select relname, relrowsecurity from pg_class where relname in ('consent_records', 'audit_events') order by relname`,
    );
    expect(rls).toEqual([
      { relname: 'audit_events', relrowsecurity: true },
      { relname: 'consent_records', relrowsecurity: true },
    ]);
  });

  it('the linked client accepts consent through accept_consent, which writes one row with the version (allowed)', async () => {
    const before = await count('select count(*)::int as n from public.consent_records where client_id = $1', [CLIENT.c1]);
    const r = await run<{ accept_consent: string }>(db, U.client1, 'select public.accept_consent($1) as accept_consent', ['draft-test-1']);
    expect(r.error).toBeNull();
    expect(r.rows[0].accept_consent).toMatch(/^[0-9a-f-]{36}$/);
    const after = await count('select count(*)::int as n from public.consent_records where client_id = $1', [CLIENT.c1]);
    expect(after).toBe(before + 1);
    const version = await superQuery<{ version: string }>(
      db,
      `select version from public.consent_records where id = $1`,
      [r.rows[0].accept_consent],
    );
    expect(version[0].version).toBe('draft-test-1');
  });

  it('a coach cannot accept consent for a client (denied)', async () => {
    const r = await run(db, U.coachA, 'select public.accept_consent($1) as id', ['draft-test-1']);
    expect(r.error).toContain('not_allowed');
  });

  it('a client cannot insert a consent record directly (denied)', async () => {
    const r = await run(
      db,
      U.client1,
      `insert into public.consent_records (account_id, client_id, user_id, version) values ($1, $2, $3, 'forged')`,
      [ACCOUNT.a, CLIENT.c1, U.client1],
    );
    expect(r.error).not.toBeNull();
  });

  it('a client cannot update or delete its consent record directly (denied)', async () => {
    const update = await run(db, U.client1, `update public.consent_records set version = 'forged' where client_id = $1`, [CLIENT.c1]);
    expect(update.error).not.toBeNull();
    const del = await run(db, U.client1, `delete from public.consent_records where client_id = $1`, [CLIENT.c1]);
    expect(del.error).not.toBeNull();
    expect(await count(`select count(*)::int as n from public.consent_records where version = 'forged'`)).toBe(0);
  });

  it('a client and a coach cannot write the audit log directly (denied)', async () => {
    const client = await run(
      db,
      U.client1,
      `insert into public.audit_events (account_id, actor_user_id, action) values ($1, $2, 'client_export')`,
      [ACCOUNT.a, U.client1],
    );
    expect(client.error).not.toBeNull();
    const coach = await run(
      db,
      U.coachA,
      `insert into public.audit_events (account_id, actor_user_id, action) values ($1, $2, 'client_export')`,
      [ACCOUNT.a, U.coachA],
    );
    expect(coach.error).not.toBeNull();
  });

  it('a coach of the account reads its audit log (allowed), and a coach of account B reads none of it (denied)', async () => {
    const allowed = await run(db, U.coachA, `select action from public.audit_events where account_id = $1`, [ACCOUNT.a]);
    expect(allowed.error).toBeNull();
    expect(allowed.rows.length).toBeGreaterThan(0);
    const denied = await run(db, U.coachB, `select action from public.audit_events where account_id = $1`, [ACCOUNT.a]);
    expect(denied.rows).toHaveLength(0);
  });

  it('the linked client reads its own consent records (allowed); another client and account B read none (denied)', async () => {
    const own = await run(db, U.client1, `select version from public.consent_records where client_id = $1`, [CLIENT.c1]);
    expect(own.rows.length).toBeGreaterThan(0);
    const otherClient = await run(db, U.client2, `select version from public.consent_records where client_id = $1`, [CLIENT.c1]);
    expect(otherClient.rows).toHaveLength(0);
    const otherAccount = await run(db, U.coachB, `select version from public.consent_records where client_id = $1`, [CLIENT.c1]);
    expect(otherAccount.rows).toHaveLength(0);
    const coach = await run(db, U.coachA, `select version from public.consent_records where client_id = $1`, [CLIENT.c1]);
    expect(coach.rows.length).toBeGreaterThan(0);
  });
});
