# Brief: supplements and habits (U9, part 1)

Status: draft, 2026-11-18. Defaults chosen by agent 1 from the upgrade plan. The user reviews them before the hosted run.

## 1. Goal

Coaches keep a library of supplements and habits for their account. They assign them to clients with a dose, timing and dates. Clients tick them off each day. Logs need the client's consent, the same as meals. Deleting or exporting a client covers the new rows.

Not in this job: metric charts, USDA import, medical claims or advice. Keep the disclaimer on every page the feature adds.

## 2. Ground rules

- Migrations: add a new file. Never edit old migrations. Name it `supabase/migrations/20261118110000_supplements_habits.sql`. Wrap it in one transaction (`begin;` ... `commit;`).
- Follow the patterns in `20261117100000_nutrition.sql` and `20261112100000_privacy.sql`: RPC-only writers for logs, `security definer` with `set search_path = ''`, helpers `is_coach_of(account_id)` and `my_client_id()`.
- Never touch the hosted Supabase project. The user approves each hosted run.
- Never type or paste passwords, keys or tokens.
- Do not put health values in audit rows.

## 3. Data model

### Supplements (coach library)
- `supplements`: id uuid pk; account_id uuid not null references accounts; name text not null (1 to 80 chars); default_dose text (max 80); notes text (max 500); created_by uuid; created_at timestamptz default now(). Unique on (account_id, lower(name)).
- `supplement_assignments`: id uuid pk; account_id uuid not null; client_id uuid not null references clients; supplement_id uuid not null references supplements; dose text not null (1 to 80); timing text (max 80, for example "with breakfast"); starts_on date not null; ends_on date (null means open); created_by uuid; created_at. Check: ends_on is null or ends_on >= starts_on.

### Habits (coach library)
- `habits`: id uuid pk; account_id uuid not null; name text not null (1 to 80); description text (max 300); created_by uuid; created_at. Unique on (account_id, lower(name)).
- `habit_assignments`: id uuid pk; account_id uuid not null; client_id uuid not null references clients; habit_id uuid not null references habits; starts_on date not null; ends_on date; created_by uuid; created_at. Same date check.

### Logs (written only by RPCs)
- `supplement_logs`: id uuid pk; account_id; client_id; assignment_id uuid not null references supplement_assignments; log_date date not null; taken boolean not null; created_at. Unique on (assignment_id, log_date).
- `habit_logs`: id uuid pk; account_id; client_id; assignment_id uuid not null references habit_assignments; log_date date not null; done boolean not null; created_at. Unique on (assignment_id, log_date).

Streaks are computed in the app from the logs. Do not store them.

## 4. Access rules (RLS)

- Library tables (`supplements`, `habits`): a coach of the account can select, insert, update and delete. Coaches of other accounts see nothing. Clients see nothing directly.
- Assignment tables: a coach of the account can select, insert, update and delete. The linked client can select their own rows (`client_id = my_client_id()`). No direct insert, update or delete for clients.
- Log tables: a coach of the account can select. The linked client can select their own rows. No direct insert, update or delete for anyone. Writes go through the RPCs below.
- Revoke `execute` on the helpers from `public` and `anon`, as the hardening migration does.

## 5. RPCs (the only writers for logs)

- `log_supplement(p_assignment_id uuid, p_log_date date, p_taken boolean)`:
  - the caller must be the linked client of the assignment;
  - refuse with `consent_required` (errcode 42501) if the client has no `consent_records` row;
  - refuse if the date is in the future, or outside the assignment's start and end dates;
  - upsert on (assignment_id, log_date).
- `log_habit(p_assignment_id uuid, p_log_date date, p_done boolean)`: the same rules.
- Also add `assign_supplement`, `assign_habit`, `unassign` only if needed for the UI. Prefer plain RLS-checked inserts for the coach if they are simpler.

## 6. Privacy functions (must change)

`export_client` and `delete_client` in `20261112100000_privacy.sql` must cover the four new tables. Create a new migration that replaces both functions. Keep their existing behaviour and add the new tables:
- export: include supplement and habit assignments and logs for the client.
- delete: remove the client's logs and assignments. Keep the library rows, because they belong to the account.
- Add tests that check both.

## 7. App

- Coach library pages: `app/src/app/coach/supplements/` and `app/src/app/coach/habits/`. List and add. Keep the forms small.
- Coach client page: an "Assign" section for supplements and habits (dose, timing, dates).
- Client today page (`app/src/app/app/today/`): a card for supplements and a card for habits, with one tick per item for today. Show the habit streak. Use server actions that call the RPCs.
- Keep copy plain. Show "Educational wellness tool, not medical advice." on the new pages (the site footer already does this).

## 8. Tests

- RLS (PGlite, in `app/tests/rls/`): coach isolation across accounts for the library and the assignments; a client reads only their own rows; direct inserts into the log tables are denied; `log_supplement` and `log_habit` refuse without consent, refuse future dates, and refuse dates outside the assignment; re-running a log upserts without duplicates.
- Privacy: `export_client` includes the new rows; `delete_client` removes the client's logs and assignments; the library rows stay.
- Unit (`app/tests/unit/`): streak calculation (consecutive days, a gap resets, today not yet logged) and name and dose validation.
- Run in `app/`: typecheck, lint, the full test suite, and the build. Report the exact results.

## 9. Decisions the user should review after the build

1. Supplements and habits are the coach's own library. No starter list is shipped. (Default.)
2. Clients log only from their own today page, and only with consent. (Default.)
3. Habit streaks are shown to the client only. The coach sees the logs, not the streak. (Default.)
4. Coaches see the logs of their own clients only. (Default, the same as meals.)

## 10. Done when

- Local tests pass, and typecheck, lint and build pass.
- The migration applies to a fresh local database. A second run changes nothing.
- The new tests cover every rule in section 4, 5 and 6.
- The hosted run is approved by the user, then run, then checked with a read-only query.
