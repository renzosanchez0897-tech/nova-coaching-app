# NOVA

NOVA is a coaching platform for online fitness and nutrition coaches. Coaches build training programs and meal plans, send them to clients, read weekly check-ins and talk to clients in one place. Clients get a phone-friendly app with their plan for the day, their workouts, their meals and a chat with their coach.

It is one Next.js web app with two sides: the **coach dashboard** and the **client app**. The client app can be installed on the home screen like a phone app.

> Every screenshot below comes from a local test database with made-up clients. No real client data is in this repository.

![Coach dashboard](docs/screenshots/coach-dashboard.jpg)

## What coaches can do

- **Client roster and dashboard.** Active clients, who needs you this week, check-in compliance for each client over 12 weeks, average weight change and overdue check-ins.
- **One page per client.** Overview, goals, check-ins, scorecard, labs, health data, instructions, nutrition, training, habits, forms, supplements, sessions, notes and memory. Export a client's data as CSV or download a report.
- **Workout programs.** Build multi-day programs from an exercise library with demo videos (the demo clips are not in this repository). Each exercise can have sets, reps, intensity (RPE), tempo, rest, notes and an alternative exercise. Assign a program to a client on chosen weekdays.
- **Meal plans.** Build food-based plans from the food database, with daily targets, macro split, meals, instructions and alternate menus (for example training days and rest days). Duplicate a plan, or send a copy to a client.
- **Check-ins.** Clients send weekly check-ins on their own schedule. The coach reviews them and sees what is due or overdue.
- **Messages.** A chat with each client, with a side chat that stays open on every coach page.
- **Screen recorder.** Record your screen with your camera in a round bubble, for example to walk a client through their plan, then send the video in Messages.
- **Client view.** See a client's app exactly as they see it, read only, without signing in as them.
- **More:** calendar and coaching sessions, supplements, habits, custom forms, a welcome questionnaire, automations, a coach library, more coaches by email invite, and importing clients from another platform.
- **English and Portuguese.** The whole app can switch language.

| Client page | Workout program builder |
| --- | --- |
| ![Client overview](docs/screenshots/coach-client-overview.jpg) | ![Workout builder](docs/screenshots/coach-workout-builder.jpg) |
| **Meal plan builder** | **Client's current meal plan** |
| ![Meal plan builder](docs/screenshots/coach-meal-plan-builder.jpg) | ![Client nutrition](docs/screenshots/coach-client-nutrition.jpg) |
| **Messages** | **Assigned workouts** |
| ![Messages](docs/screenshots/coach-messages.jpg) | ![Client training](docs/screenshots/coach-client-training.jpg) |
| **Screen recorder** | **Client view** |
| ![Screen recorder](docs/screenshots/coach-screen-recorder.jpg) | ![Client view](docs/screenshots/coach-client-view.jpg) |

## What clients get

- **Home:** what is next today (a meal or a workout), the week's consistency, meals eaten and the next check-in.
- **Plans:** the meal plan with every food and its amount, meals to tick off, food swaps and the coach's instructions; the training plan with each day's exercises.
- **Workout logger:** sets, reps, weight and effort for each exercise, with a rest timer.
- **Check-in:** the weekly check-in, plus a daily log (weight, sleep, energy, steps).
- **Messages** with the coach, notifications, progress, labs, documents and privacy settings.
- **Sign-in** with a join code from the coach, and **Forgot password** with an email link.

| Home | Meal plan | Training plan |
| --- | --- | --- |
| ![Client home](docs/screenshots/client-home.jpg) | ![Client meal plan](docs/screenshots/client-meal-plan.jpg) | ![Client workouts](docs/screenshots/client-workouts.jpg) |

| Sign in | Forgot password |
| --- | --- |
| ![Sign in](docs/screenshots/sign-in.jpg) | ![Forgot password](docs/screenshots/forgot-password.jpg) |

## Stack

| Part | What it uses |
| --- | --- |
| Web app | Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind CSS 4 |
| Database, sign-in, files | Supabase: Postgres with row-level security, Supabase Auth, Supabase Storage |
| Email | Nodemailer through an SMTP provider (Brevo) |
| Hosting | Vercel |
| Tests | Vitest, with PGlite to test the database rules on a real Postgres |

## Folders

| Folder | What is in it |
| --- | --- |
| `app/` | The Next.js app. Pages are in `app/src/app` (`coach/` for coaches, `app/` for clients), shared code in `app/src/lib`, tests in `app/tests` |
| `app/mcp/` | A local-only MCP server that lets Claude Desktop read clients and run imports on the local database |
| `supabase/` | The Supabase settings and every database change, in order, in `supabase/migrations/` |
| `docs/` | Plans, the import format, email setup and these screenshots |
| `scripts/` | `backup-live.sh` makes a private backup of the live database on this Mac |

## Run it locally

You need Node.js, Docker and the Supabase CLI.

```bash
supabase start                                   # local Postgres, sign-in and storage in Docker
cd app
cp .env.example .env.development.local           # add the local URL and anon key from `supabase status`
npm install
npm run dev                                      # http://localhost:3001
```

Emails do not leave the machine in development: they land in the local test mailbox at http://127.0.0.1:54324.

Checks:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Database changes

Every change to the database is a new file in `supabase/migrations/`, named by date. Apply new files locally with `supabase migration up`. The row-level security tests in `app/tests/rls` run every migration on a fresh Postgres and check who can read and write each table.

For the live database: make a backup first with `bash scripts/backup-live.sh` (it stays on the Mac, never in git), then apply the new migrations to the linked project with `supabase db push`.

## Deploys

The live app runs on Vercel. Deploys are made by hand from `app/` with the Vercel CLI (`vercel deploy --prod`). This GitHub repository is not connected to Vercel, so pushing here does not change the live app. Settings with keys are stored in Vercel's environment settings, never in this repository; `app/.env.example` lists them with empty values.

## Security

- Every table has row-level security: a coach sees only their own workspace, and a client sees only their own data. Tests check this for each table.
- Database functions check who is calling before they read or change anything.
- Every page is sent with security headers (HSTS, no framing by other sites, no MIME sniffing, a strict referrer policy and a permissions policy). See `app/next.config.ts`.
- Passwords need at least 8 characters, and new accounts confirm their email.
- Sign-in is rate limited at the edge, and the database only accepts encrypted connections.
- Coach actions such as exports and deletions are written to an audit log.
- No keys are kept in the code. Only the public Supabase URL and anon key reach the browser.
- A separate tool, [NOVA Watchman](https://github.com/renzosanchez0897-tech/nova-watchman), watches sign-ins and unusual activity on the live app.

## License

No license. All rights reserved.
