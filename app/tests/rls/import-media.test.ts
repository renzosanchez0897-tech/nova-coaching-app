import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';
import { MIGRATIONS_DIR, asSuperuser, createDatabase, run, superQuery } from './harness';

// Build step 4: the storage buckets, their policies, and the function that records a verified photo
// (20261119130000_import_media.sql). The harness's storage stub stands in for Supabase storage.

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

beforeAll(async () => {
  db = await createDatabase();
  for (const file of MIGRATIONS) {
    await asSuperuser(db);
    await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  await seed(db);
  fx.batch = await one(
    `insert into public.import_batches (account_id, created_by, source, status, applied_at) values ($1, $2, 'media-test', 'applied', now()) returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  fx.draftBatch = await one(
    `insert into public.import_batches (account_id, created_by, source, status) values ($1, $2, 'media-test-draft', 'dry_run') returning id`,
    [ACCOUNT.a, U.ownerA],
  );
  fx.submission = await one(
    `insert into public.imported_submissions (account_id, client_id, kind, form_title, submitted_on, import_source, external_id, import_batch_id)
     values ($1, $2, 'check_in', 'Weekly check-in', '2026-09-07', 'media-test', 'CI-1', $3) returning id`,
    [ACCOUNT.a, CLIENT.c1, fx.batch],
  );
});

afterAll(async () => {
  await db?.close();
});

const objectName = (account: string, client: string, file = 'week1.png') => `${account}/${client}/${file}`;

describe('the buckets are private and carry the limits', () => {
  it('client-media: private, 15 MB, jpeg, png and webp only; import-uploads: private, zip only', async () => {
    const rows = await superQuery<{ id: string; public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      db,
      `select id, public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id in ('client-media', 'import-uploads') order by id`,
    );
    expect(rows).toEqual([
      { id: 'client-media', public: false, file_size_limit: '15728640', allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'] },
      { id: 'import-uploads', public: false, file_size_limit: '209715200', allowed_mime_types: ['application/zip'] },
    ]);
  });
});

describe('storage: only a coach of the owning account can read, write or delete its folder', () => {
  it('a coach of the account can write into its client\'s folder (allowed)', async () => {
    const added = await run(
      db,
      U.coachA,
      `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`,
      [objectName(ACCOUNT.a, CLIENT.c1), U.coachA],
    );
    expect(added.error).toBeNull();
    const read = await run(db, U.coachA, `select name from storage.objects where bucket_id = 'client-media' and name = $1`, [objectName(ACCOUNT.a, CLIENT.c1)]);
    expect(read.rows).toHaveLength(1);
  });

  it('a path that names a client of another account is refused, and a folder that is not a uuid is refused', async () => {
    const otherClient = await run(
      db,
      U.coachA,
      `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`,
      [objectName(ACCOUNT.a, CLIENT.cB), U.coachA],
    );
    expect(otherClient.error).toContain('row-level security');
    const notUuid = await run(
      db,
      U.coachA,
      `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`,
      [`not-a-folder/${CLIENT.c1}/x.png`, U.coachA],
    );
    expect(notUuid.error).toContain('row-level security');
  });

  it('a coach of account B cannot read, write or delete account A\'s objects (denied)', async () => {
    const write = await run(
      db,
      U.coachB,
      `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`,
      [objectName(ACCOUNT.a, CLIENT.c1, 'from-b.png'), U.coachB],
    );
    expect(write.error).toContain('row-level security');
    const read = await run(db, U.coachB, `select name from storage.objects where bucket_id = 'client-media' and name like $1`, [`${ACCOUNT.a}/%`]);
    expect(read.rows).toHaveLength(0);
    const remove = await run(db, U.coachB, `delete from storage.objects where bucket_id = 'client-media' and name like $1`, [`${ACCOUNT.a}/%`]);
    expect(remove.affected).toBe(0);
  });

  it('a client gets no access to any media object, including its own (denied); anon sees none', async () => {
    const read = await run(db, U.client1, `select name from storage.objects where bucket_id = 'client-media'`);
    expect(read.rows).toHaveLength(0);
    const write = await run(
      db,
      U.client1,
      `insert into storage.objects (bucket_id, name, owner) values ('client-media', $1, $2)`,
      [objectName(ACCOUNT.a, CLIENT.c1, 'client.png'), U.client1],
    );
    expect(write.error).toContain('row-level security');
    const anon = await run(db, null, `select name from storage.objects where bucket_id = 'client-media'`);
    expect(anon.rows).toHaveLength(0);
  });

  it('the import zip bucket follows the same rule: the owner writes its own folder, another coach cannot', async () => {
    const own = await run(db, U.ownerA, `insert into storage.objects (bucket_id, name, owner) values ('import-uploads', $1, $2)`, [`${ACCOUNT.a}/import.zip`, U.ownerA]);
    expect(own.error).toBeNull();
    const other = await run(db, U.coachB, `insert into storage.objects (bucket_id, name, owner) values ('import-uploads', $1, $2)`, [`${ACCOUNT.a}/other.zip`, U.coachB]);
    expect(other.error).toContain('row-level security');
    const client = await run(db, U.client1, `select name from storage.objects where bucket_id = 'import-uploads'`);
    expect(client.rows).toHaveLength(0);
  });

  it('the owner can delete its own object (allowed)', async () => {
    const removed = await run(db, U.coachA, `delete from storage.objects where bucket_id = 'client-media' and name = $1`, [objectName(ACCOUNT.a, CLIENT.c1)]);
    expect(removed.affected).toBe(1);
  });
});

describe('import_media_record: writes the photo row and its log together, only for a verified file', () => {
  it('records a photo for a check-in of the account, and logs it (allowed)', async () => {
    const path = objectName(ACCOUNT.a, CLIENT.c1, 'recorded.webp');
    const recorded = await run<{ id: string }>(
      db,
      U.ownerA,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-1', $3, 'image/webp', 2048, 7) as id`,
      [ACCOUNT.a, fx.batch, path],
    );
    expect(recorded.error).toBeNull();
    const id = recorded.rows[0].id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const row = await superQuery<{ client_id: string; storage_path: string; mime_type: string }>(
      db,
      'select client_id, storage_path, mime_type from public.check_in_media where id = $1',
      [id],
    );
    expect(row).toEqual([{ client_id: CLIENT.c1, storage_path: path, mime_type: 'image/webp' }]);
    const log = await superQuery<{ table_name: string; message: string }>(
      db,
      `select table_name, message from public.import_batch_rows where record_id = $1`,
      [id],
    );
    expect(log).toEqual([{ table_name: 'check_in_media', message: 'check_in_media.csv row 7' }]);
    fx.recorded = id;
  });

  it('refuses a path in another client\'s folder, a type outside the three, a size outside 1 byte to 15 MB, and a draft batch', async () => {
    const wrongClient = await run(
      db,
      U.ownerA,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-2', $3, 'image/png', 10, 8) as id`,
      [ACCOUNT.a, fx.batch, objectName(ACCOUNT.a, CLIENT.cB)],
    );
    expect(wrongClient.error).toContain('invalid_input');
    const gif = await run(
      db,
      U.ownerA,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-3', $3, 'image/gif', 10, 9) as id`,
      [ACCOUNT.a, fx.batch, objectName(ACCOUNT.a, CLIENT.c1, 'gif.gif')],
    );
    expect(gif.error).toContain('invalid_input');
    const tooBig = await run(
      db,
      U.ownerA,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-4', $3, 'image/png', 15728641, 10) as id`,
      [ACCOUNT.a, fx.batch, objectName(ACCOUNT.a, CLIENT.c1, 'big.png')],
    );
    expect(tooBig.error).toContain('invalid_input');
    const draft = await run(
      db,
      U.ownerA,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-5', $3, 'image/png', 10, 11) as id`,
      [ACCOUNT.a, fx.draftBatch, objectName(ACCOUNT.a, CLIENT.c1, 'draft.png')],
    );
    expect(draft.error).toContain('not_found');
  });

  it('a coach of account B cannot record a photo into account A (denied)', async () => {
    const result = await run(
      db,
      U.coachB,
      `select public.import_media_record($1, $2, 'media-test', 'CI-1', 'MED-6', $3, 'image/png', 10, 12) as id`,
      [ACCOUNT.a, fx.batch, objectName(ACCOUNT.a, CLIENT.c1, 'b.png')],
    );
    expect(result.error).toContain('not_allowed');
  });

  it('import_media_paths lists the storage paths one batch created, for a rollback to remove', async () => {
    const paths = await run<{ import_media_paths: string[] }>(db, U.ownerA, 'select public.import_media_paths($1) as import_media_paths', [fx.batch]);
    expect(paths.error).toBeNull();
    expect(paths.rows[0].import_media_paths).toEqual([objectName(ACCOUNT.a, CLIENT.c1, 'recorded.webp')]);
    const other = await run(db, U.coachB, 'select public.import_media_paths($1) as import_media_paths', [fx.batch]);
    expect(other.error).toContain('not_allowed');
  });
});
