import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabase, id, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// U4 documents. Each denied case sits next to an allowed case for the same table, function or storage object.

let db: PGlite;

const DOC_SHARED = id('d', 1); // account A, shared with client 1
const DOC_PRIVATE = id('d', 2); // account A, not shared with anyone
const DOC_B = id('d', 3); // account B, shared with client B

const pathOf = (account: string, doc: string) => `${account}/${doc}.pdf`;
const PATH_SHARED = pathOf(ACCOUNT.a, DOC_SHARED);
const PATH_PRIVATE = pathOf(ACCOUNT.a, DOC_PRIVATE);
const PATH_B = pathOf(ACCOUNT.b, DOC_B);

const insertDocument = (user: string, docId: string, account: string, title: string, sizeBytes = 1000, mime = 'application/pdf') =>
  run(
    db,
    user,
    `insert into public.documents (id, account_id, title, storage_path, mime_type, size_bytes, created_by)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [docId, account, title, pathOf(account, docId), mime, sizeBytes, user],
  );

const putObject = (user: string, name: string) =>
  run(db, user, `insert into storage.objects (bucket_id, name) values ('coach-documents', $1)`, [name]);

const readObject = (user: string, name: string) =>
  run<{ name: string }>(db, user, `select name from storage.objects where bucket_id = 'coach-documents' and name = $1`, [name]);

const share = (user: string, docId: string, clientIds: string[]) =>
  run<{ n: number }>(db, user, 'select public.share_document($1::uuid, $2::uuid[]) as n', [docId, `{${clientIds.join(',')}}`]);

const unshare = (user: string, docId: string, clientId: string) =>
  run(db, user, 'select public.unshare_document($1::uuid, $2::uuid)', [docId, clientId]);

beforeAll(async () => {
  db = await createDatabase();
  await seed(db);

  // Allowed setup: coaches create their own documents and their own storage objects.
  expect((await insertDocument(U.coachA, DOC_SHARED, ACCOUNT.a, 'Plan cover')).error).toBeNull();
  expect((await insertDocument(U.coachA, DOC_PRIVATE, ACCOUNT.a, 'Private notes')).error).toBeNull();
  expect((await insertDocument(U.coachB, DOC_B, ACCOUNT.b, 'Account B document')).error).toBeNull();
  expect((await putObject(U.coachA, PATH_SHARED)).error).toBeNull();
  expect((await putObject(U.coachA, PATH_PRIVATE)).error).toBeNull();
  expect((await putObject(U.coachB, PATH_B)).error).toBeNull();
  expect((await share(U.coachA, DOC_SHARED, [CLIENT.c1])).error).toBeNull();
});

afterAll(async () => {
  await db?.close();
});

describe('the bucket is private and limited to PDFs of 10 MB', () => {
  it('stores coach-documents as a private bucket with the size and type limits', async () => {
    const rows = await superQuery<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      db,
      `select public, file_size_limit::text as file_size_limit, allowed_mime_types from storage.buckets where id = 'coach-documents'`,
    );
    expect(rows).toEqual([{ public: false, file_size_limit: '10485760', allowed_mime_types: ['application/pdf'] }]);
  });
});

describe('document rules: title, PDF type and size are enforced in the table', () => {
  it('a valid PDF of 10 MB is accepted, and one byte more is refused', async () => {
    const at = await insertDocument(U.coachA, id('d', 10), ACCOUNT.a, 'Exactly 10 MB', 10485760);
    expect(at.error).toBeNull();
    const over = await insertDocument(U.coachA, id('d', 11), ACCOUNT.a, 'Too big', 10485761);
    expect(over.error).not.toBeNull();
  });

  it('a file that is not a PDF is refused, and a blank title is refused', async () => {
    const notPdf = await insertDocument(U.coachA, id('d', 12), ACCOUNT.a, 'Text file', 1000, 'text/plain');
    expect(notPdf.error).not.toBeNull();
    const blank = await insertDocument(U.coachA, id('d', 13), ACCOUNT.a, '   ', 1000);
    expect(blank.error).not.toBeNull();
  });
});

describe('coaches: a coach of account B cannot read or share account A documents', () => {
  it('reads its own documents (allowed) and none of account A (denied)', async () => {
    const own = await run(db, U.coachA, 'select id from public.documents where account_id = $1', [ACCOUNT.a]);
    expect(own.rows.length).toBeGreaterThan(0);
    const other = await run(db, U.coachB, 'select id from public.documents where account_id = $1', [ACCOUNT.a]);
    expect(other.rows).toHaveLength(0);
    const ownB = await run(db, U.coachB, 'select id from public.documents where id = $1', [DOC_B]);
    expect(ownB.rows).toHaveLength(1);
  });

  it('cannot share an account A document (denied), while the account A coach can (allowed)', async () => {
    const denied = await share(U.coachB, DOC_SHARED, [CLIENT.cB]);
    expect(denied.error).toContain('not_allowed');
    const allowed = await share(U.coachA, DOC_SHARED, [CLIENT.c2]);
    expect(allowed.error).toBeNull();
    await unshare(U.coachA, DOC_SHARED, CLIENT.c2);
  });

  it('cannot unshare an account A document (denied)', async () => {
    const r = await unshare(U.coachB, DOC_SHARED, CLIENT.c1);
    expect(r.error).toContain('not_allowed');
    expect(await superQuery(db, 'select 1 from public.document_shares where document_id = $1 and client_id = $2', [DOC_SHARED, CLIENT.c1])).toHaveLength(1);
  });

  it('cannot read an account A stored object (denied), while the account A coach can (allowed)', async () => {
    const denied = await readObject(U.coachB, PATH_SHARED);
    expect(denied.rows).toHaveLength(0);
    const allowed = await readObject(U.coachA, PATH_SHARED);
    expect(allowed.rows).toHaveLength(1);
  });

  it('cannot write an object into account A folder (denied), while its own folder is allowed', async () => {
    const denied = await putObject(U.coachB, pathOf(ACCOUNT.a, id('d', 20)));
    expect(denied.error).not.toBeNull();
    const allowed = await putObject(U.coachB, pathOf(ACCOUNT.b, id('d', 21)));
    expect(allowed.error).toBeNull();
  });
});

describe('clients read only the documents shared with them', () => {
  it('the client a document is shared with reads it (allowed); a client it is not shared with does not (denied)', async () => {
    const shared = await run(db, U.client1, 'select id from public.documents where id = $1', [DOC_SHARED]);
    expect(shared.rows).toHaveLength(1);
    const notShared = await run(db, U.client2, 'select id from public.documents where id = $1', [DOC_SHARED]);
    expect(notShared.rows).toHaveLength(0);
  });

  it('a client does not read an unshared document of its own account (denied)', async () => {
    const r = await run(db, U.client1, 'select id from public.documents where id = $1', [DOC_PRIVATE]);
    expect(r.rows).toHaveLength(0);
  });

  it('a client of another account reads none of account A documents (denied)', async () => {
    const r = await run(db, U.clientB, 'select id from public.documents where account_id = $1', [ACCOUNT.a]);
    expect(r.rows).toHaveLength(0);
    const own = await run(db, U.clientB, 'select id from public.documents where id = $1', [DOC_B]);
    expect(own.rows).toHaveLength(0);
  });

  it('the client a document is shared with reads its stored object (allowed); a second client does not (denied)', async () => {
    const allowed = await readObject(U.client1, PATH_SHARED);
    expect(allowed.rows).toHaveLength(1);
    const denied = await readObject(U.client2, PATH_SHARED);
    expect(denied.rows).toHaveLength(0);
  });

  it('a client does not read the stored object of an unshared document (denied)', async () => {
    const r = await readObject(U.client1, PATH_PRIVATE);
    expect(r.rows).toHaveLength(0);
  });
});

describe('clients cannot insert documents, shares or objects, and cannot share', () => {
  it('a client cannot insert a document (denied)', async () => {
    const r = await insertDocument(U.client1, id('d', 30), ACCOUNT.a, 'Sneaky');
    expect(r.error).not.toBeNull();
  });

  it('a client cannot insert a share (denied), and a coach share through the function still works (allowed)', async () => {
    const direct = await run(
      db,
      U.client1,
      'insert into public.document_shares (document_id, client_id, account_id) values ($1, $2, $3)',
      [DOC_PRIVATE, CLIENT.c1, ACCOUNT.a],
    );
    expect(direct.error).not.toBeNull();
    const viaFunction = await share(U.coachA, DOC_PRIVATE, [CLIENT.c1]);
    expect(viaFunction.error).toBeNull();
    await unshare(U.coachA, DOC_PRIVATE, CLIENT.c1);
  });

  it('a client cannot call share_document for its own document (denied)', async () => {
    const r = await share(U.client1, DOC_PRIVATE, [CLIENT.c1]);
    expect(r.error).toContain('not_allowed');
  });

  it('a client cannot write a stored object (denied)', async () => {
    const r = await putObject(U.client1, pathOf(ACCOUNT.a, id('d', 31)));
    expect(r.error).not.toBeNull();
  });

  it('a client cannot update a document (no rows change)', async () => {
    const r = await run(db, U.client1, 'update public.documents set title = $1 where id = $2', ['Hijacked', DOC_SHARED]);
    expect(r.affected).toBe(0);
    expect(await superQuery(db, 'select title from public.documents where id = $1', [DOC_SHARED])).toEqual([{ title: 'Plan cover' }]);
  });
});

describe('sharing stays inside the document account', () => {
  it('a coach cannot share with a client of another account (denied), and can share with its own client (allowed)', async () => {
    const denied = await share(U.coachA, DOC_SHARED, [CLIENT.cB]);
    expect(denied.error).toContain('client_not_in_account');
    const allowed = await share(U.coachA, DOC_SHARED, [CLIENT.c2]);
    expect(allowed.error).toBeNull();
    await unshare(U.coachA, DOC_SHARED, CLIENT.c2);
  });

  it('a coach cannot unshare a client of another account (denied)', async () => {
    const r = await unshare(U.coachA, DOC_SHARED, CLIENT.cB);
    expect(r.error).toContain('client_not_in_account');
  });

  it('a coach cannot insert a share directly (denied): the share functions are the only writers', async () => {
    const r = await run(
      db,
      U.coachA,
      'insert into public.document_shares (document_id, client_id, account_id) values ($1, $2, $3)',
      [DOC_PRIVATE, CLIENT.c1, ACCOUNT.a],
    );
    expect(r.error).not.toBeNull();
  });

  it('the composite keys refuse a share whose client and document are in different accounts, even for the superuser', async () => {
    // The superuser bypasses grants and RLS, so only the foreign keys can refuse this row.
    await expect(
      superQuery(db, 'insert into public.document_shares (document_id, client_id, account_id) values ($1, $2, $3)', [DOC_B, CLIENT.c1, ACCOUNT.a]),
    ).rejects.toThrow();
  });
});
