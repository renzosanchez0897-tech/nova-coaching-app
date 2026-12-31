# Build prompt: what the app needs for a full migration

Give this to the coding agent (agent 1). It lists what `MIGRATION_PROMPT.md` depends on that the app does not do yet. It comes from the pilot import of Client A (batch `18416ff0-3e80-4422-b76f-443e57cd80ef`, 2026-11-19) and from comparing our process with LaunchSite's migration kit.

---------------------------------------------------------------------

We are migrating coaching clients from the old platform into this app. The pilot import worked (batch 18416ff0: 104 body_metrics rows, 11 imported_submissions with 116 answers, 1 program with 7 days and 32 exercises, 1 meal plan with 5 meals and 13 foods, 1 nutrition target). The gaps below block the rest of the migration. Read docs/migration/MIGRATION_PROMPT.md and docs/IMPORT_FORMAT.md first. Then give me a plan for the items below, in this order, and wait for my OK before changing the database.

## 1. Show imported data

No page reads body_metrics, imported_submissions, programs, meal_plans or nutrition_targets. Client A's profile shows only his name and email, and his Nutrition page says "No plan yet". On the coach's client page (/coach/clients/[id]), add read-only sections marked "Imported":
- Profile details: date of birth (or "DOB needed"), start date, package, goal, unit, time zone.
- Weight: a chart and a table of body_metrics, in the client's unit.
- Check-ins: a timeline of imported_submissions, newest first, each opening to its questions and answers in order. The intake shows separately as "Intake".
- Program history and meal plan history, with every week, day, exercise, meal and food.
- On the Nutrition page, show the latest nutrition_target as the current target when no newer plan was saved in the app.

## 2. Make current plans live

Imported programs and meal plans are read-only history, so an imported client has nothing assigned. Add a coach action "Use as current plan" on an imported program or meal plan. It copies it into the app's live, editable workout or nutrition plan and assigns it to that client. It sends nothing to the client. Also support saving it as a template for the library.

## 3. Client settings the migration needs

Add to the client profile, editable by the coach: check-in day and frequency (for example every 2 weeks on Wednesday), status or phase, and coach notes (coach-only, never shown to the client).

## 4. Import format additions

Update docs/IMPORT_FORMAT.md, the sample zip, the importer and the tests:
- clients.csv: checkin_day, checkin_every_weeks, status.
- nutrition_plans.json: day_type (training or rest), plan notes, meal notes, and items with a count unit ("piece" or "serving") as well as grams.
- programs.json: a program description (up to 2000 characters).
- New files: client_supplements.csv (supplement, dose, timing, start date), daily_answers.csv (date, question, answer) and coach_notes.csv.
- Decide where workout_logs.csv is stored, and show it on the client page.
- exercises.csv: muscle_group stays required in the app, but an import may leave it blank. Store it as "Unassigned" and list those exercises in the import report, so nothing has to be invented.

## 5. Match the library before creating

When importing exercises and foods, first match by name (case-insensitive, trimmed) against the starter library and the account's own library. Reuse a match instead of creating a duplicate. The check and the import report show "matched" and "created" separately. Check the 26 exercises created by batch 18416ff0 against the existing library, and propose how to merge any duplicates.

## 6. Photos

- A manual upload for imported check-ins: on the client page, pick a check-in date and upload its photos (JPEG, PNG or WebP, the same checks as the importer).
- When we get a raw export from the old platform (a per-client zip with a manifest, produced only by the account owner), build an adapter that reads the manifest first, maps only what it lists, skips payment records, and sends photos to check_in_media. Keep it isolated with a placeholder test until we have a real sample. Do not guess file names or columns.

## 7. Local MCP server

Build a local MCP server for the app (Node/TypeScript, stdio, in app/mcp/) so Claude Desktop can run migrations against the local dev environment:
- list_clients and get_client(id): read-only, including imported data.
- import_dry_run(zip_path, name): the same code as /coach/import. Returns counts, errors and warnings. Writes nothing.
- import_run(batch_id, coach_confirmed_consent): runs only after a clean dry run. coach_confirmed_consent must be true, and the coach gives it in the chat. Record when it was confirmed, as the page does.
- import_rollback(batch_id).
- Local dev database only. Refuse anything else unless an explicit flag is set. zip_path must be inside the project's imports/ folder. No tool sends email or creates join codes.
- A README with the claude_desktop_config.json entry, and tests for each tool.

## 8. Readiness and switch-over

- A coach "Ready for clients" checklist: check-in form, daily habits form (optional), intake decision, welcome message, branding. Each shows done or not done.
- A per-client readiness view: details complete, check-in day set, history imported, current plans live.
- A switch-over view: who has joined, who has not, and who has submitted their first check-in in the app.

## 9. Migration report

Per import batch and per client: what was created, matched, skipped and failed, downloadable as CSV.

## Rules for all of this

Keep RLS so only the owning coach's account and the client can read the data. Nothing here sends email or invites a client. Work against the local database only. Add tests for every new section, file and tool. Add `imports/` to .gitignore, because it holds real client data.
