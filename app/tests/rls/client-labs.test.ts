import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseWithLatest, run } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Blood-work uploads (20261209100000_client_labs.sql). A client adds, sees and removes their own files. The coach of the
// account sees them. No other client and no other account does. The table and the storage bucket both check the folder a
// file sits in, and the table checks the type and size.

let db: PGlite;

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
});

afterAll(async () => {
  await db?.close();
});

const pathFor = (clientId: string, name: string) => `${ACCOUNT.a}/${clientId}/${name}.pdf`;

function addUpload(
  user: string,
  clientId: string,
  storagePath: string,
  overrides: { mime?: string; size?: number; by?: string } = {},
) {
  return run<{ id: string }>(
    db,
    user,
    `insert into public.client_lab_uploads (account_id, client_id, uploaded_by, title, taken_on, storage_path, mime_type, size_bytes)
     values ($1, $2, $3, 'Blood test', '2026-11-01', $4, $5, $6) returning id`,
    [ACCOUNT.a, clientId, overrides.by ?? user, storagePath, overrides.mime ?? 'application/pdf', overrides.size ?? 2048],
  );
}

describe('a client adds blood work', () => {
  it('client 1 adds a file under their own folder', async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c1, 'march'));
    expect(added.error).toBeNull();
    expect(added.rows).toHaveLength(1);
  });

  it('client 1 cannot add a file for client 2 (denied)', async () => {
    const added = await addUpload(U.client1, CLIENT.c2, pathFor(CLIENT.c2, 'spoof'));
    expect(added.error).not.toBeNull();
  });

  it('the uploader must be the signed-in user (denied)', async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c1, 'other-uploader'), { by: U.coachA });
    expect(added.error).not.toBeNull();
  });

  it('a path in another client’s folder is refused by the table', async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c2, 'wrong-folder'));
    expect(added.error).not.toBeNull();
  });

  it('a type other than PDF, JPEG or PNG is refused', async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c1, 'text'), { mime: 'text/plain' });
    expect(added.error).not.toBeNull();
  });

  it('a file over 15 MB is refused', async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c1, 'too-big'), { size: 15 * 1024 * 1024 + 1 });
    expect(added.error).not.toBeNull();
  });
});

describe('who can read and remove an upload', () => {
  let uploadId = '';

  beforeAll(async () => {
    const added = await addUpload(U.client1, CLIENT.c1, pathFor(CLIENT.c1, 'read-me'));
    expect(added.error).toBeNull();
    uploadId = added.rows[0].id;
  });

  it('the coach of the account reads it', async () => {
    const read = await run(db, U.coachA, 'select id from public.client_lab_uploads where id = $1', [uploadId]);
    expect(read.error).toBeNull();
    expect(read.rows).toHaveLength(1);
  });

  it('client 1 reads their own upload', async () => {
    const read = await run(db, U.client1, 'select id from public.client_lab_uploads where id = $1', [uploadId]);
    expect(read.rows).toHaveLength(1);
  });

  it('client 2 of the same account does not read it', async () => {
    const read = await run(db, U.client2, 'select id from public.client_lab_uploads where id = $1', [uploadId]);
    expect(read.rows).toHaveLength(0);
  });

  it('the coach of another account does not read it', async () => {
    const read = await run(db, U.coachB, 'select id from public.client_lab_uploads where id = $1', [uploadId]);
    expect(read.rows).toHaveLength(0);
  });

  it('a client cannot change an upload (denied: no update is granted)', async () => {
    const changed = await run(db, U.client1, 'update public.client_lab_uploads set title = $2 where id = $1', [uploadId, 'Renamed']);
    expect(changed.error).not.toBeNull();
  });

  it('client 2 cannot remove it', async () => {
    const removed = await run(db, U.client2, 'delete from public.client_lab_uploads where id = $1', [uploadId]);
    expect(removed.error).toBeNull();
    expect(removed.affected).toBe(0);
  });

  it('client 1 removes their own upload', async () => {
    const removed = await run(db, U.client1, 'delete from public.client_lab_uploads where id = $1', [uploadId]);
    expect(removed.error).toBeNull();
    expect(removed.affected).toBe(1);
  });
});

describe('the file itself in the client-labs bucket', () => {
  // A function, not a constant: the client ids are filled in by seed(), which runs before these tests.
  const ownFile = () => pathFor(CLIENT.c1, 'stored');

  it('client 1 puts a file in their own folder', async () => {
    const put = await run(db, U.client1, `insert into storage.objects (bucket_id, name) values ('client-labs', $1)`, [ownFile()]);
    expect(put.error).toBeNull();
  });

  it('client 2 cannot put a file in client 1’s folder (denied)', async () => {
    const put = await run(db, U.client2, `insert into storage.objects (bucket_id, name) values ('client-labs', $1)`, [
      pathFor(CLIENT.c1, 'intruder'),
    ]);
    expect(put.error).not.toBeNull();
  });

  it('client 1 reads their own file, client 2 does not', async () => {
    const own = await run<{ name: string }>(db, U.client1, `select name from storage.objects where bucket_id = 'client-labs' and name = $1`, [ownFile()]);
    const other = await run<{ name: string }>(db, U.client2, `select name from storage.objects where bucket_id = 'client-labs' and name = $1`, [ownFile()]);
    expect(own.rows).toHaveLength(1);
    expect(other.rows).toHaveLength(0);
  });

  it('the coach of the account reads it, the coach of another account does not', async () => {
    const coach = await run<{ name: string }>(db, U.coachA, `select name from storage.objects where bucket_id = 'client-labs' and name = $1`, [ownFile()]);
    const stranger = await run<{ name: string }>(db, U.coachB, `select name from storage.objects where bucket_id = 'client-labs' and name = $1`, [ownFile()]);
    expect(coach.rows).toHaveLength(1);
    expect(stranger.rows).toHaveLength(0);
  });
});
