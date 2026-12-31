import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createDatabaseWithLatest, run, superQuery } from './harness';
import { ACCOUNT, CLIENT, U, seed } from './fixtures';

// Photos in a form: a client uploads to their own path, and the answer names the uploads. The database checks that each
// upload is there, is in its own path, is in a listed slot, and has a caption where one is asked for.

let db: PGlite;
let form: string;
let question: string;
let frontC1: string;
let sideC1: string;
let frontC2: string;

const pathFor = (client: string, name: string) => `${ACCOUNT.a}/${client}/${name}`;

const submit = (userId: string, answers: unknown, forDate: string) =>
  run<{ id: string }>(db, userId, 'select public.submit_form($1::uuid, $2::jsonb, $3::date) as id', [form, JSON.stringify({ [question]: answers }), forDate]);

beforeAll(async () => {
  db = await createDatabaseWithLatest();
  await seed(db);
  await superQuery(db, `insert into storage.buckets (id, name) values ('client-media', 'client-media') on conflict do nothing`);
  frontC1 = pathFor(CLIENT.c1, 'front.jpg');
  sideC1 = pathFor(CLIENT.c1, 'side.jpg');
  frontC2 = pathFor(CLIENT.c2, 'front.jpg');
  for (const name of [frontC1, sideC1, frontC2]) {
    await superQuery(db, `insert into storage.objects (bucket_id, name, metadata) values ('client-media', $1, '{"mimetype":"image/jpeg"}')`, [name]);
  }

  form = (await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.forms (account_id, type, title) values ($1, 'daily_habits', 'Progress') returning id`,
    [ACCOUNT.a],
  )).rows[0].id;
  question = (await run<{ id: string }>(
    db,
    U.coachA,
    `insert into public.form_questions (account_id, form_id, position, type, label, required, options, config)
     values ($1, $2, 0, 'photo', 'Progress photos', true, '["Front","Side"]'::jsonb, '{"count":1,"captions":"required"}'::jsonb)
     returning id`,
    [ACCOUNT.a, form],
  )).rows[0].id;
  await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid, $3::uuid])', [form, CLIENT.c1, CLIENT.c2]);
});

afterAll(async () => {
  await db?.close();
});

describe('a client sends photos with the form', () => {
  it('accepts an upload of their own, in a listed slot, with a caption', async () => {
    const result = await submit(U.client1, [{ slot: 'Front', path: frontC1, caption: 'morning' }], '2026-11-23');
    expect(result.error).toBeNull();
    const stored = await superQuery<{ value_json: unknown }>(
      db,
      'select value_json from public.form_answers where submission_id = $1',
      [result.rows[0].id],
    );
    expect(stored[0].value_json).toEqual([{ slot: 'Front', path: frontC1, caption: 'morning' }]);
  });

  it('refuses a photo that is not in the bucket (denied)', async () => {
    const result = await submit(U.client1, [{ slot: 'Front', path: pathFor(CLIENT.c1, 'missing.jpg'), caption: 'x' }], '2026-11-24');
    expect(result.error).toContain('photo_missing');
  });

  it('refuses a photo from another client’s path (denied)', async () => {
    const result = await submit(U.client1, [{ slot: 'Front', path: frontC2, caption: 'x' }], '2026-11-25');
    expect(result.error).toContain('invalid_answer');
  });

  it('refuses a slot that is not on the question (denied)', async () => {
    const result = await submit(U.client1, [{ slot: 'Back', path: sideC1, caption: 'x' }], '2026-11-26');
    expect(result.error).toContain('invalid_answer');
  });

  it('refuses a missing caption where captions are required (denied)', async () => {
    const result = await submit(U.client1, [{ slot: 'Side', path: sideC1, caption: '   ' }], '2026-11-27');
    expect(result.error).toContain('invalid_answer');
  });

  it('refuses an empty list where a photo is required (denied)', async () => {
    const result = await submit(U.client1, [], '2026-11-28');
    expect(result.error).toContain('answer_required');
  });

  it('refuses more than twenty photos (denied)', async () => {
    const many = Array.from({ length: 21 }, () => ({ slot: 'Front', path: frontC1, caption: 'x' }));
    const result = await submit(U.client1, many, '2026-11-29');
    expect(result.error).toContain('invalid_answer');
  });
});

describe('who can see the uploads', () => {
  it('a client sees their own upload and not another client’s (denied)', async () => {
    const own = await run(db, U.client1, 'select name from storage.objects where bucket_id = $1', ['client-media']);
    expect(own.rows.map((row) => row.name as string)).toContain(frontC1);
    const other = await run(db, U.client1, 'select name from storage.objects where name = $1', [frontC2]);
    expect(other.rows).toHaveLength(0);
  });

  it('the coach of the account can read the answer that names the upload', async () => {
    const coach = await run(db, U.coachA, 'select value_json from public.form_answers where question_id = $1', [question]);
    expect(coach.rows.length).toBeGreaterThan(0);
    const outsider = await run(db, U.coachB, 'select value_json from public.form_answers where question_id = $1', [question]);
    expect(outsider.rows).toHaveLength(0);
  });
});

describe('videos in a form, next to the photos', () => {
  let videoForm: string;
  let videoQuestion: string;
  let walkC1: string;

  beforeAll(async () => {
    walkC1 = pathFor(CLIENT.c1, 'walk.mp4');
    await superQuery(db, `insert into storage.objects (bucket_id, name, metadata) values ('client-media', $1, '{"mimetype":"video/mp4"}')`, [walkC1]);
    videoForm = (await run<{ id: string }>(
      db,
      U.coachA,
      `insert into public.forms (account_id, type, title) values ($1, 'daily_habits', 'Walk') returning id`,
      [ACCOUNT.a],
    )).rows[0].id;
    videoQuestion = (await run<{ id: string }>(
      db,
      U.coachA,
      `insert into public.form_questions (account_id, form_id, position, type, label, required, options, config)
       values ($1, $2, 0, 'video', 'Walk video', true, '["Front"]'::jsonb, '{"count":1,"captions":"off"}'::jsonb)
       returning id`,
      [ACCOUNT.a, videoForm],
    )).rows[0].id;
    await run(db, U.coachA, 'select public.assign_form($1::uuid, array[$2::uuid])', [videoForm, CLIENT.c1]);
  });

  const submitVideo = (answers: unknown, forDate: string) =>
    run<{ id: string }>(
      db,
      U.client1,
      'select public.submit_form($1::uuid, $2::jsonb, $3::date) as id',
      [videoForm, JSON.stringify({ [videoQuestion]: answers }), forDate],
    );

  it('accepts a clip of their own in a listed spot', async () => {
    const result = await submitVideo([{ slot: 'Front', path: walkC1 }], '2026-11-23');
    expect(result.error).toBeNull();
    const stored = await superQuery<{ value_json: unknown }>(db, 'select value_json from public.form_answers where submission_id = $1', [result.rows[0].id]);
    expect(stored[0].value_json).toEqual([{ slot: 'Front', path: walkC1 }]);
  });

  it('refuses a clip that is not in the bucket (denied)', async () => {
    const result = await submitVideo([{ slot: 'Front', path: pathFor(CLIENT.c1, 'missing.mp4') }], '2026-11-24');
    expect(result.error).toContain('photo_missing');
  });

  it('refuses more than five clips (denied)', async () => {
    const many = Array.from({ length: 6 }, () => ({ slot: 'Front', path: walkC1 }));
    const result = await submitVideo(many, '2026-11-25');
    expect(result.error).toContain('invalid_answer');
  });

  it('a coach can publish a weekly check-in with a video question', async () => {
    const items = [{ type: 'video', label: 'Walk video', config: { count: 1, captions: 'off' } }];
    const result = await run<{ id: string }>(db, U.coachA, 'select public.publish_check_in_form($1::text, $2::jsonb) as id', ['Weekly with video', JSON.stringify(items)]);
    expect(result.error).toBeNull();
    expect(result.rows[0].id).toBeTruthy();
  });
});
