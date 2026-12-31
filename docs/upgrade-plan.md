# Coaching platform: upgrade plan (bundle, paths and roadmap)

Owner: agent 2 (project manager). Date: 2026-11-11. Status: draft for agent 1 review. This is a plan. No app code, migrations, hosted projects or environment files were changed.

Sources: docs/mvp-backlog.md, README.md, the competitor research notes (kept private), the four slice 1 migrations, app/src and app/tests (read only), and the bundle at `scratchpad/zip_DdRN/supabase/` (README, migrations 0001 to 0005, scripts). app/.env.local was not opened.

Not available: the "Coaching Platform Blueprint — Supabase Rebuild" doc named in the bundle README, and the build prompt. See risk 1.

Decisions already made (web app first, Supabase, $90 plus $10 per extra coach, clients unlimited, no Stripe billing in slice 1) are not reopened.

## 1. Summary

Recommendation: Path B. Keep slice 1 and its hosted project. Verify slice 1 on the hosted project. Put privacy gates in place before any real client joins. Then port bundle features one module at a time, as new migrations, each fixed and tested locally before it reaches the hosted project.

Do not run bundle migrations 0001 to 0005 on the hosted project. Five table names already exist in slice 1 with different meanings. Agent 3's local run on PGlite (PostgreSQL 18.6) confirmed six of the bundle's access problems by test (S1 to S5 and S10), partly confirmed S9, and found one more leak (S15). S6, S8, S11 to S14 are untested or not run. Section 7 has each result. Agent 3 has since written fixed copies in coaching-platform/../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed/ (originals in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-original/). Nine items (S1 to S5, S7, S9, S10, S15) now pass their repro on the fixed copy, and none is in the app yet.

Slice 1 already stores health-related data (weight, energy, notes). The privacy gate applies now, not only when the bundle arrives.

## 2. What the bundle adds to slice 1

Counts below were checked against the SQL: 83 tables, 42 enums, 16 triggers, 26 public functions in 0003.

| Area | What the bundle adds | What it changes in slice 1 |
|---|---|---|
| Accounts and team | workspaces, workspace_members, member_permissions (view or edit per area), client scope (all or assigned) | Replaces accounts and memberships. Adds per-area permissions slice 1 does not have. |
| Client onboarding | Email invitations, invite_client with a required birth date (16 or over), health consent | Replaces join codes and add_client. Needs a send-invite function to email links. |
| Coach invites | invite_coach returns a plain token to the owner. A database webhook is meant to call send-invite to email it. Seat limit checked. | Replaces hashed-link coach invites and the owner-count price. |
| Forms and check-ins | forms, 17 question types, form assignments, submissions and answers, submit_form | Adds custom check-ins. Slice 1's fixed weekly check-in would be superseded once forms ship. |
| Workouts | Global and workspace exercises, programs, weeks, days, sessions, blocks, alternatives, workout logs, set logs | Replaces workouts, assignments and set logs with a different plan model. |
| Nutrition and supplements | Foods and servings (seed rows plus a USDA import of about 7,800 foods), recipes, nutrition plans, meal logs, supplements | New. Not in slice 1 scope. |
| Packages and client payments | Packages, pricing pages, client packages, subscriptions, payments, payment accounts (Stripe Connect) | New. This is clients paying coaches, a different flow from the platform's own $90 plus $10 billing. |
| Messaging | Conversations, members, messages, reactions, broadcasts, Realtime | New. Not in slice 1 scope. |
| Automations and notifications | Automations, steps, runs, notifications, push subscriptions, pg_cron job (0005) | New. Needs two Edge Functions (process-automation-runs, push-notify). |
| Schedule, content, courses, community, leads | Calendar, working hours, content, courses, challenges, community posts, leads | New. Research places most of these in Phases 2 and 3. |
| Documents | Documents, document requests, coach-media storage bucket | New. Storage has issue S5. |
| Health tracking | Body metrics, goals, progress photos, cycle entries, lab reports and results, wearables, health consent | New and sensitive. See risk 3. |
| Data requests and audit | data_requests, audit_log | Partial. A request table exists, but the export function is not written and there is no erase path. |

## 3. Name and design conflicts

| Name | Slice 1 | Bundle | Result if both run in one database |
|---|---|---|---|
| profiles | Key user_id, display name | Key id, full name, timezone, admin flag | create table fails. The bundle's sign-up trigger (0003, on_auth_user_created) writes to the bundle's profiles shape and would break slice 1 sign-up. |
| clients | Account id, name, join-code hash, status | Workspace id, first and last name, email, required birth date, health consent | create table fails. Different meaning, not a rename. |
| check_ins | One weekly row with weight, energy, notes | One row per expected check-in, linked to a form | create table fails. Different meaning. |
| exercises | Account id, fixed muscle group | Workspace id, category, muscle arrays | create table fails. |
| set_logs | Links to assignment exercises | Links to workout logs and exercises | create table fails. |

Other conflicts, with no table name involved:
- Accounts: owner and coach memberships (slice 1) against workspaces with per-area permissions (bundle).
- Pricing: count of active memberships (slice 1) against workspaces.subscription_tier and seat_limit (bundle). The owner can edit both (S10).
- Client onboarding: join codes (slice 1) against email invites that need an email match (bundle, S6).
- Age: slice 1 asks for no birth date. The bundle requires one and enforces 16 or over.
- File names: slice 1 uses timestamps (20261110100000 and up). The bundle uses 0001 to 0005, which sort before them. The test harness (app/tests/rls/harness.ts) runs every .sql file in name order. Copying the bundle into supabase/migrations/ would change the run order and break the harness. Keep bundle SQL outside that folder.

## 4. Three paths

### Path A: replace slice 1 with the bundle on a fresh Supabase project
- **Current project:** Untouched until the new project passes. Then you decide whether to delete it. Deleting is permanent and needs your explicit OK. This plan assumes the hosted data is test data only. Please confirm.
- **New project:** You create it. Check your Supabase plan's project limit first. You re-create the test users and update app/.env.local yourself.
- **Time cost (rough estimate, not measured):** 4 to 6 weeks of build time. All nine action files and the ten RPC call sites in app/src change. The RLS suite is rewritten for 83 tables. Invites need a function that does not exist yet. Every confirmed bug needs a fix and a test.
- **Risk:** Highest. Large surface. Six access bugs confirmed by local test, plus untested ones. Pricing model replaced. Health data surface widened before the privacy gate exists.
- **Verified:** Bundle 0001 to 0004 on a local database. A new RLS matrix covering every table group. The full flow on the new hosted project. Each confirmed item shown fixed, with a repro. Nine already pass on ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed.

### Path B: keep slice 1 and port bundle features in phases (recommended)
- **Current project:** Stays. New migrations are added after the four slice 1 files. Those four files are never edited. Each migration runs locally first, then on the hosted project.
- **Bundle use:** Reference and source of SQL. Each module is written, or copied, into slice 1's model and fixed before it ships. Bundle files are kept in a reference folder that no test reads.
- **Time cost (rough estimate):** U0 about 1 week. U1 runs alongside it. U2 takes 1 to 2 weeks. Each later module takes 1 to 3 weeks.
- **Risk:** Lower per step. The main risks are drift from the bundle's design and a long schedule. Each module is a gate you can stop at.
- **Verified:** The slice 1 RLS suite and unit tests stay green. Each module adds allowed and denied RLS cases. Each module gets a hosted run.

### Path C: hybrid (keep slice 1 tables, run bundle SQL through a compatibility layer)
- **Current project:** Stays, with slice 1 tables. Chosen bundle modules run mostly unchanged. Shims map the bundle's helpers (has_area, can_access_client, is_member) and workspace tables onto slice 1's accounts, memberships and clients.
- **Time cost (rough estimate):** 3 to 5 weeks. Most of it is testing the mapping.
- **Risk:** High, and hard to see. The bundle's policies assume a different permission model. A wrong mapping returns empty results, not errors (backlog risk 1). The shims can hide the mismatches we need to find.
- **Verified:** Both suites, plus one matrix row for every mapped policy.

### Why Path B
1. Slice 1 is built and passes 141 tests (README, 2026-11-10). It has an RLS suite. Its four migrations are already on your hosted project. Path A throws that away. Path B keeps it.
2. The bundle cannot run on that project as-is. Five table names collide (section 3).
3. The bundle is wide. It adds nutrition, cycle tracking, lab reports, wearables and payments. Path A puts all of it in front of real clients before a privacy gate exists. Path B adds each area after its gate.
4. The bundle's pricing and invite models do not match your decisions (decisions 6 and 8).
5. Path B ends each step with a hosted run, so a bad module shows up on a small surface.

## 5. Decisions you need to make

Decisions 3, 4 and 5 can be made now. Decisions 1, 2, 6, 7 and 8 set the shape of U3 onward. Decisions 11 and 12 come from the local RLS results in section 6.2. Decisions 13 to 15 come from the S3 fix in section 7.

| # | Decision | Options | Recommended | Why |
|---|---|---|---|---|
| 1 | Path | A replace, B phased port, C hybrid | **B** | Section 4. |
| 2 | Scope for the next release | Backlog as written, or add modules | Backlog as written, plus U2 privacy gate. Then forms (U3), messaging (U5), billing (U6). Nutrition, cycle tracking, labs, wearables, photos, courses, community and AI later, or not at all. | Each module adds data or money flow only after its gate. |
| 3 | Email confirmation at sign-up | On or off | **On**, with custom SMTP before real clients | Protects the invite email check (S6) and account recovery. Join codes do not need it, so it does not block U0. You set this in the Supabase dashboard. |
| 4 | Age rule for clients | 16 or over (bundle), 18 or over, other | **18 or over** at first launch. Birth date required in add_client. | No guardian-consent flow exists. Health data for minors needs one. Check your local rules. This is not legal advice. |
| 5 | Edge Functions | Write now, or wait | **Wait.** Export and delete start as SQL functions. | Nothing in U0 to U2 needs one. See section 6.1. |
| 6 | Client join method | Join codes (slice 1), or email invites (bundle) | **Join codes** | Built and tested. Email invites need send-invite, a confirmed email (S6) and more UI. |
| 7 | Coach access | All coaches see all clients, or per-area permissions | **All coaches see all clients** for now | Backlog open question 1. Per-area permissions add RLS work with no current need. |
| 8 | Pricing enforcement | Count active memberships, or bundle seat_limit and tier | **Count memberships.** Stripe quantity later. | Matches $90 plus $10 per extra coach. The owner-editable seat_limit (S10) would allow a bypass. |
| 9 | Blueprint doc | Send it, or say it is not needed | **Send it** (or the decisions in it that matter, with no keys) | It may hold decisions that change U3 onward. |
| 10 | Privacy policy | Who drafts, who approves | **You approve the final text.** Lawyer review is your call. | It gates real clients (U2). |
| 11 | Client invites by coaches | Coaches with clients-edit may invite clients, or owner-only | **Coaches with clients-edit may invite clients.** Only the owner creates coach invites. Reword the matrix rule to say "coach invites". | Slice 1 lets any coach add a client (add_client). The bundle's invite_client needs clients-edit. The matrix wording is ambiguous. |
| 12 | Public pricing page (anon can read pricing_pages) | Allowed for all rows, allowed for published rows only, or not allowed | **Not allowed for anon until U8.** When public checkout is built, allow anon read only for pages marked published, and add a published flag. | Today anon reads every pricing_pages row (2 in the run). The table has no published flag, and each row holds package ids and copy. |
| 13 | How invite links reach people | Owner copies the link (no email), or email through send-invite | **Owner copies the link for now, with no email, until send-invite exists. Approved by you, 2026-11-11.** | The fixed copy stores only the hash, so the webhook cannot email the raw token. Copy-link needs no function. invite_coach and resend_client_invite return the raw token once to the owner. |
| 14 | Who can read invitations | Owners only, or coaches with clients-edit too | **Owners only, in the next pass.** | The matrix plan asked for owner-only reads. The fixed copy does not change invitations_client_invites yet. With hashes stored, a coach who reads one cannot use it to accept, so the risk is lower than before. |
| 15 | Does invite_client return a token? | invite_client returns the raw token, or resend_client_invite is the only path to one | **Resend only. No signature change to invite_client.** | The fixed copy has invite_client store a hash of an unknown value and return the client id. resend_client_invite issues the usable token, so the owner's copy step has one path. |

## 6. Roadmap (Path B)

Sizes (S, M, L) are rough, for ordering only. Done means local tests pass first, then the hosted run on your project. Hosted runs are done by you, or by agent 1 in your own Chrome with your yes (decision 16). You sign in when asked. Agent 1 types no passwords or keys and never pastes keys in chat. Each migration run and each hosted delete needs your explicit yes in chat, per action. Hosted deletes are test data only. Hosted runs use test users you create. Agents 2 and 3 never touch the hosted project. Nothing after U2 starts until decisions 2, 6, 7 and 8 are made.

### U0 Verify slice 1 on your project (S to M)
- Snapshot the coaching-platform folder before any change. It is not a git repo, so the snapshot is the only rollback.
- Confirm which slice 1 migrations ran on the hosted project, and in what order.
- Set email confirmation (decision 3) and redirect URLs in the dashboard.
- If decision 4 is 18 or over, add a birth date to add_client through a new migration.
- Run the section 6 end-to-end steps (backlog) on your project.
- Done when: typecheck, lint, test and build pass locally. Backlog end-to-end steps 1 to 8 pass on your hosted project. You run them, or agent 1 runs them in your Chrome with your yes (decision 16), and the results go to agent 1 as pass or fail. Agent 1 types no passwords or keys. Agents 2 and 3 do not sign in to the hosted project, use the anon key, or use test passwords. The cross-account check passes. No bundle file is in supabase/migrations/.

### U1 Finish the bundle audit (S to M, runs alongside U0)
- Agent 3's current run, plus the repros in section 7 and the README checks in section 9.2.
- Needs your OK if a local Postgres 16 is used. PGlite is already approved and in app/package.json (line 21) as a dev dependency for the RLS tests. Playwright is not approved and not installed.
- Done when: each S-item is marked confirmed or not, with the SQL repro. Each README claim is marked tested or not. Each bundle module in U3 to U9 gets a go or no-go.

### U2 Privacy gate for slice 1 (M, required before real clients)
- Privacy policy draft (yours). Agents format it in the app. Agents do not publish it.
- Consent screen and a consent record with a timestamp and version. Clients cannot write this table directly; it is written only by an RPC.
- Coach exports one client as JSON (RPC). Client exports their own data.
- Coach deletes a client and the rows linked to them (RPC, with a confirm step). Write a small audit row with the action and time. No health values in the audit row.
- Written note on backup retention, for the privacy text.
- Gap to decide: deleting the client's login needs a server-side admin call. No listed Edge Function does this. Add it to the list, or record it as a known gap until before public launch.
- Done when: RLS tests for export and delete include allowed and denied cases and pass locally. The hosted check on a test client is run by you, or by agent 1 in your Chrome with your yes (decision 16). You approve the privacy text. Any hosted delete needs your explicit yes in chat, per action, and is test data only.

### U3 Forms engine, custom check-ins (L)
- Port form, form_questions, form_assignments, form_submissions and form_answers from bundle 0001 and 0003 (submit_form, assign_form).
- Questions get min, max and option checks. Submissions are written only by submit_form.
- Fixes: S2, S4, S8, S11. Slice 1's weekly check-in stays until a coach needs custom questions.
- Done when: unit tests for validation pass (for example, weight 20 to 500 kg, energy 1 to 5). RLS tests cover cross-workspace assign (denied), direct insert (denied) and a valid submit (allowed). The hosted check (a coach builds a form, a client submits it, the coach sees it) is run by you, or by agent 1 in your Chrome with your yes (decision 16).

### U4 Documents and media (M)
- Coach-media for documents and plan covers, with per-client sharing.
- Fixes: S5. Progress photos stay out until a separate privacy review.
- Done when: a second client cannot read the file. The shared client can. Local tests cover both. The hosted check is run by you, or by agent 1 in your Chrome with your yes (decision 16).

### U5 Messaging, 1:1 only (L)
- Port conversations (direct only), conversation_members, messages and read markers from bundle 0001 and 0002. The 15-minute edit window stays. No group chat or broadcasts.
- Fixes: S9. Realtime (S14) is switched on only after its RLS test passes.
- Done when: messages are denied across clients and accounts. The S9 repro fails. A hosted two-user test passes.

### U6 Coach billing, $90 plus $10 per extra coach (L)
- Stripe Billing for the platform. One subscription per account. Quantity equals active coach memberships. Price logic from app/src/lib/pricing.ts.
- Fixes: S10 (revoke billing columns from authenticated).
- You put Stripe test keys in Supabase secrets. Never in chat or the repo.
- Done when: price unit tests and webhook signature tests pass. A test-mode subscription with 1 coach shows $90, and with 3 coaches shows $110. Removing a coach lowers the quantity.
- Needs: payment design decided (research Phase 0).

### U7 Automations and push (L)
- process-automation-runs and push-notify Edge Functions.
- The pg_cron job in 0005 is scheduled only after its function is live. Otherwise it fails every minute.
- Web Push keys are created by you.
- Done when: a test automation sends once. The cron job runs with no errors. No notification carries a health value.

### U8 Client packages and payments, Stripe Connect (L, Phase 2)
- payment_accounts, packages, client_packages, subscriptions and payments from the bundle.
- Fixes: S12 (search_path) before this step.
- Needs: refund rules and tax review, decided by you.
- Done when: a test-mode payment creates a client_package and a payments row. A coach of another account cannot see either.

### U9 Nutrition, supplements, habits and metric charts (L each, Phase 2)
- Fixes S7 first. Consent gate tested against direct API writes.
- USDA import: the script header says public domain. Check the terms before import.
- Done when: a client cannot clear the consent gate through the API. Nutrition totals match hand-calculated examples. The import runs locally, then on the hosted project.

Not planned: cycle tracking, lab reports, wearables, progress photos, courses, community, leads, AI and native apps. Each needs its own privacy review or phase decision.

If the blueprint changes scope (risk 1), re-plan U3 onward.

### 6.1 Edge Functions and when they are needed

| Function | Needed by | When to write it |
|---|---|---|
| send-invite | Email invites (bundle flow) | Not needed while join codes are used. Write only if decision 6 changes. |
| send-password-reset | Password reset | Probably not needed. Supabase Auth sends reset emails. Confirm before writing. |
| process-automation-runs | U7, and the 0005 cron job | U7. Schedule the cron job only after the function is live. |
| stripe-connect-onboard | U8 | U8. |
| create-checkout | U6 (platform billing) and U8 (client packages) | U6 first. |
| stripe-webhook | U6 and U8 | U6. Keep platform and Connect events apart. |
| export-client-data | U2 | Write as SQL first. Use an Edge Function only if files get large. |
| push-notify | U7 | U7. |

### 6.2 RLS matrix results (agent 3, local, PostgreSQL 18.6 on PGlite)

| Rule (backlog section 6) | Result |
|---|---|
| A client cannot read, change or delete another client's rows | Holds (RLS-1). Reads return nothing. Updates and deletes affect 0 rows. Cross-client inserts are refused. Own-row controls work. |
| A coach of account B cannot read or write account A | Holds (RLS-2). Reads return nothing. Update affects 0 rows. Invite into A is refused. Own-account controls work. |
| A non-owner coach cannot rename the account or remove a coach | Holds for a coach without clients-edit and for a coach with clients-edit. Rename and removal affect 0 rows. |
| A non-owner coach cannot create invites | Not confirmed as written. A coach without clients-edit is refused. A coach with clients-edit can create a client invite. The matrix does not say whether client invites are allowed. See decision 11. |
| An anonymous user reads nothing from any table | Does not hold. Anon reads 2 pricing_pages rows. The other 82 tables show no rows to anon. See decision 12 and S15. |

## 7. Security fixes

Status shows agent 3's local result (PGlite, PostgreSQL 18.6) on the original bundle, and on the fixed copy where noted. Results are referenced by S-number only. Each repro fails on the original and passes on the fixed copy in coaching-platform/../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed/, with controls OK. Applying the fixed copy gives 0 errors. Full diff: /private/tmp/claude-501/-Users-renzosanchez-TestsPy/675778fe-eb52-435e-a8ce-ff8be17dfb4a/scratchpad/agent3/fixes_original_to_fixed.diff. Not changed in the fixed copy yet: S6, S8, S11, S12, S13, S14. Agent 3's test labels used different letters from the brief (for example, its anon-read test was labelled h and its second 0004 run i), so the Brief column is only a mapping to agent 1's list. "New" items came from reading the SQL. File and line numbers are from the bundle in its current form.

Slice 1 is not affected by S7 (slice 1 has no client update policy on clients) or S8 (slice 1 enforces check-in ranges in the table).

### 7.1 Must fix before real clients, or before the module with the issue ships

| ID | Brief | Issue | Where | Status | Gate | Fix |
|---|---|---|---|---|---|---|
| S1 | (c) | invite_client accepts form ids and coach_member_id from another workspace | 0003 invite_client (about lines 477, 495 to 496, 531) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. The caller owned A only. B's form ids and B's coach row were accepted for A's client. | Only if invite_client is ported. Not ported as written under Path B. | Check every id belongs to p_workspace. |
| S2 | (d) | assign_form does not match the client's workspace to the form's workspace | 0003 assign_form (line 817) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. A coach with edit rights in both A and B assigned A's form to a client in B, and the row carries A's workspace id. An outsider was refused. | U3 | Require clients.workspace_id = forms.workspace_id for each client. |
| S3 | (e) | Invitation tokens stored in plain text. Coaches with clients-edit can read every client invite token. | 0001 invitations.token (line 1246). 0002 invitations_client_invites (line 275). | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test: resend_client_invite returned a 48-character token, stored in plain text as the same value. The column is renamed to token_hash in 0001. The send-invite webhook gets only the hash, so it cannot email the raw token. Coach read (invitations_client_invites) not tested and not fixed yet (decision 14). | Before any email invite | Hash stored (done in the fixed copy). Email needs a different delivery path (decision 13). Limit select to owners (decision 14). |
| S4 | (f) | Clients can insert form_submissions and form_answers directly | 0002 generator (lines 135 to 136 use 'ri' mode, which creates client_insert) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. A client inserted a submission and an answer directly, skipping submit_form. A client also inserted a submission with workspace B's id. | U3 | Remove client_insert on both tables. submit_form is the only writer. |
| S5 | (g) | Every client of a workspace can read every coach-media object | 0002 coach_media_client_read (lines 393 to 394) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. A client listed every coach-media object in the workspace and read another client's file and the library file. Account B's file was not visible. | U4, before documents or plan covers reach clients | Per-client folder, or an explicit share table. |
| S6 | (i) | accept_invitation checks the email match only. That is only as strong as email confirmation. | 0003 accept_invitation (lines 625 to 647) | Untested. Agent 3 did not test accept_invitation. Not changed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed: email confirmation is not checked there yet. | Before email invites. Depends on decision 3. | Require email_confirmed_at, and compare the hashed token (S3). |
| S7 | New | Clients can write their own health_consent_at, birth_date, sex, starting_weight_kg, height_cm, names and phone | 0002 client_self_update (lines 301 to 302). 0003 guard_client_self_update (line 37) guards only some columns. | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: repro fails, so a client could write birth_date and health_consent_at directly. | Before U9, and before any age rule is enforced | Done in the fixed copy: birth_date, sex, starting_weight_kg, height_cm and health_consent_at are in the guard trigger, and accept_health_consent sets the internal flag. Names and phone are still open (7.3). |
| S8 | New | submit_form checks required answers only. form_questions has no min, max or option check. | 0003 submit_form (line 903). 0001 form_questions. | Untested (new) | U3 | Validate number ranges and choice options in the RPC. |

### 7.2 Later: before the module ships, or before billing

| ID | Brief | Issue | Where | Status | Gate | Fix |
|---|---|---|---|---|---|---|
| S9 | (a) | A member can point their conversation_members row at another conversation (no column limit on self_update) | 0002 self_update (lines 340 to 341) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: partly confirmed. A move to another conversation is refused by the SELECT policy (member_read) on the new row. But a row's workspace_id can be changed on the member's own row, and that update is accepted. A diagnostic run with a permissive SELECT policy showed the move itself succeeds, so the refusal is accidental. | U5 | Done in the fixed copy: self_update removed, and guard_member_move rejects changes to conversation_id and workspace_id. mark_conversation_read is the only state writer. Do not rely on member_read. |
| S10 | (b) | The owner can set seat_limit and subscription_tier | 0002 ws_update (lines 258 to 259). 0001 workspaces (lines 90 to 91). | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. The owner set seat_limit to 99 and subscription_tier to enterprise, and both values were stored. The fixed copy still lets the owner change owner_id (7.3). | U6 | Revoke update on those columns from authenticated. Set them from the billing webhook only. |
| S11 | New | submit_form creates a new submission on each call. Repeat calls add rows and body_metrics rows. | 0003 submit_form | Not run (new) | U3 | One submission per client per due date, or a deliberate versioning rule. |
| S12 | New | All 42 security definer functions in 0003 set search_path = public, none sets ''. The 0002 helpers do the same. | 0002 and 0003 | Untested (new, low) | U8, or the next hardening pass | search_path = '' and schema-qualified names. |
| S13 | New | anon can execute every private helper | 0002 line 108 | Untested (new, low) | Next hardening pass | Revoke execute on private functions from anon. |
| S14 | New | Realtime publishes messages, conversation_members, notifications, form_submissions and check_ins | 0005 Realtime section (lines 24 to 28) | Not run (new) | U5, when Realtime is turned on | Test with a second user that no row leaks. |
| S15 | New | anon can read every pricing_pages row (using true) | 0002 public_read (about line 313) | Fixed in ../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed (repro PASS). Not yet in the app. Original: confirmed by test. Anon reads 2 pricing_pages rows. The fix is authenticated-only, which assumes decision 12 is "not allowed for anon". | Before public launch | Authenticated only in the fixed copy, which assumes decision 12 is "not allowed for anon". A published-only rule comes later if public pricing pages are wanted. |

### 7.3 Slice 1 and other open items
No bundle item applies to slice 1. Slice 1's open items stay in backlog section 7 (join-code rate limit across accounts, custom SMTP). The service role key must never reach the app (backlog checklist).

Found by agent 3 outside the S-scope. All are open:
- Clients can still write their own first name, last name and phone. client_self_update is not guarded for these columns. The S7 guard does not cover them.
- The owner can change workspaces.owner_id. The fixed copy keeps owner_id in the column grant list, and ws_update still lets the owner update the row.
- packages public_read_active lets anon read active packages. This may be intended for checkout pages. Decide with decision 12.

## 8. Work breakdown for agent 3 (Path B, in run order)

Steps 2 to 4 were run locally by agent 3 on PGlite (PostgreSQL 18.6). Results are in sections 6.2, 7 and 9.2. Raw output: /private/tmp/claude-501/-Users-renzosanchez-TestsPy/675778fe-eb52-435e-a8ce-ff8be17dfb4a/scratchpad/agent3/run_output.txt. Never edit the four slice 1 migrations. A fix goes in a new file.

| Step | Milestone | Task | Files touched | Done when |
|---|---|---|---|---|
| 0 | U0 | Snapshot coaching-platform to a dated folder outside the repo, not on the Desktop. Get the hosted migration history from you. | None | Snapshot exists. You confirm which slice 1 files ran. |
| 1 | U0 | In app/, run typecheck, lint, test and build. | None | All pass. Test count recorded (README says 141). |
| 2 | U1 | Apply bundle 0001 to 0004 to an empty PGlite database (or local Postgres 16 with your OK), with auth and storage stubs. Check PGlite has pgcrypto, citext, pg_trgm and btree_gist. Record every error. | Bundle SQL and fixes live in coaching-platform/../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-original/ (unchanged) and coaching-platform/../snapshots/coaching-platform-archive-2026-11-19/reference/bundle-fixed/. Test scripts stay in the scratch folder. Not in app/tests or supabase/migrations/. | Original: 0001 to 0004 apply with 0 errors on PostgreSQL 18.6. Fixed copy: 0 errors. |
| 3 | U1 | Write a repro for each S-item in section 7. Use two or three users per repro. | Scratch folder only | S1 to S5, S10 and S15 confirmed. S9 partly confirmed. S11 and S14 not run. S6, S7, S8, S12 and S13 untested. |
| 4 | U1 | Check the README claims in section 9.2. | Scratch folder only | Each row marked tested or not. |
| 5 | U0 | Hosted run is done by you, or by agent 1 in your Chrome with your yes (decision 16). Backlog steps 1 to 8 run on your hosted project with your own test users (owner A, a coach on A, client C, owner D). Agent 1 types no passwords or keys. Agent 3 never touches the hosted project and checks only the local side (steps 1 to 4 and step 6 local checks). | None, unless a bug is found locally | Steps 1 to 8 reported as pass or fail. Agent 3's local checks pass. |
| 6 | U0 | Fix slice 1 bugs found in steps 1 and 5. One test per fix. | New file supabase/migrations/<timestamp>_fix.sql. Affected app/src file. Affected app/tests file. | Local checks pass. The failed hosted step is rerun by you, or by agent 1 in your Chrome with your yes (decision 16), and reported as pass. |
| 7 | U0 | If decision 4 is 18 or over: birth date on add_client, 18 or over. You set email confirmation in the dashboard. | New migration supabase/migrations/<timestamp>_birth_date.sql. app/src/app/coach/clients/add-client-form.tsx. New helper in app/src/lib/. New test in app/tests/unit/. | A client under 18 is refused. An 18-year-old is accepted. Tests pass. |
| 8 | U2 | Privacy gate: export and delete RPCs, consent record, audit row. Coach and client UI for export, delete and consent. | New migration supabase/migrations/<timestamp>_privacy.sql. app/src/app/_actions/clients.ts. app/src/app/coach/clients/[id]/page.tsx. New app/src/app/app/privacy/page.tsx. New app/tests/rls/privacy.test.ts. | Allowed and denied RLS tests pass locally. The hosted check on a test client is run by you, or by agent 1 in your Chrome with your yes (decision 16). Any hosted delete needs your explicit yes in chat, per action, and is test data only. |
| 9 | U2 | You approve the privacy text and the age rule. | None | Sign-off recorded in section 5. |

run_tests.mjs (/private/tmp/claude-501/-Users-renzosanchez-TestsPy/675778fe-eb52-435e-a8ce-ff8be17dfb4a/scratchpad/agent3/run_tests.mjs) runs only against the original bundle, because its fixtures read invitations.token (line 356), which the fixed copy renames to token_hash. The repro scripts for the fixed copy are in the same scratch folder as run_fix_repros.mjs.

U3 onward gets its own breakdown when it is reached. The shape stays the same: local tests, then hosted run, with a new migration file per change.

## 9. Risks and claims

### 9.1 Risks

1. **Missing blueprint.** The bundle README points to "Coaching Platform Blueprint — Supabase Rebuild" and a build prompt. Neither is in the bundle, and we do not have them. The design choices behind the bundle (pricing tiers, invite flow, permission areas, the 16 or over rule) may be explained there. This plan uses the SQL as the only source. Ask: send the doc, or the decisions that matter, with no keys and no passwords.
2. **Edge Functions not written.** Eight are listed. None exists. Until they do: email invites do not send (the owner gets the token from invite_coach and can copy it). The 0005 automation cron job fails every minute if scheduled early. Stripe and push flows cannot run. No function deletes a login. Section 6.1 has the timing.
3. **Health data.** Slice 1 already stores weight, energy, notes and set logs. The bundle adds body metrics, progress photos, cycle entries, lab reports and wearables. Gaps: clients can write their own consent and birth date (S7). Deletion is soft only (clients.deleted_at), with no erase path. No export function exists. Backups keep data after deletion, and the privacy text must say so. Notifications and emails must not carry health values. Storage access is open (S5). Mitigation: U2 before any real client. Cycle tracking, labs, wearables and progress photos stay out until a separate review. Research section 5.4 says Apple requires in-app account deletion for apps with sign-up. It is unchecked, and it applies to any native app later.
4. **Untested README claims.** See 9.2. Two claims depend on a test script that is not in the bundle.
5. **File collisions and run order.** See section 3. Keep bundle SQL out of supabase/migrations/.
6. **Pricing and identity mismatch.** The bundle's tiers and seat limits do not implement $90 plus $10. Email invites conflict with join codes. Decisions 6 and 8 settle this before any port.
7. **Test tooling.** PGlite is already approved and in app/package.json as a dev dependency. Playwright is not approved and not installed. Agent 3 must not add it without your approval.
8. **No version control.** coaching-platform is not a git repo. The U0 snapshot is the only rollback.
9. **Scope creep.** The bundle covers the whole product. Without phase gates, the first real-client launch waits for all of it. The roadmap order prevents that.
10. **Secrets.** The bundle's import scripts read DATABASE_URL, which holds the database password. 0005 puts a service role key in Vault. Keep both in your environment and the Supabase dashboard only. Never paste them in chat, and never commit them. The app must never use the service role key.

Top three risks for agent 1: (1) health data before the privacy gate, including client-writable consent (S7); (2) the confirmed access bugs (S1 to S5 and S10, partly S9) if the bundle is adopted whole; (3) the missing blueprint and unwritten Edge Functions, which leave invite, billing and automation behaviour undefined.

### 9.2 Bundle README claims

| Claim | Status |
|---|---|
| 83 tables, 42 enums | Matches the run: 83 tables, 42 enums, 11 views. |
| 0001 to 0004 apply cleanly on Postgres 16 with auth and storage stubs | Tested on PostgreSQL 18.6 (PGlite 0.5.16), not 16. 0001 to 0004 apply with 0 errors on stubs. The Postgres 16 claim is not tested. |
| An end-to-end script passed | No script is in the bundle. Cannot reproduce. |
| RLS on every table | 0002 enables RLS on every public table in a loop at run time. Not tested directly. An anon scan of all 83 tables ran with no errors. The slice 1 harness has a similar check (app/tests/rls/migrations.test.ts). |
| 47 foods, 20 servings, 40 exercises | Matches the run: 47 foods, 20 servings, 40 exercises. A second run of 0004 adds no rows. |
| Both import scripts tested | Not tested. Need network access and a database. |
| Copy the folder into your repo as supabase/ | Conflicts with slice 1 (section 3). |
| pg_cron and pg_net in 0005 | Hosted only. Locally the cron lines fail with no cron schema, as expected. The Realtime lines apply with 0 errors when the cron lines are blanked. Hosted not tested. |
| Free Exercise DB is Unlicense; USDA data is public domain | Stated in the script headers. Not checked by us. |

## 10. Not checked

- The blueprint and build prompt (not available).
- The bundle's own test script (not included).
- The current state of the hosted project. We have not seen it. The migration history is from your message.
- app/.env.local (not opened, by design).
- Behaviour on the hosted project. Agent 3's tests ran on PGlite only. Hosted checks are run by you, or by agent 1 with your yes (step 5, decision 16).
- Supabase settings (email confirmation, SMTP, redirect URLs), Stripe requirements, Web Push requirements and legal requirements (privacy law, age rules). These need your checks.
