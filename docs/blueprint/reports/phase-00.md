# Phase 0 report: Foundation (design system, shell, plumbing)

Date: 2026-11-20

## 1. What was built

- **Design tokens** in `app/src/app/globals.css` (`@theme`): canvas, surface, line, ink, muted, accent `#0f766e`, good/warn/bad, card/control/chip radii, Geist and Geist Mono through `next/font/google`.
- **UI primitives** in `app/src/components/ui/`: Button, Card and StatCard, Badge, PageHeader, EmptyState, Chip, Tabs, Sparkline, RingGauge.
- **Coach shell** (`app/src/components/coach-shell/`): collapsible sidebar groups from `app/src/lib/nav.ts`, top bar (⌘K search, today's date, Help, New session, Add client, Sign out), Quick Tools menu (fixed bottom-left), Assistant link (placeholder).
- **Placeholder pages** for the later phases: check-ins, messages, calendar, templates, automations, labs, league, assistant, connected AI.
- **Settings hub** (`app/src/app/coach/settings/page.tsx`): Readiness, Team, and Import (owner only).
- **Disclaimer footer** (`SiteFooter`) in the root layout, so it shows on every page.
- **Tool registry** in `app/src/lib/tools/`: schema, types, registry (refusal order, confirmation rule, audit), context builder, and the read tools `list_clients`, `get_client`, `search_app`. The `searchApp` server action is in `app/src/app/_actions/tools.ts`.
- **Local MCP server:** `list_clients` and `get_client` now run through the registry (`app/mcp/tools.ts`). The import tools are unchanged.
- **Client reads** moved to `app/src/lib/clients/reads.ts`; `app/mcp/reads.ts` re-exports them.
- **Foundation migration** `supabase/migrations/20261120100000_foundation.sql`: `domain_events`, `outbound_messages` with the guard trigger, `jobs`, `run_due_jobs()`, the pg_cron schedule, `account_features`, `record_audit_event()`, `system_settings` (`sending_enabled = 'false'`), and an `actor` column on `audit_events`.

## 2. Migrations

- `20261120100000_foundation.sql`: applied to the **local** database. **Not applied to the hosted project.** Hosted apply needs your explicit yes after the SQL is shown.

## 3. Checks

| Check | Result |
|---|---|
| Typecheck (`npm run typecheck`) | No errors |
| Lint (`npm run lint`) | No errors |
| Unit, RLS, MCP tests (`npx vitest run`) | 86 files, 1002 tests, all passed |
| Outbox stays queued with sending off (`tests/rls/foundation.test.ts`) | Covered and passing; sending is off by default |
| Job runs at its scheduled time (`run_due_jobs`) | Covered by the foundation test |
| pg_cron on the local database | `run-due-jobs` every minute, active; 10 successful runs in the 10 minutes before the check |
| Coach pages in the signed-in browser | 23 coach routes fetched from the signed-in Chrome tab; each returns 200, shows the shell, and shows its own heading with no error text. `/coach` returns 200 but has no heading and no shell; I did not check whether it redirects. |
| Visual click-through | Clients list, Client A's profile, check-ins, workouts, templates, settings, readiness |
| MCP server in Claude Desktop | **Not run.** The MCP tests cover `list_clients` through the registry. |

Earlier "Page not found" on a client page was a stale test ID (`be62290d…`) that doesn't exist in the local database. It is not a code bug. Client A's page (`6ab0257a…`) renders.

## 4. Decisions

- Non-import MCP tools moved onto the registry. The import tools stay on the CLI path, as the script says.
- Sending is controlled by a database setting (`system_settings.sending_enabled`, default `'false'`), not an environment variable. See question (b).
- pg_cron runs `run_due_jobs()` as SQL directly. There is no HTTP tick route yet. See question (c).
- Today's date in the top bar uses `useSyncExternalStore`, so server and client render the same markup (no hydration mismatch, no `setState` in an effect).
- The `audit_events.action` constraint was not widened. The code uses existing values only. See question (a).

## 5. Deviations from BUILD_SCRIPT Phase 0

- **Not built:** `/api/coach/shell` and the sidebar badges from it; the "What's new" link in the top bar; the "Search" item in Quick Tools (⌘K search exists in the top bar).
- **Not built (no page needs them yet):** Drawer, Dialog, Toast, SortableList, and the table grid/list toggle.
- **Not built:** the `/api/jobs/tick` route.
- **Not verified:** collapsed and phone-width layouts.
- **Extra:** the Program group also lists Workouts, Exercises, Supplements, Habits and Forms, which already exist.

## 6. Questions for the user

a. Widen the allowed `audit_events.action` values? This changes an existing constraint.
b. Keep `sending_enabled` as a database setting, or move it to an environment variable?
c. Build the `/api/jobs/tick` route with a secret now, or keep pg_cron SQL only?
d. Confirm the new `actor` column on `audit_events`.
e. Hosting choice, and whether to turn off public sign-up on the hosted project before it goes online.
f. Remove `app/src/lib/tools/roles.ts`? It is trivial and can go.
g. Apply `20261120100000_foundation.sql` to the hosted project? Needs your yes, with the SQL shown first.

## 7. What Phase 1 needs

- Tables: `phases` (seeded defaults), `clients.phase_id`, phase history, `goals`, `client_instructions`, and new columns on `client_coach_notes` (pin, tags).
- Intake form mapping through `form_questions.profile_field`.
- Outbox drafts for the welcome and offboarding messages.
- RLS tests for every new table.
- Client A and Client B, already imported locally, as the test data.
- No external keys or services needed.
