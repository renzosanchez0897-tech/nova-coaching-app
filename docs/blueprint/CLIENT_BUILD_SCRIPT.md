# Build script: the client app

The client-side companion to `BUILD_SCRIPT.md` (coach side). It is a prompt for your coding assistant (Claude Code) to grow the client app under `/app` into a LaunchSite-class client experience. The feature study is `docs/blueprint/CLIENT_APP_ANALYSIS.md`.

**Out of scope:** migration/import; Operations on the client side (agreements/contracts, memberships, billing, plan purchase, payments); native iOS/Android apps and health-app sync (later, see C13).

## How to use it

One phase per session or branch. Start each session with:

> Read `docs/blueprint/BUILD_SCRIPT.md` Parts A and C, then `docs/blueprint/CLIENT_BUILD_SCRIPT.md` Parts A–C and `docs/blueprint/CLIENT_APP_ANALYSIS.md`. Do **client phase C<N>** only. Follow both rule lists. Finish with the phase report (write it to `docs/blueprint/reports/client-phase-NN.md`).

Each client phase lists the coach phase it needs. A client phase can be built right after its coach phase (often in the same branch), because the coach side creates the data the client side shows.

| Client phase | Needs coach phase | Can start |
| --- | --- | --- |
| C0 Client shell | 0 (done) | Now |
| C1 Settings, units, privacy center, notifications | 0 (done) | Now |
| C2 Home | 1 (done); tiles config from 4 | Now (default tiles) |
| C3 Weekly check-in | 2 and 3 | After coach 2 |
| C4 Daily log | 4 | After coach 4 |
| C5 Plans hub and workout logging | 6 | After coach 6 |
| C6 Food diary | 6 | After coach 6 |
| C7 Daily to-do and points | 6; points ledger shared with 15 | After C5 |
| C8 Messages | 7 | After coach 7 |
| C9 Calendar and booking | 8 | After coach 8 |
| C10 Goals and progress photos | 1 (goals, done); photos from C3 | After C3 |
| C11 Library, tools, challenges, community | 15 | After coach 15 |
| C12 Guides, help, offline, push | 16 | Last |
| C13 Later: native apps, health sync, client AI | — | Not now |

---

## Part A. Rules (in addition to `BUILD_SCRIPT.md` Part A)

1. **Test clients only.** Build and test with seeded test client accounts (name them clearly, e.g. "Test Client A"). Never sign in as, write data for, or message the imported real clients (any of them).
2. **Client writes go through client actions** (Part C.1): validated, RLS-scoped to the signed-in client, audited with actor `client`. A client can never read or write another client's data or any coach-only data (coach notes, tags, grades' internal weights, memory).
3. **Coach-assigned content is read-only to the client.** The client can mark it done, log against it and swap foods (when the coach allows), but never edit the plan itself. Client-added plans are separate rows the client owns.
4. **Mobile first.** Every page works at 375px wide with one hand; desktop gets the sidebar. Touch targets at least 44px.
5. **Accessible.** Sliders work with the keyboard and announce their value; chip groups are real checkboxes/radios; every chart has a text summary; respect reduced motion; dark mode passes contrast.
6. **Units:** store canonical units (kg, cm, °C, km) and convert for display from the client's preferences. Never change stored values when the client changes units. Check how `body_metrics` stores weight today and follow it.
7. **Photos are private:** resize (max 2048px) and re-encode on the device to strip location metadata before upload; private Storage bucket; short-lived signed URLs; the client can delete any photo.
8. **Consent gates features** (C1): no AI processing, health-app sync, recording or marketing for a client without the matching permission on record. Clients under 18 follow `BUILD_SCRIPT.md` rule 8 (guardian consent, no leaderboards, no AI, no marketing).
9. **Wellness only:** no medication or injection dosing tools, no diagnosis wording, legal footer on every client page.
10. **Offline-tolerant:** forms that take effort (check-in, daily log, workout log, food entries) keep a local draft (wrapped in try/catch) and retry on reconnect, so nothing typed at the gym is lost.

---

## Part B. Starting point (client side)

- **Routes** (`app/src/app/app/...`): `page.tsx` (home), `today` (`checkin-form.tsx`, `set-row.tsx`, `tick-list.tsx` for habits and supplements, `today-cards.tsx`), `nutrition` (`log-form.tsx`), `messages`, `forms/[id]` (`submit-form.tsx`), `documents` (`download-button.tsx`), `privacy` (`consent-form.tsx`), `layout.tsx`; plus `onboarding`, `invite/[token]`.
- **Components:** `site-header`, `site-footer` (disclaimer), `install-hint`, `service-worker-register`, `send-message-form`, `message-item`, `export-data-button`, `confirm-form`, `field`, `submit-button`; UI primitives from coach Phase 0 (`components/ui/`: badge, button, card, chip, empty-state, page-header, ring-gauge, sparkline, tabs).
- **Lib:** `checkin.ts`, `streak.ts`, `set-log.ts`, `workout.ts`, `nutrition.ts`, `nutrition-targets.ts`, `consent.ts`, `age.ts`, `deletion.ts`, `messages.ts`, `media/`, `body-metrics.ts`, `imported-history.ts`, `imported-plans.ts`, `tools/` (registry).
- **Foundation from coach Phase 0:** design tokens, `domain_events`, `outbound_messages` (sending off by default), `jobs` + pg_cron, `account_features`, audit with `actor`.
- **Coach Phase 1:** goals, notes, instructions, tags, program phases, intake profile mapping.

Read these before C0 and reuse them. Note anything different in the phase report.

---

## Part C. Architecture (client side)

### C.1 Client actions
- Domain logic lives in `app/src/lib/<domain>/` and is shared with the coach tools.
- Client server actions live in `app/src/app/app/_actions/<domain>.ts`. Each one: validates input with the registry's schema helpers, runs as the signed-in client (RLS), writes one audit row with actor `client`, emits the matching `domain_events` row.
- Client actions are **not** registered as assistant or MCP tools.

### C.2 Client shell and navigation
`app/src/components/client-shell/` with a nav config in `lib/nav.ts` (client section):

| Group | Items |
| --- | --- |
| Main | Home · Check-in · Messages · Calendar |
| Plan | Plans · Food diary · To-do (count badge) |
| Progress | Goals · Photos · Challenges · Health data (placeholder) |
| Account | Library · Settings |

Items whose feature or data is missing are hidden (for example Challenges with no challenge, Calendar if `calendar` is off). Mobile: top bar (menu, logo, dark mode, bell) + bottom tabs (Home, Check-in, To-do).

### C.3 Notifications
`notifications (id, user_id, kind, title, body, link, read_at, created_at)` written by a job from `domain_events` (plan assigned/updated, check-in reviewed, coach message, session booked, goal achieved). In-app bell now; web push for the PWA in C12 (through the outbox, so it obeys `SENDING_ENABLED`).

### C.4 Points ledger (shared with coach Phase 15)
`point_events (client_id, source_type, source_id, local_date, points, created_at)` with a unique key on `(client_id, source_type, source_id, local_date)` so the same action never scores twice. Undoing a check-off removes its row. Rules (points per item type) come from the coach's league settings when Phase 15 exists; default 10 per item until then.

### C.5 Dates and time zones
Everything "today" uses the client's time zone (`clients.timezone` or the profile's). A day's to-dos, logs and streaks are keyed by local date. Reuse `lib/dates.ts`.

---

## Part D. Phases

### C0. Client shell and design

**Build**
- Client shell (C.2) using the Phase 0 tokens; desktop sidebar with groups and footer (avatar, name, "Client", Report a bug, dark mode, bell, sign out); mobile top bar and bottom tabs.
- Client typography: a **serif display face for greetings and page titles** (pick an open-licence serif, e.g. Newsreader or Fraunces via `next/font`; not Georgia-only), Geist for UI, Geist Mono for numbers in tiles. Eyebrow style: 10–11px, 600, uppercase, wide tracking.
- Primitives added to `components/ui/`: Sheet (large rounded modal, stackable), StatTile (label + mono number + unit), ToolRow (icon tile + title + subtitle + chevron), ProgressRing, SegmentedControl, Slider (accessible), ChipGroup (checkbox/radio semantics), DayPicker, AssignedBadge ("From your coach" + lock), AreaChart (simple SVG, with a text summary).
- Dark mode (class on `html`, saved per user).
- Legal footer with links (Medical disclaimer, Privacy, Terms) on every client page.

**Done when:** every existing client page renders in the new shell at 375px and desktop; keyboard can reach every nav item; dark mode works on every page.

### C1. Settings, units, privacy center, notifications

**Build**
- **Settings** (`app/settings`): profile (name, phone, birth date, gender, photo), **units** (weight, body measurements, temperature, distance, workout weight) stored in `client_preferences`, account (email, change password, sign out, delete account using the existing `deletion.ts` flow), features (show to-do count, league opt-out, daily-log reminder time: follow coach / none / 15-minute slots), replay guides (C12).
- **Privacy center** (extend `app/privacy` and `consent_records`): one card per purpose with status, Save and Withdraw, and the date recorded:
  1. Wellness coaching information (required to use the app; states the age rule)
  2. AI assistance
  3. Health-app and wearable sync
  4. Session recording and transcription
  5. Marketing messages
  6. Additional sharing (purpose + recipient required)
  Plus data export (existing button) and a **privacy request** form (access, correction, export, deletion, withdrawal) that creates a request the coach/owner sees.
- `lib/consent.ts` gets `hasConsent(clientId, purpose)`; every feature that needs one calls it on the server.
- **Age gate:** at onboarding and on birth-date change, under-18 clients get the guardian-consent path (`BUILD_SCRIPT.md` rule 8); show a clear message rather than failing silently.
- **Notifications** (C.3): table, job, bell with unread count, panel with dismiss and clear all.

**Done when:** changing units changes every displayed value but not the stored ones; withdrawing AI consent blocks an AI call server-side (unit test); a test minor cannot turn on league, AI or marketing; a plan assignment by the coach produces a notification.

### C2. Home

**Build** (`app` home)
- Eyebrow (weekday, date, check-in day and whether it's due); serif greeting by time of day with first name; one short encouraging line (a small rotating set, written by us).
- **Next up:** up to 3 actions computed on the server in priority order: overdue/due check-in, unread coach message, today's workout, to-dos left, daily log not done.
- **Your tools:** Plans, Daily log, Messages, Goals (ToolRow).
- **Four stat tiles:** from the coach's client-app layout when coach Phase 4 exists; until then defaults (weight, consistency, streak, check-ins this month). Tile options: weight, change, last check-in, check-ins this month, next check-in, streak, consistency, cycle day (only for clients who opted to track a cycle).
- **Weight trend:** area chart with change since start, in the client's unit; includes imported weights.

**Done when:** with a test client the next-up list changes as actions are done; tiles match SQL for the same client; the page loads in one server render with no client-side waterfall.

### C3. Weekly check-in (with coach Phases 2–3)

**Build** (`app/check-in`)
- Header: check-in day, due/overdue state, check-in streak (weeks).
- Renders the **published check-in form version** from coach Phase 2, in **steps** (default: Step 1 scores and body, Step 2 symptoms and notes, Step 3 photos), with progress and back/next. Answer types from Phase 2 (scale slider with labelled ends, count out of total, number + unit, yes/no, single/multi choice chips, text, photos by pose: front, side, back, misc, video).
- Pre-fill: weight from today's daily log if present; workout and meal-plan choices from the client's current plans.
- Local draft (rule 10); submit → `check_in.submitted`.
- **Trends:** the core scores over recent check-ins + weight chart; includes imported history.
- **History:** cards (score tiles, sleep, weight + change, symptom chips, photos indicator, status Submitted/Reviewed), expandable to every answer, notes, photos and **the coach's review reply**.
- **Edit:** allowed until reviewed; after review, edits are saved as a new revision and the coach sees "changed after review".

**Done when:** a test client completes all steps on a phone, loses the connection before submitting and still submits after reconnecting; the coach inbox shows the check-in; edit rules behave as above; old imported check-ins display read-only.

### C4. Daily log (with coach Phase 4)

**Build** (`app/daily-log`, also a tab on the check-in page)
- Renders the coach's enabled `daily_log_fields` for this client (built-ins: weight, workout done, meal plan followed; plus custom fields of any type).
- **Recent trends** tiles for up to 5 numeric fields; **30-day streak** strip coloured by a chosen field (energy by default) and "N/30 days logged".
- One entry per local date (editable that day and the next); notes; history list (one row per day).
- Weight saved here also writes `body_metrics` (single source of truth).

**Done when:** a field the coach turns off disappears for the client but its history stays; logging twice on the same day updates instead of duplicating; the reminder job (coach Phase 4) skips a client who logged.

### C5. Plans hub and workout logging (with coach Phase 6)

**Build** (`app/plans`)
- Five sections (Nutrition, Training, Supplements, Habits, Instructions) as cards; each opens a Sheet. In each: **From your coach** (AssignedBadge, read-only) and **Added by you** (client-owned, removable). PDF export per section and for all (server-rendered).
- **Nutrition:** plan list with daily targets; plan viewer with instructions, meals, items (quantity + food), check-off per item and per meal (feeds C7), per-meal macro tiles; **grocery list** aggregated across active plans (by food, summed quantities, grouped by category); **swap** (only if the coach allows swaps for that plan): suggest foods with similar macros from the food library, show % match, recalculate the portion to equal calories, save as a client swap for that day or permanently (coach sees swaps).
- **Training:** assigned program (days, workouts) and client-added programs; program viewer by date with "up next", rest-day cards, superset letters, sets × reps, exercise info (description + demo video), coach notes.
- **Workout logger** (Sheet; extend `set-row.tsx` and `set-log.ts`): per exercise "skipped" and "different machine"; per set reps, weight (client's unit), done/skip, options (bodyweight, assisted, drop set), notes; **compare** with the last session of the same workout; session RPE and notes; save, cancel, discard; local draft.
- **Guided mode:** one exercise at a time, set counter, rest timer between sets, next/previous, finish → the same save.
- **Log a custom workout** (not from the program) and **training history** (date, workout, RPE, exercises and sets; expandable).
- **Supplements:** schedule grid (rows = supplements with dose note; columns = time slots AM fasted, breakfast, lunch, dinner, evening, pre-bed; cells = quantity), instructions, notes.
- **Habits:** habit groups with purpose, start date, today's progress, tasks with frequency and check-offs.
- **Instructions:** the coach's document from Phase 1, or an empty state.

**Done when:** a test client logs a full workout on a phone (including a skipped exercise and a bodyweight set) and the coach sees it in training history; a swap respects the plan's swap setting; the grocery list sums correctly for two plans sharing a food; PDF export opens.

### C6. Food diary (with coach Phase 6)

**Build** (`app/food`, with its own bottom pill bar on mobile: Diary, Add, Recipes, Insights)
- **Diary:** date navigation; daily targets from a personal goal or a chosen coach plan (macros-only or foods view; edit personal goal); target bars for energy, protein, carbs, fat; meals (breakfast, lunch, dinner, snacks, custom); **water** cups (tap to add, tap the last to undo; target from the coach or the client).
- **Add sheet:** meal chips; **Search** (food library + client's recent and favourite foods); **Quick add** (kcal and macros only); **Barcode** (camera scan, then look up; ask the user before choosing a barcode database, e.g. Open Food Facts); **Photo** (AI estimate) only with AI consent, shown as an editable suggestion, never saved without the client confirming.
- **Recipes:** client recipes (ingredients from the food library, servings, macros computed); "generate a recipe" only with AI consent, as an editable draft.
- **Insights:** energy and macro history (7/30 days), days logged, adherence vs targets; a simple printable report.
- Extend existing `nutrition_logs` / `meal_logs` / `meal_log_items` rather than new tables where they fit.

**Done when:** totals equal the sum of items for a day; a barcode lookup is behind the user's chosen provider (or stubbed until then); AI features are hidden without consent and for minors.

### C7. Daily to-do and points

**Build** (`app/to-do`; replaces the tick list on Today)
- Built on the server for a local date (today or the last 14 days) from the client's active plans: **Nutrition** (plan picker, macro rings, one row per meal), **Training** (today's workout or "train on your own": pick a workout day to log), **From your plan** (this week's check-in when due, today's daily log), **habit groups**, **supplements by time slot**, **your to-dos** (client-owned reminders).
- Check-off writes the underlying log (habit log, supplement log, meal item done) and a `point_events` row (C.4); unchecking reverses both.
- Done count (x/N) and the to-do badge (hidden if the client turned the count off).

**Done when:** checking and unchecking the same item never double-scores (unit test); past days can be filled in but not future days; the counts match the plan.

### C8. Messages (with coach Phase 7)

**Build** (`app/messages`)
- One thread with the coach (plus group chats the coach adds them to, when Phase 7 has them).
- Search across messages; date separators; bubbles; reactions; message actions (copy, reply, delete own message within a short window).
- Composer: basic rich text (bold, italic, lists, links), attachments (photos, video, files; private bucket), **voice notes** (record, preview, send; transcription only with recording consent).
- Read receipts; unread count in nav and notifications.

**Done when:** a voice note and a photo arrive in the coach inbox; a client cannot see another client's group messages; deleted messages disappear for both sides.

### C9. Calendar and booking (with coach Phase 8)

**Build** (`app/calendar`)
- Month, week, day views; today; previous/next. Shows sessions, coach-added events for this client and the client's own events.
- **Book a session:** session types the coach offers, available slots in the client's time zone, confirm; cancel/reschedule within the coach's rules. Confirmations and reminders go through the outbox.
- **Add event** (client-owned). Google Calendar sync is optional and later (ask first).

**Done when:** two test clients can't book the same slot; times display correctly for a client in another time zone.

### C10. Goals and progress photos

**Build**
- **Goals** (`app/goals`): coach-set goals (from Phase 1) with category, description, overall progress %, in-progress and achieved (with date). Read-only to the client.
- **Progress photos** (`app/photos`): all check-in photos by pose (front, side, back, misc); before/after pickers with "N weeks apart"; compare modes **slider**, **side by side**, **all poses**; gallery by date; the client can delete a photo. ("Smart align" — automatic alignment — is optional and later.)

**Done when:** compare works with keyboard and touch; a deleted photo disappears for the coach too and from Storage.

### C11. Library, tools, challenges, community (with coach Phase 15)

**Build**
- **Library** (`app/library`): resources the coach shared with this client or their phase (files, links, videos, rich text), grouped by category; replaces/extends `app/documents`.
- **Interactive tools:** rendered from the coach's JSON tool definitions (Phase 15) by one safe component. Our starter set (written by us): breathing timer (box and 4-7-8), macro estimate, fasting-window calculator, sleep wind-down timer, hydration target. **No medication or injection dosing tools.**
- **Challenges** (`app/challenges`): join, daily check-in, streak, standings (display name or initials; minors excluded; hidden if the client opted out).
- **Community:** spaces the coach adds the client to (posts and comments, coach-moderated), only if coach Phase 7/15 adds spaces; otherwise hidden.

**Done when:** a resource shared with a phase appears only for clients in that phase; an opted-out client is absent from standings; tool definitions can't run scripts.

### C12. Guides, help, offline and push

**Build**
- **Page guides:** a 2-step coach-mark per page on first visit (`guide_progress` per user); replay all from Settings.
- **Help:** a help sheet with short answers and a "contact support" form (to the app owner, not the coach) with a screenshot/file; **Report a bug** with page and recent errors attached.
- **Offline:** service worker caches the shell and today's plan; the draft/retry queue from rule 10 shows a "will send when online" state.
- **Web push** for the PWA (VAPID keys; ask first), through the outbox; per-type notification settings.

**Done when:** the app opens offline to today's plan; a queued daily log sends after reconnecting; push respects `SENDING_ENABLED` and the client's settings.

### C13. Later (not now)

- **Native iOS/Android apps** (for example React Native/Expo sharing types and API with the web app).
- **Health sync:** Apple Health (iOS app only) and Health Connect (Android) with per-category choice, "sync last 30 days", imported workouts shown as context (they don't complete planned workouts or score points). Needs the health-sync permission from C1.
- **Client AI** beyond C6 (for example a check-in helper), only with AI consent and never for minors.

---

## Part E. Client actions (target list)

| Domain | Actions |
| --- | --- |
| settings | `update_profile` · `set_units` · `set_feature_prefs` · `set_daily_log_reminder` |
| privacy | `record_consent` · `withdraw_consent` · `create_privacy_request` · `export_my_data` |
| notifications | `mark_notification_read` · `clear_notifications` |
| check-in | `save_check_in_draft` · `submit_check_in` · `edit_check_in` · `upload_check_in_photo` · `delete_photo` |
| daily log | `upsert_daily_log` |
| plans | `add_own_plan` · `remove_own_plan` · `mark_meal_item` · `swap_food` · `mark_habit_task` · `mark_supplement_taken` |
| training | `save_workout_log` · `discard_workout_log` · `log_custom_workout` |
| food | `add_food_entry` · `quick_add` · `remove_food_entry` · `log_water` · `undo_water` · `set_personal_targets` · `create_recipe` |
| to-do | `add_own_todo` · `toggle_todo` |
| messages | `send_message` · `send_voice_note` · `react_to_message` · `delete_own_message` |
| calendar | `book_session` · `cancel_session` · `add_own_event` |
| challenges | `join_challenge` · `challenge_check_in` · `leave_challenge` |
| help | `contact_support` · `report_bug` · `complete_guide` |

Every action: validated, RLS-scoped, audited (actor `client`), emits its domain event.

---

## Part F. Out of scope

- Migration/import (unchanged).
- Agreements/contracts, e-signature, memberships, client billing, plan purchase, payments.
- Medication or injection dosing calculators.
- Native apps and health sync (C13, later).
- Platform marketing features.

---

## Part G. Phase report

Same template as `BUILD_SCRIPT.md` Part G, saved as `docs/blueprint/reports/client-phase-NN.md`, plus:
- Screens checked at 375px and desktop, light and dark.
- Keyboard-only pass on every new form.
- Which consents and the age gate were tested.
