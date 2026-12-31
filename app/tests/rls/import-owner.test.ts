import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';
import { pgRpc } from '../import/adapters';

// Owner only. The import actions (import_apply, import_rollback, import_media_record, import_media_paths) and the
// import-uploads bucket belong to the account owner. A team coach (active membership, role coach) is refused by each,
// and the owner is allowed. client-media stays readable by a team coach. Migrations through 20261119130000_import_media.sql.

const MIGRATIONS = [
  '20261118110000_supplements_habits.sql',
  '20261118120000_privacy_supplements_habits.sql',
  '20261118130000_supplements_habits_fixes.sql',
  '20261119100000_import_schema.sql',
  '20261119110000_import_history.sql',
  '20261119120000_import_apply.sql',
  '20261119130000_import_media.sql',
  '20261119140000_import_extensions.sql',
  '20261119150000_client_settings.sql',
  '20261119160000_hide_import_ids.sql',
  '20261119180000_food_aliases.sql',
];

let db: PGlite;
const fx: Record<string, string> = {};

async function one(sql: string, params: unknown[] = []): Promise<string> {
  return (await superQuery<{ id: string }>(db, sql, params))[0].id;
}

// A payload with one new client and no other rows. Every key the apply reads is present, as the planner sends it.
const clientPayload = (externalId: string) => ({
  meal_plans: [], nutrition_logs: [], workout_logs: [], supplements: [], body_metrics: [], check_ins: [],
  check_in_answers: [], intakes: [], intake_answers: [], exercises: [], programs: [], nutrition_targets: [],
  clients: [{
    row: 2, external_id: externalId, name: 'Owner Made', email: null, phone: null, birth_date: '1991-01-01',
    sex: null, start_date: null, goal: null, package: null, unit_pref: 'kg', timezone: null, needs_dob: false,
  }],
});

const applyArgs = (source: string, externalId: string) => ({
  p_account: ACCOUNT.a,
  p_source: source,
  p_file_name: 'owner.zip',
  p_payload: clientPayload(externalId),
  p_coach_confirmed: true,
  p_allow_under18: [],
});

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  // A batch with an imported check-in, as an earlier import would leave them.
  fx.batch = await one(
    `insert into public.import_batches (account_id, created_by, source, status, applied_at) values ($1, $2, 'owner-media', 'applied', now()) returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  await superQuery(
    db,
    `insert into public.imported_submissions (account_id, client_id, kind, form_title, submitted_on, import_source, external_id, import_batch_id)
     values ($1, $2, 'check_in', 'Weekly check-in', '2026-09-07', 'owner-media', 'CI-1', $3)`,
    [ACCOUNT.a, CLIENT.c1, fx.batch],
  );
});

afterAll(async () => {
  await db?.close();
});

describe('import_apply: the owner applies, a team coach is refused', () => {
  it('a team coach is refused by import_apply (not_allowed), and writes nothing', async () => {
    const result = await pgRpc(db, U.coachA)('import_apply', applyArgs('owner-apply', 'OWN-COACH'));
    expect(result.error?.message).toBe('not_allowed');
    const written = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.clients where account_id = $1 and external_id = 'OWN-COACH'`,
      [ACCOUNT.a],
    );
    expect(written[0].n).toBe(0);
  });

  it('the owner is allowed: the apply runs and the batch is applied', async () => {
    const result = await pgRpc(db, U.ownerA)('import_apply', applyArgs('owner-apply', 'OWN-OWNER'));
    expect(result.error).toBeNull();
    const batchId = (result.data as { batch_id: string }).batch_id;
    fx.applied = batchId;
    const batch = await superQuery<{ status: string }>(db, 'select status from public.import_batches where id = $1', [batchId]);
    expect(batch[0].status).toBe('applied');
  });
});

describe('import_rollback: the owner rolls back, a team coach is refused', () => {
  it('a team coach is refused by import_rollback (not_allowed), and the batch and its client stay', async () => {
    const result = await pgRpc(db, U.coachA)('import_rollback', { p_batch: fx.applied });
    expect(result.error?.message).toBe('not_allowed');
    const batch = await superQuery<{ status: string }>(db, 'select status from public.import_batches where id = $1', [fx.applied]);
    expect(batch[0].status).toBe('applied');
    const kept = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.clients where account_id = $1 and external_id = 'OWN-OWNER'`,
      [ACCOUNT.a],
    );
    expect(kept[0].n).toBe(1);
  });

  it('the owner is allowed: the batch is rolled back and its client goes', async () => {
    const result = await pgRpc(db, U.ownerA)('import_rollback', { p_batch: fx.applied });
    expect(result.error).toBeNull();
    const batch = await superQuery<{ status: string }>(db, 'select status from public.import_batches where id = $1', [fx.applied]);
    expect(batch[0].status).toBe('rolled_back');
    const gone = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from public.clients where account_id = $1 and external_id = 'OWN-OWNER'`,
      [ACCOUNT.a],
    );
    expect(gone[0].n).toBe(0);
  });
});

describe('import_media_record and import_media_paths: the owner only', () => {
  let photo = '';
  beforeAll(() => {
    // Set at run time: seed() fills in the client ids after this file is collected.
    photo = `${ACCOUNT.a}/${CLIENT.c1}/owner-recorded.webp`;
  });
  const recordSql = `select public.import_media_record($1, $2, 'owner-media', 'CI-1', 'OWN-MED-1', $3, 'image/webp', 2048, 7) as id`;

  it('a team coach is refused by import_media_record (not_allowed), and no photo row is written', async () => {
    const result = await run(db, U.coachA, recordSql, [ACCOUNT.a, fx.batch, photo]);
    expect(result.error).toContain('not_allowed');
    const rows = await superQuery<{ n: number }>(db, 'select count(*)::int as n from public.check_in_media where storage_path = $1', [photo]);
    expect(rows[0].n).toBe(0);
  });

  it('the owner is allowed by import_media_record: the photo row is written for the client', async () => {
    const result = await run(db, U.ownerA, recordSql, [ACCOUNT.a, fx.batch, photo]);
    expect(result.error).toBeNull();
    const rows = await superQuery<{ client_id: string }>(db, 'select client_id from public.check_in_media where storage_path = $1', [photo]);
    expect(rows).toEqual([{ client_id: CLIENT.c1 }]);
  });

  it('a team coach is refused by import_media_paths (not_allowed)', async () => {
    const result = await run(db, U.coachA, 'select public.import_media_paths($1) as import_media_paths', [fx.batch]);
    expect(result.error).toContain('not_allowed');
  });

  it('the owner is allowed by import_media_paths and gets the path the batch recorded', async () => {
    const result = await run<{ import_media_paths: string[] }>(db, U.ownerA, 'select public.import_media_paths($1) as import_media_paths', [fx.batch]);
    expect(result.error).toBeNull();
    expect(result.rows[0].import_media_paths).toEqual([photo]);
  });
});

describe('import-uploads bucket: the owner only, for select, insert and delete', () => {
  const seeded = `${ACCOUNT.a}/owner-seed.zip`;
  const upload = `${ACCOUNT.a}/owner-upload.zip`;

  beforeAll(async () => {
    await superQuery(db, `insert into storage.objects (bucket_id, name, owner) values ('import-uploads', $1, $2)`, [seeded, U.ownerA]);
  });

  it('select: a team coach sees no import-uploads object; the owner sees it', async () => {
    const coach = await run(db, U.coachA, `select name from storage.objects where bucket_id = 'import-uploads' and name = $1`, [seeded]);
    expect(coach.rows).toHaveLength(0);
    const owner = await run(db, U.ownerA, `select name from storage.objects where bucket_id = 'import-uploads' and name = $1`, [seeded]);
    expect(owner.rows).toHaveLength(1);
  });

  it('insert: a team coach is refused (row-level security); the owner is allowed', async () => {
    const coach = await run(db, U.coachA, `insert into storage.objects (bucket_id, name, owner) values ('import-uploads', $1, $2)`, [upload, U.coachA]);
    expect(coach.error).toContain('row-level security');
    const owner = await run(db, U.ownerA, `insert into storage.objects (bucket_id, name, owner) values ('import-uploads', $1, $2)`, [upload, U.ownerA]);
    expect(owner.error).toBeNull();
  });

  it('delete: a team coach removes nothing; the owner removes the object', async () => {
    const coach = await run(db, U.coachA, `delete from storage.objects where bucket_id = 'import-uploads' and name = $1`, [upload]);
    expect(coach.affected).toBe(0);
    const stillThere = await superQuery<{ n: number }>(
      db,
      `select count(*)::int as n from storage.objects where bucket_id = 'import-uploads' and name = $1`,
      [upload],
    );
    expect(stillThere[0].n).toBe(1);
    const owner = await run(db, U.ownerA, `delete from storage.objects where bucket_id = 'import-uploads' and name = $1`, [upload]);
    expect(owner.affected).toBe(1);
  });
});

describe('client-media stays coach-readable: a team coach can read a client photo', () => {
  let photo = '';

  beforeAll(async () => {
    // Set at run time: seed() fills in the client ids after this file is collected.
    photo = `${ACCOUNT.a}/${CLIENT.c1}/readable.png`;
    await superQuery(db, `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`, [photo, U.coachA]);
  });

  it('a team coach of the account can read the client photo (select)', async () => {
    const read = await run(db, U.coachA, `select name from storage.objects where bucket_id = 'client-media' and name = $1`, [photo]);
    expect(read.error).toBeNull();
    expect(read.rows).toHaveLength(1);
  });

  it('the owner can read it too, and a coach of another account cannot', async () => {
    const owner = await run(db, U.ownerA, `select name from storage.objects where bucket_id = 'client-media' and name = $1`, [photo]);
    expect(owner.rows).toHaveLength(1);
    const other = await run(db, U.coachB, `select name from storage.objects where bucket_id = 'client-media' and name = $1`, [photo]);
    expect(other.rows).toHaveLength(0);
  });
});
