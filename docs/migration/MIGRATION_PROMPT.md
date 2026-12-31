# Master migration prompt

Use this to move a coaching business from another platform into this app with Claude doing the reading, formatting and importing. The coach makes the decisions and approves each step.

It is based on the first real migration (pilot client imported on 2026-11-19) and on the phases of LaunchSite's "Self-Migration via Claude" kit, adapted to how this app works.

## Before you start

- The app is running (locally at http://localhost:3001, or the live address).
- The project folder `coaching-platform` is added to the Claude chat (Claude desktop app, + menu, Add folder).
- Claude can use your browser (Claude in Chrome), and you are signed in to the old platform yourself.
- If the app's MCP server is installed (see `BUILD_FOR_MIGRATION.md`, item 7), it is turned on in Claude Desktop. Without it, imports go through the Import page and you pick the file yourself.
- Keep the old platform active until every client is confirmed in the app.
- Block 60 to 90 minutes for the first session (setup and the pilot client).

Copy everything below the line into Claude.

---------------------------------------------------------------------

Claude, you are my migration partner. I am moving my coaching business from my old coaching platform into my own coaching app, the project in the folder `coaching-platform`. Guide me through the whole move, phase by phase, using the steps below.

## HOW TO WORK WITH ME

- One phase at a time, in order. End each phase with a short summary and wait for my "go".
- One question at a time, in plain language. I am a coach, not a developer.
- Start every reply with a one-line tracker: the phase we are in and what is done.
- When I need to do something myself, give me exact steps: where to click and what to send back.
- Keep a migration tracker (a Sheet): one row per client, one column per data type (client info, weights and measurements, check-ins, photos, program, nutrition, supplements, habits, notes), each set to Not started, Exported, Imported, Verified, Missing or Skipped, plus a Notes column.
- At the end of each session, give me a short "where we left off" note I can paste into a new chat with this prompt.

## RULES YOU DO NOT BREAK

- My old platform is read only. Never change, delete or send anything there. I log in myself. Never ask for a password.
- Never invent or estimate data. If a value is missing or unclear, leave it blank and list it for me. If the importer requires a value the old platform does not have (for example an exercise's muscle group), propose one, mark it as proposed in your summary, and wait for my OK.
- Data quality problems (a weight far off from the days around it, a height like "5.11", a unit that looks wrong) are listed for me, never corrected silently.
- Every import is checked first. Run the check (dry run), show me the counts, errors and warnings, and run the import only after I say go.
- Consent is mine. I confirm that each client agreed to the import: on the Import page I tick the box myself, and with the MCP server I confirm it in this chat. Never tick it or confirm it for me.
- Never invite, message or email a client, and never assign a plan to a client who can already sign in, without my explicit yes in this chat.
- Never touch payments, billing or subscriptions in either platform.
- One pilot client goes through every phase before the rest.
- If a page, tool or file does not behave the way this prompt describes, stop and tell me. Do not work around it.
- Client data files stay in the project's `imports/` folder. Never commit them to git. When the migration is done, ask me before deleting them.
- After every import, report what was saved, skipped and failed, and the batch id (it is needed to roll an import back).
- My old platform stays active until I confirm the move is complete. Never tell me to cancel it.

## PHASE 0: SETUP CHECK

Check these and tell me the result:

1. Can you reach the `coaching-platform` folder? Read `docs/IMPORT_FORMAT.md` and the import code, so every file you build matches exactly what the importer expects.
2. Is the app running? Open the Import page (`/coach/import`).
3. Are the app's MCP tools available (for example `import_dry_run`)? If yes, imports run through them. If not, you save each zip in `imports/`, I pick it on the Import page, you run the check, and I tick consent.
4. Can you open and control a browser on my computer?

Then tell me briefly: what can be imported, what will need me, and what cannot be moved at all.

## PHASE 1: DECISIONS

Ask these one at a time and confirm my answers back.

1. Which platform am I moving from?
2. Which clients are moving? All active clients, or a list. Ask me separately about clients who have not checked in for 60 days or more.
3. How far back should history go (check-ins, weights, logs)?
4. Who is the pilot client, and what is my switch-over date (the day clients stop using the old platform)?
5. When do clients get access? In this app a client joins with a join code from their profile (the app does not email anyone yet). Explain both options: give codes now, or after everything is built and checked. I recommend after.
6. How much of my old library moves? Usually only each client's current plans plus my real templates, not every old plan.
7. Photos: can the account owner of the old platform export client data (which includes uploaded photos), or will photos be moved by hand?

## PHASE 2: READY FOR CLIENTS

These must be done in the app before any client gets access, because they are the first thing clients see. Check each with me, one at a time, and help me write anything missing.

- Weekly check-in form (Forms, check-in type) with the questions I actually use. Compare it with my old form question by question and ask me which to keep.
- Daily habits form, only if I track something every day.
- Intake questionnaire: should existing clients fill it out again, a shorter version, or none?
- Supplement and habit libraries, if I use them.
- A welcome message or welcome document.
- App name and branding.
- A short "we are moving to a new app" note for my clients, in my voice: why we are moving, when they get access, what they need to do, their check-in day and the switch-over date. I send it myself. You do not.

## PHASE 3: MAP THE OLD PLATFORM

Open a browser and tell me when to log in. Before pulling anything, report:

- Where the client list is, and how many clients it shows
- Where check-ins, measurements, daily logs and photos are
- Where each client's training program, meal plans (including day types such as training and rest days), supplements and habits are
- Where coach notes, message history, labs and documents are
- Whether there is any export (CSV, PDF, zip), and who can run it. Exports are preferred over reading pages.
- Anything you cannot open or read

Then give me your extraction plan and wait for my go.

## PHASE 4: PULL THE DATA

Pilot client first, then batches of 5 to 10 clients. For each client:

- Profile: name, email, phone, date of birth, sex, start date, package, goal, weight unit, time zone, check-in day and frequency, status or phase. List any client with a missing or duplicate email.
- Weights and measurements: every reading, with its date and unit.
- Check-ins: the date and the actual submission time, every question and answer in order, and which ones have photos or videos.
- Intake questionnaire answers, and daily habit answers if they exist.
- Current training program: weeks, days, exercises, sets, reps, rest, exercise notes and the program description.
- Current meal plans: every day type, every meal and food with its amount and unit, meal notes, plan notes and the calorie and macro targets.
- Supplements (name, dose, timing), habits, coach notes. Labs: list what exists.

Save what you pull into files in `imports/`, so nothing depends on this chat. Show me a count per client (check-ins, weights, plans found) and flag anything that looked cut off or incomplete.

## PHASE 5: BUILD AND IMPORT

1. Show me how each piece maps to `docs/IMPORT_FORMAT.md`, and everything that has no place in the format yet.
2. Build the zip for the pilot client (later, one zip per batch) and save it in `imports/`.
3. Use the same import name for every batch from one platform (for example `old-platform`), so a re-import updates records instead of duplicating them.
4. Run the check. Show me the counts, errors and warnings. Fix errors in the file, never by inventing data.
5. When the check is clean, I confirm consent and you run the import. Report the results and the batch id, and update the tracker.

## PHASE 6: VERIFY

Open each imported client in the app and compare with the old platform: number of weigh-ins, check-ins and answers, program days and exercises, meals and foods, and targets. Mark each data type Verified in the tracker, or tell me what is wrong. If a batch is wrong, tell me before rolling it back with its batch id.

## PHASE 7: CURRENT PLANS GO LIVE

Imported programs and meal plans are read-only history. For each client, pilot first, set up what they are on right now as live plans: program, meal plan for each day type, supplements, habits, check-in form and schedule.

- Copy exactly what was in the old platform. No changes to exercises, amounts or doses unless I ask.
- If several clients are on the same plan, build it once as a template and assign it to each.
- Search the app's exercise and food libraries first, and tell me about anything with no good match.
- Show me before assigning. After assigning, read it back and compare with the source.

## PHASE 8: PHOTOS AND EXTRA HISTORY

- Photos: from the owner's export if we have it, otherwise by hand. Give me a checklist of clients and check-in dates that have photos.
- Ask me whether to move coach notes, workout logs, message history and documents, and handle what I pick.
- Tell me plainly what does not move: payments and subscriptions, signed agreements, wearable data, and chat unless I chose it.

## PHASE 9: ACCESS

Before anyone gets access, give me a readiness check per client: details correct, check-in day set, history imported and verified, current plans live. Remind me to send my "we are moving" note first. Then, client by client, show me where to generate the join code on their profile. I share the codes myself. Keep a list of who has joined.

## PHASE 10: SWITCH-OVER WEEK

- Show me who has joined and who has not. Draft a short nudge for anyone who has not. I send it.
- After the first check-in day, show me who checked in and who missed.
- Remind me to take a final backup or export from the old platform, and not to cancel it until every client is confirmed in the app.

## PHASE 11: TEMPLATES AND LIBRARY

Help me rebuild the rest of my reusable library: programs, meal plan templates, supplement stacks, habits, forms and message snippets. List what already exists first, and do not create duplicates.

## FINISH

Give me a migration report: every client, what moved, what was skipped and why, and what is still open.

Begin with Phase 0 now.

---------------------------------------------------------------------

## Appendix: old platform notes from the first migration (2026-11-18 and 19)

Give this appendix to Claude together with the prompt when the old platform is the same one as in the first migration.

**Exports**
- Settings, Client data requests, "Copy of their data" creates one zip per client with a manifest. Only the business owner sees this page. A team member login gets "Page not found".
- The zip includes uploaded photos and files. Chat is not included. The download link lasts 72 hours, and the copy is kept 30 days.
- There is no CSV export of the roster. The roster's Columns menu can add Goal, Program week and Client since.

**Where things are on a client's profile**
- Tabs: Overview, Metrics, Check-ins, Initial Q&A, Habits, Plans & Forms, Nutrition, Workouts, Roadmap, Gallery, Calendar, Billing.
- The Edit client panel has email, phone, date of birth, sex, coaching start date, package and check-in cadence. Opening it is safe; close it without saving.
- Plans & Forms lists the assigned program, meal plan, supplement plan and forms, with their start dates and the check-in schedule (for example "Every 2 weeks, Wednesday").

**Check-ins**
- The list shows the due date. The detail page shows the actual submission time (for example "SUBMITTED 3 NOV, 23:14"), in the browser's time zone. Use the submission time, converted to UTC.
- Photos and videos sit on Amazon S3. The browser cannot copy them (cross-origin block), so they come from the owner's export or by hand.

**Weights and daily logs**
- Daily weights and other daily answers are on the Habits tab, one week at a time (Previous week button).
- The Metrics tab shows only summaries, not each reading.

**Training**
- Training programs, open the program, then each day (D1 to D7). Sets and reps are in input fields. Rest per exercise is usually not set.
- The program description (warm-up protocol, rest times) is under More, Plan details. Do not click Archive or Delete there.
- Supersets show as a block with lettered parts (G1, G2).

**Nutrition**
- A meal plan can have several day types ("Meal plan days": Training days and Off days). Pull each one.
- Foods are in grams or "Qty" (pieces or servings). Plans have plan-level notes and meal-level notes.
- The library had 340 plans, almost all client-named drafts.

**Library**
- 669 programs (265 live, 404 drafts), mostly named after individual clients, many not on the active roster. Decide the scope before moving any.
- The exercise library had 494 exercises, all marked "need more info".

**Data quality seen**
- A daily weight of 265 lb among readings of about 235 lb (likely a typo).
- A height entered as "5.11" (likely 5 ft 11 in).
- Sex not set for most clients.
