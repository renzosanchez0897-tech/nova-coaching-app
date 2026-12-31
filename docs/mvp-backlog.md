# Coaching platform: MVP backlog (slice 1, web app)

Owner: agent 2 (project manager). Date: 2026-11-10. Status: draft for agent 1 review.
Sources: the competitor research notes (kept private) (sections 2, 5, 8) and README.md. The decisions already made (web app first, Supabase, $90 plus $10 per extra coach, clients unlimited) are not reopened here.

## 1. Goal

Give one coaching business a working web app with this core loop: the owner invites coaches, a coach adds a client and builds and assigns a workout, the client joins with a code, logs each set of the day's workout, and submits a weekly check-in that coaches can read. The slice also builds two things every later phase depends on: row-level security (RLS) that keeps each account's and each client's data separate, and an account and membership model that supports the $90 plus $10-per-extra-coach price. It runs as one Next.js app on Supabase, and the client side installs to the home screen. Billing, messaging, push, meal plans, video, courses, habits, AI and native apps are not in this slice.

## 2. In scope: user stories

"Coach" means a user with an owner or coach membership in an account. "Client" means a user linked to a client row. In this slice a user is either a coach or a client, not both.

### Account and coaches

1. **Owner creates an account.** As a new user, I want to sign up and create a coaching account, so that I become its owner.
   - Sign-up asks for name, email and password. Afterwards the user picks "Create a coaching account" or "Join with a code".
   - Creating an account is one database function call. It creates the account, the owner membership and the profile together, or none of them.
   - The account has a name and a weight unit (kg or lb, see open question 2). The owner can edit both.

2. **Owner invites extra coaches.** As the owner, I want to invite another coach by link, so that the coach can work with the account's clients.
   - Only the owner sees invite controls. The invite link is shown once and expires after 7 days. Only a hash of the link token is stored.
   - Opening the link signs the person in or up, then shows "Join as coach". Accepting creates a coach membership and marks the invite used.
   - A used, expired or revoked link shows "This invite is no longer valid."
   - The owner can revoke an unused invite and remove a coach. A removed coach loses access at once. The owner membership cannot be removed.

3. **Owner sees the billable seat count.** As the owner, I want to see the billable coach count and the monthly price, so that the pricing rule is visible before billing exists.
   - The team page shows active coach memberships (owner included) and the price: $90 + $10 x (count - 1).
   - The page says billing is not active yet and that clients are not counted.
   - The price formula is one function with unit tests: 1 coach gives $90, 3 coaches give $110.

### Roster and join

4. **Coach adds a client and gives a join code.** As a coach, I want to add a client and get a join code, so that the client can link to this account.
   - The form asks for client name (required) and contact email (optional, stored only; no email is sent in this slice).
   - A new client shows as Invited. The code is 8 characters from a 32-character alphabet with no 0, O, 1 or I. It is shown once, with a Copy button.
   - Regenerate code replaces the code. The old code stops working at once. Codes expire after 14 days and work once.
   - The roster lists every client of the account with name, status (Invited or Active) and join date.

5. **Client joins with a code.** As a client, I want to enter my coach's code after signing up, so that I see my own workouts and check-ins.
   - The Join screen takes one code, trimmed and case-insensitive.
   - One database function links the client row to the signed-in user, sets the status to Active and marks the code used, in one step. The roster updates to Active.
   - A wrong, expired or used code shows the same message: "That code is not valid."
   - After 10 failed attempts by one user within an hour, the user sees "Too many attempts. Try again later." Failed attempts are logged in join_attempts.
   - Before joining, the user can read no client, workout or check-in data (tested).

### Exercise library

6. **Starter library.** As a coach, I want about 30 starter exercises on day one, so that I can build a workout without typing exercises.
   - A seed migration adds 30 exercises. Each has a name, a muscle group from a fixed list (Chest, Back, Shoulders, Arms, Legs, Glutes, Core, Full body, Cardio), optional equipment and a one-line cue.
   - Names are generic (no brand names). No videos.
   - Every signed-in coach and client can read the starter exercises. Nobody can edit or delete starter exercises in the app.

7. **Coach adds exercises.** As a coach, I want to add and edit my own exercises, so that the library covers what I coach.
   - The add form asks for name (required), muscle group (required, same list), equipment and cue (optional).
   - A name already used in the starter library or the account's library is rejected (case-insensitive).
   - Coach-added exercises are visible to coaches of that account only. Coaches can edit exercises the account added. Deleting is not in this slice.

### Program builder

8. **Coach builds a workout.** As a coach, I want to build a workout from library exercises with sets, reps and rest, so that I can assign it.
   - A workout has a name (required) and optional notes.
   - Each exercise row has sets (whole number, 1 to 10), reps (text such as "8" or "8-10", up to 20 characters) and rest in seconds (0 to 600, default 90).
   - Exercises can be added, removed and moved up or down. No drag and drop.
   - Saving is one step. An invalid row blocks saving and is marked on that row.

9. **Coach assigns a workout to a client.** As a coach, I want to assign a workout to a client on a date, so that it appears on the client's Today view.
   - Pick a client (an invited client sees the workout after joining) and a date, default today. The same workout can go to many clients and dates.
   - Assigning copies the workout's exercise rows (name, cue, sets, reps, rest) into the assignment. Later edits to the workout do not change existing assignments.
   - The client page lists assignments by date and name. Removing one asks for confirmation and deletes its logged sets too.

### Client Today and logging

10. **Client sees today's workouts.** As a client, I want to see my workouts for today, so that I know what to do.
    - Today lists the client's assignments dated on the device's date.
    - Each workout shows its name, notes, and each exercise with cue, sets, reps and rest.
    - With no assignments, Today shows "Nothing assigned today."
    - A client reads only the client's own assignments. Workouts and workout rows are not readable by clients at all (tested).

11. **Client logs each set.** As a client, I want to log reps done, optional weight and a done flag for each set, so that the coach can see what I did.
    - Each set row has reps done (whole number, 0 to 100), weight (optional, in the account's unit) and a Done button.
    - Tapping Done saves that set. Reps and weight save when the field loses focus. A saved set shows a check mark.
    - A failed save keeps the typed values, shows an error on that set and offers Retry.
    - Logged sets can be edited at any time. No edit history in this slice.
    - The coach sees logged sets on the client's assignment page.

### Weekly check-in

12. **Client submits a weekly check-in.** As a client, I want to submit my weight, energy and notes each week, so that the coach can follow progress.
    - Fields: weight (required, one decimal, 20 to 500 kg or 45 to 1100 lb), energy (required, a choice from 1 to 5) and notes (optional, up to 1000 characters).
    - One check-in per client per week. Weeks start on Monday (open question 3). Submitting again in the same week updates it and shows the time of the update.
    - The database enforces the same limits (check constraints and a unique key on client and week).

13. **Coach reviews check-ins.** As a coach, I want to see each client's check-ins, newest first, so that I can review progress.
    - The client page lists week, weight, change from the previous week, energy, notes and submitted time. No chart in this slice.
    - Coaches see check-ins of clients in the same account only (tested).
    - The client sees only the current week's check-in on Today, not the history.

### Install

14. **Client installs the app to the home screen.** As a client, I want to add the app to my home screen, so that it opens like an app.
    - The web app manifest sets name, short name, start URL (the client Today page), standalone display, theme and background colors, and icons at 192 px, 512 px and maskable.
    - A minimal service worker with no offline cache is registered, so Android Chrome offers the install prompt.
    - On a phone browser outside standalone mode, Today shows a dismissible hint. iPhone Safari gets the Share, then Add to Home Screen steps. Android Chrome gets an Install button when the browser offers the prompt.
    - The hint hides when the app runs from the home screen. Dismissal is kept in localStorage, wrapped in try/catch. If storage fails, the hint shows again.

## 3. Out of scope for this slice

- Stripe billing and Connect: the price is shown, not charged, until payment design is done.
- Messaging (1:1 and group): needs realtime and notification design first.
- Web Push: needs the installed app and push keys first; a later phase.
- Meal plans and food database: a separate data model, and USDA terms are not checked yet.
- Video (exercise and check-in): licensing and storage are the largest hidden cost (research section 5.4).
- Courses and community: depend on messaging and content tools.
- Habits and metric charts: not part of the weekly core loop.
- AI insights and assistants: vendor claims are unverified; needs real data first.
- Native store apps: web first is decided; an Expo wrapper is phase 3.
- Also out: progress photos (sensitive images), rest countdown timer (rest shows as text), drag-and-drop ordering (up and down buttons instead), recurring weekly programs (assign by date instead), emailed invites (copyable links instead), data export and account deletion (needed before public launch; see section 7).

## 4. Milestones

Terms "built" and "verified" are defined in section 6.

### M1 Foundation
- Next.js scaffold (App Router, TypeScript, Tailwind), with scripts for dev, build, typecheck, lint and test.
- Supabase wiring from .env.local. A committed .env.example with empty values only.
- Routes: /coach/* for the coach dashboard, /app/* for the client app, in one app.
- Email and password sign-up, sign-in and sign-out.
- Migrations for the entities in section 5, with RLS enabled on every table.
- RLS test suite (section 6), with allowed and denied checks.
- Done when: typecheck, lint and build pass with placeholder env values; migrations apply to an empty database; the RLS suite passes. Sign-in is built but not verified until you supply keys.

### M2 Coach side
- Stories 1 to 4 and 6 to 9.
- Done when: unit tests pass (price formula, join code rules, workout validation); RLS tests for coach tables pass; on your project, a coach can create an account, invite a coach, add a client, build a workout and assign it.

### M3 Client side
- Stories 5, 10, 11 and 14.
- Done when: a client joins with a code; Today shows the day's assignments; logged sets survive a reload; RLS tests cover client reads and writes; the manifest passes a static check; the install hint appears at phone width. On your project: join, Today and logging work end to end.

### M4 Check-ins
- Stories 12 and 13.
- Done when: a client submits and updates a check-in in the same week; the coach sees the history; the limits match in the form and the database; RLS tests cover check-ins across clients and across accounts.

### M5 Verification and polish
- Run the end-to-end script (section 6) on your project.
- Check cross-account access on your project, using two accounts.
- Phone-width pass on client pages: 16 px side gutter, no horizontal scroll, touch targets at least 44 px.
- Empty, loading and error states on every screen. Labels and visible focus on all forms.
- Done when: the end-to-end script passes, every item in the section 6 checklist is ticked, and no known bug blocks the flow.

## 5. Core data entities

Names and purpose only. The migrations define the fields.

- accounts: the workspace and the billing unit. Holds name and weight unit.
- profiles: one per user, with a display name.
- memberships: a user's role in an account (owner or coach) and status (active or removed).
- coach_invites: one-time coach invite links, stored as hashes.
- clients: roster rows. Hold name, status, the link to the user after joining, and a hash of the join code with its expiry.
- join_attempts: failed join tries per user, for the rate limit.
- exercises: starter rows (no account) and coach-added rows (one account).
- workouts: the coach's workout templates.
- workout_exercises: the rows of a template (exercise, position, sets, reps, rest).
- assignments: one workout given to one client on one date.
- assignment_exercises: a copy of the template rows at assignment time.
- set_logs: one row per logged set.
- check_ins: one weekly check-in per client per week.

The account_id is copied onto child tables so the RLS rules stay simple to write and test.

**Account and membership model for the pricing**
- A user joins an account through a membership with role owner or coach. The owner membership is created when the account is created.
- The billable count is the number of active memberships in the account. The price is $90 + $10 x (count - 1). Clients are not in any count.
- The price is computed, not stored. A later Stripe phase stores one subscription per account, with quantity equal to the coach count, updated on invite acceptance and removal.
- Research section 5.2 lists coach_clients, whose status drives billing. This slice drops it. Under the $10-per-coach price, clients add nothing to the bill.

## 6. Definition of done

- **Built:** the code, unit tests, RLS suite and local checks pass. No hosted Supabase project is needed.
- **Verified:** the same flow passes against your Supabase project.

The slice is done only when it is verified. Until you supply keys, each milestone can reach "built" but not "verified".

Checklist:
- Typecheck, lint and build pass (with placeholder env values, not real keys).
- Unit tests pass: price formula, join code rules, workout validation, week start, energy range.
- RLS suite passes, and every denied case has a matching allowed case.
- The build output contains no service role key. The app does not use the service role key in this slice.
- The end-to-end script passes on your project (below).
- Manifest and install hint checked at phone width.

RLS matrix (must pass):
- A client cannot read, insert, update or delete another client's clients row, assignments, assignment_exercises, set_logs or check_ins.
- A client cannot read workouts or workout_exercises at all.
- A client cannot point a row at another client's or another account's data by changing account_id or client_id.
- A coach of account B cannot read or write account A's accounts, memberships, coach_invites, clients, exercises, workouts, assignments, set_logs or check_ins.
- A coach who is not the owner cannot create invites, rename the account or remove a coach.
- An anonymous user reads nothing from any table.
- Each denied case runs next to an allowed case (owner, coach or own client succeeds). This stops a policy that blocks everything from passing.

End-to-end script (on your project):
1. Owner signs up and creates an account.
2. Owner invites a second coach on the account; the coach accepts.
3. Owner adds a client and gets a join code.
4. Client signs up and joins with the code.
5. Owner builds a workout and assigns it for today.
6. Client logs every set on Today, reloads, and the values stay.
7. Client submits a check-in.
8. Owner sees the check-in. A coach of a second account does not.

**What needs your Supabase project URL and anon key:** the end-to-end script, the hosted RLS run, sign-in and sign-up, join, Today and logging in a real browser, and the install check on a real phone. You put the URL and anon key into .env.local yourself. Do not paste them in chat or commit them. Agents do not create accounts on your hosted project, so you create the test users: owner A, a second coach on account A, client C, and owner D for a second account.

**What can be verified without them:** typecheck, lint, build, unit tests, the RLS suite run against a local Postgres (if open question 6 is approved), migrations applied to an empty local database, manifest static checks, and the phone-width layout with mock data.

## 7. Risks and open questions

Risks:
1. Silent RLS failures. A wrong policy usually returns empty results, not an error, so a bug can look like "no data". The paired allowed and denied tests guard against this.
2. Local tests are not the hosted project. A local Postgres needs a stand-in for auth.uid(), and your Supabase project can still differ (grants, settings). The end-to-end run on your project is the final check.
3. Health data. Weights, energy and notes are health-related, and this slice has no data export or deletion. Before real clients join, you need a privacy policy and a deletion path.
4. Email. Sign-up confirmation uses Supabase's built-in sender, which is rate limited and not meant for production. Plan custom SMTP (research section 5.1 names Resend or Postmark) before real clients sign up.
5. Join codes. About 40 bits of randomness, expiry, single use and the attempt limit make guessing impractical. But the attempt limit is per user, so someone can create many users to retry. Add an edge rate limit before launch.
6. Dates. Today uses the client's device date, so a client in another time zone can see a different day. Accepted for the MVP.

Open questions for you:
1. Do all coaches in an account see all of its clients? Recommended: yes, with no per-coach assignment in this slice.
2. Weight unit: kg or lb? It applies to check-ins and set loads.
3. Should check-in weeks start on Monday?
4. Sign-up: email confirmation on or off for the MVP?
5. Coach invites: copyable link only, with no emails? Recommended: yes.
6. May I add two npm dev dependencies: PGlite (a local Postgres for RLS tests) and Playwright (browser tests)? Playwright also downloads a browser binary, which needs your explicit OK. PGlite must be able to switch roles for the RLS tests; this is checked in M1.
