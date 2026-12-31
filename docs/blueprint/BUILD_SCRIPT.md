# Build script: a full coaching OS on top of coaching-platform

This is the prompt for your coding assistant (Claude Code) to grow `coaching-platform` into a LaunchSite-class app. The feature study it is based on is `docs/blueprint/LAUNCHSITE_ANALYSIS.md`.

**Out of scope for this script:** migration/import (the existing Import page, CLI and format stay as they are) and Operations (leads, revenue, payments, agreements/contracts, billing, plans, Stripe). See Part F.

## How to use it

Work one phase per session (or per branch/PR). Start each session with:

> Read `docs/blueprint/BUILD_SCRIPT.md` Parts A–C and `docs/blueprint/LAUNCHSITE_ANALYSIS.md`. Then do **Phase N** only. Follow Part A. Finish with the phase report from Part G.

Phases are ordered by dependency. Phase 0 must come first; after that, 1–9 are the product core, 10–14 the AI and Claude layer, 15–16 polish. Do not start a phase until the previous phase's "Done when" checks pass.

---

## Part A. Rules for the coding agent (every session)

1. **Local only.** Use the local Supabase at `http://127.0.0.1:54321`. Never connect to, migrate or seed the hosted project listed in `.env.local`.
2. **Never run `supabase db reset`.** The local database holds imported real clients. Apply new migrations with `supabase migration up`. For tests that need a clean database, use the test setup in `app/tests` (or a separate schema/database), never the dev data.
3. **New migrations only.** Never edit a migration that is already applied. One migration per logical change, named `NNNN_feature.sql` like the existing ones.
4. **RLS on every new table**, scoped by account. Coaches see only their account; clients see only their own rows; nothing is readable anonymously. Every phase adds RLS tests: coach A cannot read coach B's data; client X cannot read client Y's.
5. **Nothing reaches a real client in development.** Every message, email, push notification or reminder goes into the outbox (Phase 0) and is delivered only when `SENDING_ENABLED=true`. Default is off.
6. **AI never sends on its own by default.** AI output that a client would see is saved as a draft for the coach to approve. Auto-send is a per-automation switch the coach turns on explicitly (Phase 13).
7. **Wellness, not medicine.** No diagnosis language. Keep the disclaimer footer on every coach and client page. Lab analysis always tells the reader to discuss results with a healthcare provider.
8. **Minors.** Clients under 18 (from `birth_date`) need a guardian-consent flag before health data, labs or AI features are used for them; they are hidden from leaderboards; AI auto-send is never allowed for them.
9. **Don't copy LaunchSite.** No code, copy text, names, mascot, images or exact colors from it. Build the same workflows in our own words and look.
10. **Every operation goes through the tool registry** (Part C.1) so it is usable by the UI, the in-app assistant and MCP from day one.
11. **Audit.** Every write records an `audit_events` row with the actor (`user`, `assistant`, `mcp:<connection>`, `automation:<id>`).
12. **Stop and ask** before: adding a paid service or API key, changing auth, changing or removing existing tables/columns, anything touching import tables, anything that could send to a client, or when the existing code doesn't match what this script assumes. Write the question in the phase report instead of working around it.
13. **Tests and checks every phase:** typecheck, lint, unit tests, RLS tests, and a manual click-through of the new screens in the browser at `http://localhost:3001`.

---

## Part B. Starting point (what already exists)

Read these before Phase 0 and keep using them; extend, don't duplicate.

- **Stack:** Next.js 16 (App Router, Turbopack), React 19, Supabase (`@supabase/ssr`, `@supabase/supabase-js`), Tailwind v4 (`app/src/app/globals.css`). No component library yet.
- **Coach routes** (`app/src/app/coach/...`): clients, clients/[id] (+ assignments, messages, nutrition), documents, exercises, forms (+ new, [id]), habits, import, readiness, supplements, team, workouts (+ new, [id]).
- **Client routes** (`app/src/app/app/...`): today, nutrition, messages, forms/[id], documents, privacy. Plus `onboarding`, `invite/[token]`, `sign-in`, `sign-up`.
- **Tables** (from `supabase/migrations`): accounts, account_settings, memberships, profiles, coach_invites, join_attempts, clients, client_coach_notes, consent_records, audit_events; body_metrics, check_ins, check_in_media; forms, form_questions, form_assignments, form_submissions, form_answers; programs, program_weeks, program_days, program_day_exercises, workouts, workout_exercises, exercises, assignments, assignment_exercises, workout_logs, set_logs; foods, food_servings, food_aliases, meal_plans, meal_plan_meals, meal_plan_items, nutrition_plans, nutrition_meals, nutrition_targets, nutrition_logs, meal_logs, meal_log_items; supplements, supplement_assignments, supplement_logs; habits, habit_assignments, habit_logs; documents, document_shares; conversations, conversation_members, messages; import_* and imported_* tables (do not touch).
- **Readiness** (`coach/readiness`, `readiness.sql`): an existing scoring start. Read it before Phase 5.
- **Local MCP server** (`app/mcp/`: `server.mjs`, `tools.ts`, `guards.ts`, `protocol.ts`, `reads.ts`, `session.ts`, `README.md`): stdio server for Claude Desktop with `list_clients`, `get_client`, `import_dry_run`, `import_run`, `import_rollback`; local-only guard, owner-only imports, signs in as the coach so RLS applies. Keep it working; Phase 0 moves its non-import tools onto the registry.
- **Docs:** `docs/IMPORT_FORMAT.md`, `docs/upgrade-plan.md`, `docs/mvp-backlog.md`, `docs/migration/*`.

If any of this turns out to be different in the code, note it in the phase report.

---

## Part C. Architecture decisions

### C.1 One tool registry for UI, assistant and MCP
Create `app/src/lib/tools/`:

```ts
// app/src/lib/tools/types.ts
export type ToolEffect = 'read' | 'write' | 'send' | 'destructive';

export interface ToolContext {
  supabase: SupabaseClient;          // signed in as the acting coach, so RLS applies
  accountId: string;
  userId: string;
  actor: 'user' | 'assistant' | `mcp:${string}` | `automation:${string}`;
  audit(event: string, data: Record<string, unknown>): Promise<void>;
}

export interface ToolDef<I, O> {
  name: string;                      // verb_noun, snake_case, unique
  title: string;
  description: string;               // written for an AI reader: when to use it, what it returns
  domain: 'clients' | 'check_ins' | 'daily_log' | 'scoring' | 'programming' | 'messaging'
        | 'calendar' | 'dashboard' | 'labs' | 'memory' | 'automations' | 'library'
        | 'league' | 'settings' | 'help';
  effect: ToolEffect;
  roles: Array<'owner' | 'coach' | 'assistant_coach'>;
  feature?: FeatureKey;              // C.5
  input: Schema<I>;                  // one schema → runtime validation + JSON Schema for AI/MCP
  run(ctx: ToolContext, input: I): Promise<O>;
}
```

- Use the validation style already in `app/mcp/guards.ts` if it can produce JSON Schema; otherwise add `zod` (ask first, per rule 12).
- Server actions and route handlers call the same `run` functions, so the UI, the assistant and MCP can't drift.
- `send` tools never deliver directly: they write to the outbox (C.3). `destructive` tools are hidden from AI by default.
- A registry test asserts: unique names, every tool has a description and schema, no tool in an excluded domain (Part F), and every `send`/`destructive` tool requires confirmation.

### C.2 Domain events
Table `domain_events (id, account_id, client_id, type, payload jsonb, created_at)`. Written by the registry after successful writes (and by DB triggers where client actions happen, such as a check-in submit). Types to start: `client.created`, `client.phase_changed`, `check_in.submitted`, `check_in.reviewed`, `check_in.overdue`, `daily_log.logged`, `message.received`, `lab.uploaded`, `grade.changed`, `phase.eligible`, `session.booked`, `goal.completed`. Automations (Phase 13), notifications and the assistant's proactive mode read from here.

### C.3 Outbox and jobs
- `outbound_messages (id, account_id, client_id, channel: in_app|email|push, kind, body, status: draft|approved|queued|sent|failed|cancelled, created_by_actor, approved_by, send_after, …)`.
- `jobs (id, kind, run_at, payload, status, attempts, last_error)` processed by a protected route handler (`/api/jobs/tick`, secret header) called every minute by `pg_cron` + `pg_net` locally.
- Delivery happens only when `SENDING_ENABLED=true`. In-app chat messages written by the coach in the UI are delivered immediately as today; everything automated, scheduled or AI-written goes through the outbox.

### C.4 AI provider
- Anthropic API through `@anthropic-ai/sdk`, server-side only, key in `ANTHROPIC_API_KEY` (ask the user before adding it).
- Model names in env with defaults: `AI_MODEL_CHAT=claude-sonnet-5-5`, `AI_MODEL_FAST=claude-haiku-5-5` (extraction, titles, classification). Check docs.claude.com for current SDK usage (tool use, streaming, prompt caching) before writing the client.
- Every call logs `ai_usage (account_id, user_id, feature, model, input_tokens, output_tokens, cost_usd, created_at)`; a per-account monthly budget blocks calls when reached.
- One `lib/ai/context.ts` builds client context (profile, phase, last check-ins, grades, current plans, memories) with a size cap, so every AI feature uses the same context.

### C.5 Feature flags
`account_features (account_id, feature, enabled)`, read once in the shell. Features: `templates`, `automations`, `ai_assistant`, `ai_labs`, `ai_memory`, `check_in_builder`, `league`, `calendar`, `team`. No billing logic; flags are switched on manually for now.

### C.6 Folder layout
`app/src/lib/<domain>/` for logic and queries, `app/src/lib/tools/<domain>.ts` for tool defs, `app/src/components/ui/` for primitives, `app/src/components/<domain>/` for feature components, routes under `coach/...` and `app/...` as today.

---

## Part D. Phases

Each phase lists **Build**, **Tools** (added to the registry) and **Done when**.

### Phase 0. Foundation: design system, shell, plumbing

**Build**
- Design tokens in `globals.css` with Tailwind v4 `@theme` (our own palette; replace the accent with the brand color):
  ```css
  @theme {
    --color-canvas: #f6f5f2;  --color-surface: #ffffff;  --color-line: #dcdfe4;
    --color-ink: #1d2128;     --color-muted: #5b5a55;
    --color-accent: #0f766e;  /* brand color */
    --color-good: #15803d;    --color-warn: #b45309;     --color-bad: #b91c1c;
    --radius-card: 16px;      --radius-control: 10px;    --radius-chip: 8px;
    --font-sans: var(--font-geist-sans); --font-mono: var(--font-geist-mono);
  }
  ```
  Geist and Geist Mono through `next/font`. Dark sidebar (`#111214`) with light text and an accent active marker.
- UI primitives in `components/ui/`: Button (primary, secondary, ghost, danger), Card, StatCard (mono uppercase label + big number + trend slot), Badge, Chip filters, Tabs, Table with grid/list toggle, Drawer, Dialog, Toast, EmptyState, Sparkline, RingGauge, SortableList (drag handle + up/down + "insert here"), PageHeader (back link, title, one-line explanation, actions).
- **Coach shell:** collapsible sidebar groups (Main: Dashboard, Clients, Check-ins, Messages, Calendar · Program: Templates · Tools: Automations, Library, Labs, League · Account: Assistant, Connected AI, Settings), badges from one `/api/coach/shell` call, top bar (⌘K search, date, Help, What's new, New session, Add client), floating Quick Tools menu (Quick message, Today, Client snapshot, Search, Report a bug) and assistant launcher (placeholder until Phase 10). Collapsed/mobile layouts.
- Disclaimer footer on every coach and client page.
- Plumbing from Part C: registry skeleton + tests, `domain_events`, outbox, `jobs` + tick route + pg_cron, `account_features`, audit helper.
- Move the local MCP server's `list_clients` and `get_client` onto the registry; leave the import tools as they are.

**Tools:** `list_clients`, `get_client`, `search_app` (R).

**Done when:** every existing page renders inside the new shell with no broken routes; registry tests pass; the local MCP server still lists clients in Claude Desktop; an outbox row stays `queued` with `SENDING_ENABLED` unset; a job scheduled 1 minute ahead runs.

### Phase 1. Client workspace

**Build**
- **Clients list:** cards and table views, search, filters (status, phase, check-in due/overdue, tag), quick actions.
- **Phases:** `phases (account_id, name, order, description, color)`; `clients.phase_id`; phase history table. Seed defaults the coach can rename.
- **Client profile** at `coach/clients/[id]/<tab>`, tabs in four groups (render a placeholder for tabs whose phase hasn't been built):
  - Client: **Overview**, **Goals**
  - Health: **Check-ins**, **Scorecard**, **Labs**, **Health data** (placeholder; needs native app)
  - Programming: **Instructions**, **Nutrition**, **Training**, **Habits**, **Forms**, **Supplements**
  - Coaching: **Sessions**, **Notes**, **Messages**, **Memory**
- Header: avatar, name, phase, status, email; actions: Suggest adjustment (Phase 11), Download report (PDF of overview + last 4 check-ins + plans), Export CSV, Edit instructions.
- **Overview:** phase, last check-in, current program week, status, scorecard summary (Phase 5), week streak, check-in rate, goals done, latest check-in metrics, personal info, intake answers (including imported intake history, read-only).
- **Goals:** `goals (client_id, title, target, due_on, status, completed_at)`.
- **Notes:** extend `client_coach_notes` (pin, tags).
- **Instructions:** one rich-text document per client (`client_instructions`), visible in the client app.
- **Intake & offboarding** at `coach/clients/intakes`: intake and offboarding forms (built on the existing forms tables) with questions that map to profile fields (`form_questions.profile_field`), mandatory switches, preview link; welcome and offboarding message drafts (saved to the outbox as drafts).

**Tools:** `get_client_summary`, `create_client`, `update_client_profile`, `set_client_phase`, `set_client_status`, `list_goals`, `upsert_goal`, `get_client_notes`, `add_client_note`, `get_instructions`, `update_instructions`, `export_client_csv`.

**Done when:** Client A and Client B (imported) show complete overviews with their imported history; the CSV and PDF download; intake answers with a profile mapping update the profile; RLS tests pass for every new table.

### Phase 2. Check-in builder and client check-in flow

**Build**
- First read how `check_ins`, `forms` and the imported check-in tables relate. Prefer extending the forms system (a form with `kind = 'check_in'`) if it can carry the fields below; otherwise add `check_in_forms` / `check_in_questions`. Write the decision in the report.
- **Builder** (`coach/settings/check-in`), three steps: Questions → Client preview → Review & publish. Versioned: publishing creates a new version; past check-ins keep their version.
- Question fields: `key` (stable, used by scoring), label, help text, `role` (core | graded), mandatory, answer type, unit, options, min/max, `invert` (higher is worse).
- Answer types: scale (min–max), count out of a total (stores both + computed %), number with unit (unit list: %, score, count, steps, lb, kg, oz, g, mg, mcg, in, cm, mm, mL, L, °F, °C, bpm, ms, s, min, h, kcal, mg/dL, mmol/L, mmHg, custom), yes/no, single choice, multi choice (used for symptoms), short text, long text, photo(s), video.
- **Cadence per client** (exists in client settings): weekly / every 2 weeks / every 4 weeks, day of week. Compute `next_due_on`; a nightly job marks overdue and emits `check_in.overdue`.
- **Client app:** `app/check-in` form with progress, drafts saved locally, photo/video upload to Storage, submit emits `check_in.submitted`; the history list shows the coach's review.

**Tools:** `get_check_in_form`, `update_check_in_form`, `list_check_ins`, `get_check_in`.

**Done when:** a coach publishes a form; a test client submits it with photos; the submission shows up with its version; the overdue job flags a client past due; old imported check-ins still display.

### Phase 3. Check-in inbox

**Build** (`coach/check-ins`)
- KPI cards: Pending review, Reviewed (period), Overdue, Completion rate (30 days).
- **Needs attention** strip: overdue clients with days overdue and "Send reminder" (creates an outbox draft or queued reminder per rule 5).
- Table/grid with filters (all, pending, reviewed, client, phase), grouped by period; columns built from the core questions (for example energy, sleep, stress, digestion, recovery), weight with change, symptoms; ↑/↓ versus the previous check-in.
- **Review screen:** answers, photos side by side with a previous check-in (compare picker), trends, coach notes, reply editor, "mark reviewed". A check-in can carry a `review_draft` (Phase 10 fills it with AI) shown as **Draft**.
- **Weekly digest:** one page summarizing all check-ins in a week (who improved, who dropped, who's missing).
- **Radar:** clients ranked by risk signals (drop in scores, missed check-ins, low adherence, unanswered messages) with the reason shown.
- **Presentation mode:** full-screen, one client at a time, keyboard next/previous.
- **Storyline** on the client's Check-ins tab: timeline of check-ins, phase changes, plan changes, goals.

**Tools:** `compare_check_ins`, `list_overdue_clients`, `get_attention_list`, `save_check_in_review_draft` (W), `submit_check_in_review` (send), `send_check_in_reminder` (send).

**Done when:** a pending check-in can be reviewed and its reply lands in the client app (in-app, coach-initiated); reminders stay in the outbox; digest and radar list the right clients for seeded test data.

### Phase 4. Daily log and client home

**Build**
- `daily_log_fields (account_id, key, label, type, unit, built_in, enabled, audience: all|selected, order)` + `daily_log_values (client_id, field_id, date, value)`. Built-ins: body weight (writes `body_metrics` too), workout done (dropdown of the client's assigned workouts), meal plan followed (dropdown of their plans; coach sees the macros). Custom fields of any check-in answer type.
- Settings page with usage per field ("logged by N of M clients, last 14 days").
- **Daily reminder** at a coach-set time in the client's timezone; skipped on check-in day and once the client has logged (queued through the outbox).
- **Client home layout** (`coach/settings/client-app`): pick 4 home tiles from weight, change, last check-in, check-ins this month, next check-in, streak, consistency, cycle day (only when relevant); order the client's daily to-do. Client `app/today` renders from it.
- Streak and consistency computed in SQL views.

**Tools:** `list_daily_log_fields`, `create_daily_log_field`, `update_daily_log_field`, `get_daily_logs`, `get_client_app_layout`, `update_client_app_layout`.

**Done when:** a client logs for a day and the tiles update; a reminder is queued only when the rules say so; turning a field off hides it from clients.

### Phase 5. Scoring engine ("Scorecard")

**Build**
- Read `readiness` first and fold it into this (keep its data).
- Pure TypeScript module `lib/scoring/`, no database calls:
  ```ts
  grade(config: GradingConfig, answers: AnswerMap, symptoms: string[], labs: LabMarker[]):
    { categories: Array<{ key; score /*0..1*/; letter /*A–F*/; contributions: Contribution[] }>;
      symptomLoad: { count; letter } }
  ```
  - Categories are coach-defined. Default set (neutral names): Sleep & stress, Energy & recovery, Digestion, Mood & hormones, Metabolic steadiness, General wellbeing, plus Symptom load.
  - Input weights: question key → category, weight, invert. Answers normalized to 0..1 by type (scale by min/max, count by %, yes/no as 1/0).
  - Thresholds per category for A, B, C, D (below D = F); symptom count limits per letter.
  - Lab influence: penalty per out-of-range severity point and bonus per in-range marker, each capped.
  - Every result carries `contributions` (which answers/markers moved the score and by how much).
- Tables: `grading_configs` (versioned, one active per account), `client_grades (client_id, check_in_id, config_version, result jsonb, computed_at)`, `grade_overrides (client_id, category, letter, reason, by, until)`.
- Grades computed on `check_in.submitted` and `lab.confirmed`; emits `grade.changed`.
- **Phase rules:** per phase, the grades needed to advance (for example "no category below C for 2 check-ins"); emits `phase.eligible`. Advancing is always a coach action.
- **Settings page** `coach/settings/scoring`: weights editor, thresholds table, symptom limits, lab influence, phase rules, **live simulator** (pick a client or type answers; result updates as weights change), reset to defaults, save as new version, **regrade all clients** (background job, report of changes).
- **Client Scorecard tab:** current letters, "why this grade" per category, history chart, overrides with reason.

**Tools:** `get_scorecard`, `explain_grade`, `get_grading_config`, `simulate_grading` (R), `update_grading_config`, `regrade_clients`, `override_grade` (W), `list_phase_eligible_clients` (R).

**Done when:** unit tests cover normalization, inverted questions, thresholds, symptom load, lab caps and a golden example; regrade produces the same letters twice in a row; the simulator matches the stored grade for the same inputs.

### Phase 6. Templates and libraries

**Build** (`coach/templates`)
- Six template types sharing one shell (folders, search, tags, duplicate, archive, "used by N clients", share with team): **Training** (on existing programs/workouts), **Meal plan** (existing meal plans; training/rest day types), **Supplements**, **Habits**, **Forms** (built from reusable sections that compile into one form, including the check-in), **Instructions** (rich text with variables like `{{first_name}}`).
- Template vs assignment: assigning copies the template into the client's plan (existing "Use as current plan" pattern); later template edits don't change assigned plans unless the coach pushes them (show a diff).
- **Quick assign:** pick client(s) → pick template(s) → start date → preview → confirm (assigning to a real client is a confirmed action).
- Libraries under Settings: Foods (with aliases and servings), Recipes (new: ingredients from foods, macros computed, steps, photo), Exercises (video link, muscle group, equipment), Supplements, Habits.
- Client Programming tabs show the active plan, history and adherence (from logs).

**Tools:** `list_templates`, `get_template`, `create_training_template`, `create_meal_plan_template`, `create_supplement_template`, `create_habit_template`, `create_form_template`, `create_instructions_template`, `update_template`, `assign_template` (W, confirm), `search_exercises`, `create_exercise`, `search_foods`, `estimate_meal_macros`, `create_recipe`, `list_supplements`, `list_habits`, `get_client_program`.

**Done when:** each template type can be created, assigned to a test client and seen in the client app; macros for a recipe match a hand calculation; editing a template doesn't silently change an assigned plan.

### Phase 7. Messaging

**Build** (`coach/messages`)
- Inbox with Unread, All, Recent, Starred, Groups; search, sort, multi-select (mark read, star, archive), resizable list.
- **Group chats** (existing `conversations` with several members) and **broadcasts** (one message → many individual threads; always previewed and confirmed, goes through the outbox).
- **Scheduled messages** and **saved replies** (variables like `{{first_name}}`).
- Attachments (Storage), read receipts, typing state optional.
- **Email channel:** coach-side email thread view; sending through the outbox with a provider adapter (no provider wired until the user picks one).

**Tools:** `list_conversations`, `get_messages`, `draft_message` (W), `send_message`, `schedule_message`, `broadcast_message` (send), `create_group_chat` (W).

**Done when:** a broadcast to 3 test clients creates 3 queued outbox rows and nothing is delivered with sending off; starred/unread filters are correct; RLS tests cover group membership.

### Phase 8. Calendar and sessions

**Build**
- `calendar_events` (coach events), `session_types` (name, length, location/video link, buffer), `availability` (weekly hours + exceptions), `sessions` (client, type, start, status, notes).
- Coach calendar (week/month/agenda), "New session" from the top bar, client Sessions tab with notes per session.
- **Booking:** clients book from their app within availability; confirmations and reminders go through the outbox. No payments.
- Optional later: Google Calendar sync (the user has a Google Calendar connector; ask first).

**Tools:** `list_calendar_events`, `create_calendar_event` (W), `list_availability` (R), `book_session` (send), `cancel_session` (destructive, confirm).

**Done when:** a client books a slot, it can't be double-booked, and the reminder job queues at the right time in the client's timezone.

### Phase 9. Dashboard

**Build** (`coach` home)
- Stat cards: active clients, pending reviews, new clients (with trend), week strip with today's sessions.
- **Today's focus:** one prioritized suggestion (from radar, overdue, phase eligibility).
- **Compliance:** overall % ring + compliant / partial / needs attention by cadence; click to see why per client.
- **To-do board:** `dashboard_todos` Kanban (to do, in progress, done), list toggle, links to clients.
- Recent messages, upcoming sessions.
- **Customize:** show/hide/reorder widgets (`dashboard_layouts` per user).

**Tools:** `get_dashboard_todos`, `add_dashboard_todo`, `update_dashboard_todo` (W), `get_compliance_overview`, `get_practice_metrics`, `render_chart` (R, returns chart data + spec).

**Done when:** numbers match direct SQL counts for seeded data; layout changes persist per user.

### Phase 10. In-app AI assistant

**Build**
- Assistant drawer (from the launcher) and full page `coach/assistant`: chats saved and auto-titled, streaming replies, attachments (PDF, image, CSV), links, **@client** mentions (loads context via C.4), **saved prompts** library, **modes**: *Do it* (acts with tools), *Watch* (proactive: reads `domain_events`, suggests), *Teach* (explains, no writes).
- Tool use through the registry. Reads run straight away. `write` tools show an inline confirmation card with the exact change (a coach setting can auto-approve writes). `send` and `destructive` tools always need a click.
- Usage meter (this month's AI spend vs budget) in the header.
- **Check-in AI drafts:** on `check_in.submitted`, a job writes `review_draft` using the client's context and the coach's style; the inbox shows it as Draft.
- **Suggest adjustment** on the client header: proposes plan changes as a diff the coach can apply per item.
- Assistant name and avatar are settings (our own; no mascot borrowed).

**Tools:** `suggest_plan_adjustment` (R, returns proposal), `draft_check_in_review` (W). The assistant also uses every registry tool allowed for the coach's role and features.

**Done when:** "which clients missed their check-in this week?" answers from `list_overdue_clients`; "build a habit template and assign it to the test client" ends in two confirmation cards and the right rows; nothing is sent without a click; usage rows are recorded.

### Phase 11. Memory, AI programming, Build-with-AI, AI onboarding

**Build**
- **Memory:** `ai_memories (account_id, client_id nullable, kind: fact|preference|decision|methodology, content, source, created_by, created_at)` with full-text search (pgvector later, if needed). Client **Memory** tab and a practice memory page: view, edit, delete. The assistant uses `remember` only when the coach says so or confirms a suggestion.
- **AI programming settings:** the coach's methodology (training style, nutrition approach, supplement philosophy, tone of voice, things to never suggest), used in every generation prompt.
- **Build with AI** buttons on: check-in builder, intake form, daily log fields, scoring config, automation builder, templates. Each produces a draft in the normal editor; nothing is saved until the coach saves.
- **Onboard with AI** (`coach/clients/onboard`, single client): name + email + documents → extracted draft (profile, plans, supplements, habits, instructions) → review screen → create. No invite is sent automatically. (History CSV import stays in the existing Import page, out of scope.)

**Tools:** `remember` (W), `search_memory`, `list_memories` (R), `forget` (destructive, confirm), `get_programming_preferences` (R), `update_programming_preferences` (W), `draft_client_from_documents` (W, draft only).

**Done when:** a remembered preference changes the next generated draft; deleting a memory removes it from search; onboarding a sample PDF creates nothing until the coach confirms.

### Phase 12. Labs

**Build**
- `lab_reports (client_id, file, collected_on, lab_name, status: uploaded|extracted|confirmed)`, `lab_markers (report_id, name, value, unit, ref_low, ref_high, flag, confidence)`, `marker_catalog` (canonical names, aliases, units, conversions).
- Upload (coach or client) → AI extraction (fast model) → **coach confirms each marker** (edit value/unit/range) → `lab.confirmed` → scoring (Phase 5) uses confirmed markers only.
- Client Labs tab: reports, marker table with flags, trend per marker across reports, AI summary in plain language with the provider-discussion note.
- Gated by `ai_labs` and by minor consent (rule 8).

**Tools:** `list_lab_reports`, `get_lab_markers`, `analyze_labs` (R), `extract_lab_report`, `confirm_lab_markers` (W).

**Done when:** a sample report extracts, the coach corrects one marker, and the grade changes only after confirmation.

### Phase 13. Automations

**Build** (`coach/automations`)
- `automations (account_id, folder, name, status: draft|active|paused|needs_review|archived, trigger, graph jsonb, auto_send bool)`, `automation_runs (automation_id, event_id, status, steps jsonb, started_at, finished_at, error)`.
- **Triggers:** any `domain_events` type + schedules (daily/weekly at a time) + filters (phase, tag, cadence, grade).
- **Steps:** condition/branch, wait, create draft message, send message (only if `auto_send`), notify coach (in-app), email coach, assign template (confirm unless `auto_send`), add to-do, set phase (always needs coach approval), add memory, AI step (prompt + client context → draft text or a decision used by a branch), webhook (signed), **start a Claude routine** (a webhook preset: routine ID + trigger token stored encrypted; check docs.claude.com for the current routines trigger API before building it).
- Visual builder (vertical node list with branches is enough to start), test run against a chosen client with a dry-run log, run history, folders, "Build with AI".
- Starter automations, all created **paused**: AI check-in reply draft, phase-eligible alert, weekly accountability draft, new-message auto-acknowledge draft, email me on check-in, email me on new message, overdue reminder, win-back draft for inactive clients.
- Safety: per-client and per-automation rate limits, loop guard (an automation can't trigger itself), `needs_review` when a step fails 3 times, auto-send impossible for minors.

**Tools:** `list_automations`, `get_automation`, `list_automation_runs` (R), `create_automation` (W, always created paused), `update_automation` (W), `set_automation_status` (W; activating one with `auto_send` needs confirmation).

**Done when:** "check-in submitted → AI draft → notify coach" runs end to end on a test client with a full run log; a test run never writes to the outbox as `queued`; a loop is refused.

### Phase 14. MCP server for Claude (remote)

**Build**
- Keep the local stdio server (`app/mcp`) and have it expose the registry (minus `destructive`, plus its existing import tools).
- Add a **remote MCP endpoint** (`/api/mcp`, Streamable HTTP) that serves the same registry. Follow the current MCP specification and authorization spec (modelcontextprotocol.io) so it can be added as a custom connector in Claude (web, desktop) and in Claude Code. Coach signs in through our auth; the server acts as that coach under RLS.
- **Scopes:** read-only or read+write per connection; `send` tools require `confirm: true` in the call and are off for new connections until the coach enables them; `destructive` tools are never exposed.
- **Usage units:** read = 1, write/send = 2; per-account daily and monthly caps (start at 5,000/day and 50,000/month, editable by the owner); `mcp_usage` table; a clear error when a cap is reached.
- **Connected AI page** (`coach/settings/connected-ai`): setup steps for Claude, Claude Code and other MCP clients, list of connections (client name, scopes, last used, units used), revoke, usage chart, tool catalog browser (name, description, effect) generated from the registry.
- Every MCP call is audited with `mcp:<connection>`.

**Done when:** Claude Desktop (local) and a remote MCP client can list clients and read a scorecard; a write without the scope is refused; a `send` without `confirm: true` is refused; revoking a connection stops it immediately; caps enforce correctly.

### Phase 15. Library and league

**Build**
- **Library** (`coach/library`, extends documents): resources (file, link, video, rich text) in folders and categories (education, tools, perks), share with clients or phases, client app Library page. **Interactive tools:** small calculators defined as JSON (inputs, formula, output text) rendered by one safe component, never arbitrary code. Built manually or with "Build with AI".
- **League** (`coach/league`, opt-in per client): points rules (check-in on time, daily log, workout logged, habit streak), tiers, challenges with start/end and rules, standings (display name or initials; minors excluded), client app view.

**Tools:** `list_resources`, `create_resource` (W), `share_resource` (send), `create_interactive_tool` (W), `list_challenges`, `get_standings` (R), `create_challenge`, `award_points` (W).

**Done when:** a shared resource appears only for the right clients; points are awarded once per event (idempotent); a minor never appears on standings.

### Phase 16. Branding, layout and help

**Build**
- **Client portal branding:** logo, accent color, font from a short curated list, app name; live preview of the client app.
- **Coach sidebar layout:** reorder/hide items per user.
- **Help system:** contextual guides keyed by page (`help_guides (page_key, topic, body)`), a Help menu with short tours, "What's new" entries, "Report a bug" (AI turns the description + current page + recent errors into a structured report saved to `bug_reports`).
- Error monitoring (ask the user before adding a service such as Sentry).
- PWA manifest for the client app.

**Tools:** `get_branding`, `update_branding` (W), `report_bug` (W).

**Done when:** the client app shows the coach's branding; help guides appear on the matching pages; a bug report captures the page and recent errors.

---

## Part E. Tool catalog (target)

Effect: R = read, W = write, S = send (outbox + confirmation), D = destructive (confirmation; never on MCP).

| Domain | Tools |
| --- | --- |
| clients | `list_clients` R · `get_client` R · `get_client_summary` R · `create_client` W · `update_client_profile` W · `set_client_phase` W · `set_client_status` W · `list_goals` R · `upsert_goal` W · `get_client_notes` R · `add_client_note` W · `get_instructions` R · `update_instructions` W · `export_client_csv` R |
| check_ins | `get_check_in_form` R · `update_check_in_form` W · `list_check_ins` R · `get_check_in` R · `compare_check_ins` R · `list_overdue_clients` R · `get_attention_list` R · `save_check_in_review_draft` W · `draft_check_in_review` W · `submit_check_in_review` S · `send_check_in_reminder` S |
| daily_log | `list_daily_log_fields` R · `create_daily_log_field` W · `update_daily_log_field` W · `get_daily_logs` R |
| scoring | `get_scorecard` R · `explain_grade` R · `get_grading_config` R · `simulate_grading` R · `update_grading_config` W · `regrade_clients` W · `override_grade` W · `list_phase_eligible_clients` R |
| programming | `list_templates` R · `get_template` R · `create_training_template` W · `create_meal_plan_template` W · `create_supplement_template` W · `create_habit_template` W · `create_form_template` W · `create_instructions_template` W · `update_template` W · `assign_template` W · `get_client_program` R · `suggest_plan_adjustment` R · `search_exercises` R · `create_exercise` W · `search_foods` R · `estimate_meal_macros` R · `create_recipe` W · `list_supplements` R · `list_habits` R |
| messaging | `list_conversations` R · `get_messages` R · `draft_message` W · `create_group_chat` W · `send_message` S · `schedule_message` S · `broadcast_message` S |
| calendar | `list_calendar_events` R · `list_availability` R · `create_calendar_event` W · `book_session` S · `cancel_session` D |
| dashboard | `get_dashboard_todos` R · `add_dashboard_todo` W · `update_dashboard_todo` W · `get_compliance_overview` R · `get_practice_metrics` R · `render_chart` R |
| labs | `list_lab_reports` R · `get_lab_markers` R · `analyze_labs` R · `extract_lab_report` W · `confirm_lab_markers` W |
| memory | `search_memory` R · `list_memories` R · `remember` W · `forget` D · `get_programming_preferences` R · `update_programming_preferences` W · `draft_client_from_documents` W |
| automations | `list_automations` R · `get_automation` R · `list_automation_runs` R · `create_automation` W · `update_automation` W · `set_automation_status` W |
| library | `list_resources` R · `create_resource` W · `create_interactive_tool` W · `share_resource` S |
| league | `list_challenges` R · `get_standings` R · `create_challenge` W · `award_points` W |
| settings | `get_client_app_layout` R · `update_client_app_layout` W · `get_branding` R · `update_branding` W |
| help | `search_app` R · `report_bug` W |

Naming rules: `verb_noun`, snake_case; descriptions say when to use the tool, what it returns and what it changes; list tools are paginated (`limit`, `cursor`) and return ids plus a short label so an AI can chain calls.

---

## Part F. Out of scope (do not build, do not expose as tools)

- **Migration / Data Upload:** the Import page, `npm run import`, import tables, the import format and its MCP tools stay exactly as they are. No changes in this script.
- **Operations:** leads/CRM pipeline, revenue/MRR, payments and client billing, agreements/contracts/e-signature, pricing and plans, Stripe.
- **Platform billing:** subscriptions, plan limits by payment, upgrade flows. (Feature flags are set manually.)
- **Account ownership and credentials:** transferring ownership, deleting the account, API keys or secrets via tools.
- **Native apps and health-app sync** (Apple Health, Google Fit): later; the Health data tab is a placeholder.
- **Voice assistant mode, 3D anatomy view, custom domains/white-label:** later, if wanted.

---

## Part G. Phase report (end of every phase)

Write `docs/blueprint/reports/phase-NN.md` with:
1. What was built (screens, tables, tools), in a short list.
2. Migrations added (file names) and whether `supabase migration up` applied them cleanly.
3. Checks run: typecheck, lint, unit, RLS, manual click-through (pages visited), with results.
4. Decisions made (for example, check-in builder on forms vs new tables) and why.
5. Anything that didn't match this script or Part B.
6. Questions for the user (rule 12), if any.
7. What the next phase needs.
