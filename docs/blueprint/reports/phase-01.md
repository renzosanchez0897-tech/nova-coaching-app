# Phase 1 report: Client workspace

Date: 2026-11-20. Part of build phase 1. Status: built and checked on the **local** database. Not applied to the hosted
project yet (section 2). Two items are not built and are listed in section 5.

## 1. What was built

**Lists and profile**
- **Clients list** (`coach/clients`): search by name, filters for status, imported phase, program phase, tag and check-in
  state, chips with counts for each check-in state, cards or a table, and quick links on each card. The filters live in the
  page address, so a filtered view can be bookmarked and the list works without JavaScript.
- **Profile frame** (`coach/clients/[id]/layout.tsx`): header with status, phases and email; Download report and Export CSV;
  the tab bar in the four groups of the build script. Each tab is a route.
- **Overview:** check-in state and next due date, last check-in, latest weight (the app's check-in first, then the imported
  weight), check-in rate over 12 weeks, goals, status, program phase, joined date, imported profile, weight and intake, the join
  code, export and delete. Edit forms for the name and email, the tags, and the program phase, with the phase history under them.
- **Scorecard, Labs, Sessions, Memory** show a "not built yet" notice naming their phase. **Health data** says it needs the
  native app.

**Writes (all run through the tool registry, as the signed-in coach, and each writes one audit row)**
- **Goals:** add a goal (title, target, due date, status), change one, mark it done or dropped. Done records the time.
- **Notes:** add a note with tags and an optional pin; change a note's pin and tags.
- **Instructions:** write or clear the client's instructions document.
- **Tags:** set a client's whole tag list (up to ten). Tags are in their own table, visible to coaches only.
- **Profile:** change the name and the contact email. The birth date and the join code are not changed here.
- **Program phases:** Start, Build and Maintain are seeded on every account. The coach renames, describes and colours them in
  Settings, moves a client to a phase or to none with an optional note, and every move is kept in the phase history.
- **Intake forms** (Settings, or `coach/clients/intakes`): choose which question on an intake form fills the goal or the
  timezone. When a client answers an intake, the database copies that answer onto the client. A check-in answer never does.

**Reads and exports**
- **Download report** (`coach/clients/[id]/report`): print layout with the overview, the last four check-ins, the assigned
  workouts and the goals. "Print or save as PDF" uses the browser's print dialog. No PDF library was added.
- **Export CSV** (`coach/clients/[id]/export/csv`): the client's weekly check-ins as CSV, with a byte-order mark.
- **Print layout:** the sidebar, top bar and quick tools are hidden when printing.
- **Tabs with existing content:** Training (workout assignment and history), Supplements (assignment and 14-day logs),
  Habits, Nutrition (plus the imported meal plans), Check-ins (weekly and imported), Forms (forms given to the client).

**Tools** on the registry: reads `get_client_summary`, `list_goals`, `get_client_notes`, `get_instructions`, `list_phases`;
writes `upsert_goal`, `add_client_note`, `update_client_note`, `update_instructions`, `set_client_tags`,
`update_client_profile`, `set_client_phase`, `update_phase`, `set_intake_profile_field`. None of them is on the local MCP server.

## 2. Migrations (all applied to the **local** database only)

| File | What it does |
|---|---|
| `20261121100000_client_workspace.sql` | Tables `goals` and `client_instructions` with RLS; notes gain `pinned` and `tags`; `form_questions.profile_field`. |
| `20261121110000_client_tags_grant.sql` | Column grant so the coach's list could read `clients.tags`. Superseded by the next file, which drops that column. |
| `20261121120000_audit_workspace_actions.sql` | Widens the list of allowed audit actions to the write tools' names, plus `intake.profile_mapped` and `seed_program_phases`. The three existing values are kept. |
| `20261121130000_client_tags_table.sql` | Tags move to `client_tags` (coach only). Drops `clients.tags`. Adds `replace_client_tags`, which sets a whole list in one step. |
| `20261121140000_program_phases.sql` | `phases`, `phase_history` (append only), `clients.program_phase_id`, seeding for existing and new accounts, `set_client_program_phase`. |
| `20261121150000_client_profile_update.sql` | `update_client_profile`. |
| `20261121160000_intake_profile_mapping.sql` | `profile_field` narrowed to `goal` and `timezone`; trigger `map_intake_answer` on `form_answers`. |

**Not applied to the hosted project.** Each one needs your yes, with its SQL shown first.

## 3. Checks

| Check | Result |
|---|---|
| Typecheck (`npx tsc --noEmit`) | No errors |
| Lint (`npx eslint .`) | No errors |
| Full suite (`npx vitest run`) | 92 files, 1110 tests, all passed |
| RLS: `tests/rls/client-workspace.test.ts` and `client-workspace-writes.test.ts` | 46 tests pass. Cover goals (coach, client, other coach, anonymous, status rule), instructions, notes, tags as coach-only and the ten-tag and length limits, phases (seeded, coach-only, rename clash), phase moves (history append-only, cross-account phase refused, client and other coach refused), the profile function, intake mapping (goal and timezone, invalid timezone skipped, check-in never mapped, audit row), and the audit list |
| Unit: schedule, filters, reads, write tools | Pass. The write tools are checked for input validation, refusals with readable messages, the fixed message for database errors, and one audit row per write, against the right client |
| Browser, signed-in Chrome, on a throwaway test client | Created "Phase One Test" (local). Saved tags, moved it to Build with a note (history shows "No phase to Build"), added a goal and marked it Done, added a pinned note with tags, saved instructions. The overview shows the new program phase. |
| Audit rows for the test client | `set_client_tags`, `set_client_phase`, `upsert_goal` (2, add and done), `add_client_note`, `update_instructions`: one row each, actor `user` |
| Routes, Client A, Client B and the test client | All profile tabs, the list views, the report, the phase settings and the intake page return 200 with no error text. The CSV route returns 200 as an attachment. |

Not checked: printing to PDF, phone-width layout, the phase rename in Settings clicked in the browser (the tool and the
database check run in tests), and an intake submitted by a real client account (the mapping is tested in the database, not in
the client app).

Notes on the checks:
- The list was failing with "Something went wrong" until the tags column grant was added (migration `…110000`). Fixed.
- Forms that edit saved values now remount when the saved value changes, so the dropdowns and inputs show what was saved.

## 4. Decisions

- **Audit actions are the tool names.** The registry records a write under the tool's name, so `audit_events.action` lists
  those names. Writes made by the database (the intake mapping and the phase seeding) have their own names.
- **Tags are coach only.** They moved from a column on `clients` (which clients could read) to `client_tags`. Nothing had
  written to the column, so no data moved.
- **Program phases sit beside the imported phase.** `clients.phase` (status values from the old platform) is unchanged; `program_phase_id`
  is new. The phase history is append only.
- **Changing a client's phase or profile goes through a database function**, because `clients` has no coach update policy, as
  the join code and the delete already work. Each function checks the caller is a coach of the client's account, and answers
  "not found" otherwise.
- **Intake fills the goal and the timezone only.** An unknown timezone is skipped without an error. The client's answer is
  saved either way.
- **Refusals reach the screen; errors do not.** A tool can refuse with a message ("That goal could not be found."). Any other
  error gives the fixed message, so database text never shows.
- **Audit rows can name the client they are about.** The registry takes the subject from each tool.
- **The list's check-in state and the due dates use the server's date.** On the hosted server (UTC), a coach in another time
  zone can see a due state one day off. Fixing it needs the coach's date passed in, as the logs summary already does.
- **The CSV, the report and the client's JSON export come from `export_client`**, which writes the `client_export` audit row.
- **The imported history loads once** for every tab that shows it. The `ImportedSections` component keeps its props and gained
  an optional list of the sections a tab shows.

## 5. Deviations from BUILD_SCRIPT Phase 1

- **Not built: intake and offboarding drafts.** The welcome and offboarding message drafts (saved to the outbox) and the
  intake form switches and preview link are not built. The forms table has no offboarding type yet.
- **Not built: `export_client_csv` and `create_client` as registry tools.** The CSV is a route for now, and the add-client form
  is unchanged.
- **Not built: the client's domain event** (`client.phase_changed`). The registry does not yet write domain events.
- **Not built:** the header avatar, the current program week, the "Suggest adjustment" action (phase 11), and the
  `set_client_status` tool. `clients.status` is the join flow (invited or active), so a separate status setter has no job yet.
- **Changed:** the script's "Edit instructions" action is now the editable Instructions tab.
- **Left as it was:** the Messages page still has its own heading, so a client's name appears twice on that page.

## 6. Questions for the user

a. **Hosted apply.** The seven Phase 1 migrations (section 2) are local only. Show me the SQL for the hosted project and
   approve each apply? I have not run anything against the hosted project.

b. **Test client.** A client named "Phase One Test" is on the local database, with a goal, a note, instructions, tags and a
   phase move. It is test data I created. Delete it?

c. **Phase names.** The defaults are Start, Build and Maintain, with neutral descriptions. Keep them, or use your own names?

## 7. What Phase 2 needs

- The check-in builder can extend the existing forms: `form_questions` already has a `profile_field` column, and the forms
  tables already hold the check-in type. The decision is still to be written in the Phase 2 report.
- Phase 2 does not need any Phase 1 hosted change, so it can start while question a is open.
