# LaunchSite OS: product teardown

What this is: a read-only study of LaunchSite OS (launchsite-os.com), made from your own coach account (one "Demo Client") on 2026-11-20. It covers structure, features, tools, technology, design and the Claude/MCP integration. It feeds `BUILD_SCRIPT.md` in this folder.

How it was made: by reading pages, the page structure and the network requests in the browser. Nothing was created, saved, sent or deleted. LaunchSite's source code is not public, so everything under "Technology" and "Data model" is inferred from what the browser receives, not read from their code.

Left out on purpose (you asked): **Data Upload / migration** and **Operations** (Leads, Revenue, Payments, Agreements, contracts and pricing). Plan & Billing pages are only mentioned where they show which features are gated.

Ground rule for using this: copy ideas and workflows, not their code, wording, brand, mascot or images. The build script uses our own names for everything.

---

## 1. The product in one paragraph

LaunchSite is a coaching operating system for health and fitness coaches. The coach works in a web app; clients use iOS/Android apps (and a web portal). The core loop is: the client logs daily and submits a periodic check-in → the platform grades the client's "systems" (A–F) from the answers and lab results → the coach reviews a queue of check-ins (often with an AI-drafted reply) → the coach adjusts the program (training, nutrition, supplements, habits, instructions) from templates → automations and an AI assistant take the repetitive parts. Everything the coach can do in the app is also exposed as tools to Claude and other AI clients through an MCP server.

---

## 2. Technology (observed)

| Area | What the browser shows | What it implies |
| --- | --- | --- |
| Framework | `/_next/static/chunks/...`, `turbopack-*.js`, `?_rsc=` requests on navigation | Next.js App Router, React Server Components, built with Turbopack. Same family as our app (Next 16). |
| Styling | Colors computed as `lab()` / `oklab()` / `oklch()`; utility-style class names | Tailwind CSS v4 (its default palette is defined in OKLCH). Same as our app. |
| Fonts | `geist_latin`, `geist_mono_latin` from `/_next/static/media` | Geist + Geist Mono through `next/font`. A Google Fonts sheet (Inter, Plus Jakarta Sans, DM Sans, Outfit, Space Grotesk, Nunito, Manrope) is loaded for the branding studio's font picker. |
| App shell API | `/api/coach/shell`, `/api/workspace-features`, `/api/auth/browser-session` | One call builds the shell (user, badges, nav), one returns the plan's feature flags, one checks the session. |
| AI status | `/api/ai/atelier-status` | Assistant availability / usage checked separately from page data. |
| Contextual help | `/api/guidance?guide=coach-page:profile-avatars` | A guidance system keyed by page + topic feeds tooltips and tutorials. |
| Exports | `/api/clients/{id}/export` | Server-generated CSV per client. |
| Monitoring | `POST /monitoring?o=…&p=…&r=us` | Sentry error monitoring through a same-origin tunnel route (bypasses ad blockers). |
| PWA | `manifest.webmanifest`, theme color `#0A0A0A` | Installable web app; native client apps exist on top. |
| MCP | `https://mcp.launchsite-os.com/api/mcp` | A separate host serves the MCP endpoint (Streamable HTTP). |
| Assets | `/brand/...` lockups, `/launch-bots/*.webp` | Mascot art for the assistant ("Zyx", a cat). |
| Legal | Footer on every page: educational wellness tool, not medical advice, AI may be wrong | A wellness disclaimer is part of the shell, not a single page. |

Routing is flat and readable: `/dashboard`, `/clients`, `/clients/{id}/{tab}`, `/check-ins`, `/messages`, `/calendar`, `/templates`, `/automations`, `/resources`, `/labs`, `/gamification`, `/modules`, `/ai`, `/settings/...`, `/settings/connected-ai`.

---

## 3. Information architecture

Left sidebar (dark), in collapsible groups, with badges (for example, pending check-ins):

| Group | Items |
| --- | --- |
| Main | Dashboard · Clients · Check-Ins (badge) · Messages · Calendar |
| Modules | CRM (locked add-on) · Add modules |
| Program | Templates |
| Tools | Automations · Library · Data Upload *(excluded)* · Labs · Performance League |
| Operations *(excluded)* | Leads · Revenue · Payments · Agreements |
| Account | AI Interface · MCP Server (new) · Settings |

Footer of the sidebar: avatar + name + role, theme toggle, notifications, settings, sign out.

Top bar: global search (⌘K) · today's date · Tutorials menu · Customize (dashboard layout) · What's New · New Session · Add Client.

Floating, bottom-left on every page: the assistant launcher (mascot) and a **Quick Tools** menu: Help & Support, Quick Message, Today (check-ins, quiet clients, schedule), Client Snapshot, Search, Report a bug (the AI turns a description into a bug report).

---

## 4. Sections in depth

### 4.1 Dashboard
- **Stat cards:** Active clients, Pending review (with a ring gauge), New clients (with sparkline and "vs last period"), and a **mini week calendar** (today's events, link to the calendar).
- **Today's focus:** a hero card with a short coaching prompt and an anatomy illustration.
- **Client compliance:** overall % ring plus three buckets (Compliant / Partially compliant / Needs attention) with weekly trend lines. Compliance is measured against each client's cadence (weekly, every 2 weeks, every 4 weeks). Clicking a bucket explains why each client is in it.
- **To-do board:** Kanban (To do / In progress / Done) with add, collapse, and board/list toggle. AI tools can add cards.
- **Recent messages** list.
- **Customize** lets the coach rearrange or hide widgets.

### 4.2 Clients
- **List:** cards with avatar/initials, phase, status, last check-in, quick links. Search and filters. "Add Client", "Intake & offboarding", "Onboard with AI", bulk upload.
- **Client profile header:** name, phase (e.g. "Restoration"), status, email, link to the CRM contact, **✨ Suggest adjustment** (AI), **Download report**, **Export CSV**, **Edit Instructions**.
- **16 tabs in four groups:**

| Group | Tab | What's there |
| --- | --- | --- |
| Client | Profile | Overview: phase, last check-in, active week number, status; health summary (seven grades + symptom count); week streak, check-in rate, average grade, goals done; latest check-in metrics; personal info, access, intake context. |
| | Goals | Goals with done/total. |
| Health | Check-Ins | This client's check-in history, compare, trends. |
| | System Status | The seven graded systems, why each grade, overrides, history, 3D anatomy view. |
| | Labs | Uploaded lab reports, extracted markers, AI analysis. |
| | Health Integrations | Data from phone health apps (Apple Health / Google Fit style). |
| Programming | Instructions | A client-facing instructions document. |
| | Nutrition | Meal plan(s), macros, recipes. |
| | Training | Program assignment and logs. |
| | Habits | Assigned habits and completion. |
| | Forms | Assigned forms and answers. |
| | Supplements | Supplement protocol. |
| Coaching | Sessions | Calls/sessions with the client. |
| | Notes | Private coach notes. |
| | Messages | The chat thread. |
| | Brain | The AI's memory about this client. |

### 4.3 Intake & offboarding (`/clients/intakes`)
- Three areas: Forms, Client messages (welcome/offboarding messages), Help/Q&A.
- **Intake form** and **Offboarding form**, several intake forms possible (rename, duplicate, delete).
- Questions can be badged **Profile · field**: the answer writes straight into the client's profile (name, birth date, etc.). Each question has a Mandatory switch; removed questions can be restored. "Build with AI" drafts the form. A preview link shows the client view.

### 4.4 Onboard a client with AI (`/clients/onboard`)
- Enter name + email, attach documents (PDF, image, CSV) with meal plans, supplements, training, habits, instructions → the AI drafts the whole client (plans included) → the coach reviews before anything is created.
- A check-in-history CSV in a fixed format is imported row-for-row without AI, plus a bulk path. *(Those history/bulk parts are migration and are out of scope.)*

### 4.5 Check-Ins (`/check-ins`)
- Tabs: **Check-Ins**, **Weekly Digest**, **Radar**; a **Presentation mode** button.
- KPI cards: Pending review, Reviewed, Overdue, Completion rate (30 days).
- **Needs attention:** overdue clients with days overdue and a "Send reminder" action.
- Table/grid with filters (All / Pending / Reviewed), grouped by period (last week, this month, last month). Columns: client, date, Energy, Sleep, Stress, Digestion, Recovery, Weight (with change), Symptoms. Each score shows ↑/↓ versus the previous check-in.
- A check-in can be in **Draft** state: an AI-written review waiting for the coach.
- Elsewhere in the flow: compare two check-ins, a storyline over time, compliance view.

### 4.6 Messages (`/messages`)
- Two channels: **Messages** (in-app chat) and **Email**.
- Filters: Unread, All, Recent, Starred, Groups. Filter, sort, multi-select, star.
- Start a **group chat**; **Broadcast** to many clients. Resizable conversation list. Rearrangeable sections.

### 4.7 Calendar & sessions
- Calendar with events and a booking flow (clients book appointments). "New Session" in the top bar. Sessions also appear on the client profile.

### 4.8 Templates (`/templates`)
- Template types: training, supplements, meal plans, habits, forms, instructions.
- Form templates are built from **sections** that compile into one check-in.
- Team workspace (shared templates) and **quick assign** to a client.

### 4.9 Automations (`/automations`)
- List with folders, Team view, "Build using AI", "Create automation". Status counts: Active, Paused, Needs review, Archived. Columns: name + trigger, status, total runs, active runs, updated, created.
- Seeded starters (all paused by default): AI check-in responder, AI phase advisor, AI weekly accountability coach, auto-reply to new messages, email me on check-in submitted, email me on new message, and more.
- Triggers seen: check-in submitted, phase eligible, client sent a message (plus client lifecycle events).
- Builder is a node workflow (trigger → steps). One step type starts a **Claude routine** (configured with a routine ID and an API trigger token).

### 4.10 Library (`/resources`)
- Resources in categories (tools, education, perks), shareable with clients.
- An **AI Memories** folder (the assistant's saved knowledge).
- **Custom interactive tools** (small calculators / widgets the coach or AI builds and shares).

### 4.11 Labs (`/labs`)
- Upload lab reports → AI extracts markers, units, ranges and flags → analysis. Extracted markers push system grades up or down (see 5).

### 4.12 Performance League (`/gamification`)
- Points for client actions, tiers, challenges, league standings.

### 4.13 Modules (`/modules`)
- Paid add-ons (CRM, custom branding, white-label). Commercial; not needed for our build.

### 4.14 Settings (`/settings`)
| Page | What it controls |
| --- | --- |
| Custom Branding Studio / White-label | Client portal logo, colors, font (from the curated Google Fonts list), custom domain, removing the platform's name. |
| Integrations | Third-party connections (a video tool was listed). |
| Check-In Builder | The built-in periodic check-in (see 4.15). |
| System Status Algorithm | The grading engine (see 5). |
| Daily Log Fields | What clients can log daily (see 4.16). |
| Client App Layout | Four Home stat tiles chosen from: weight, change, last check-in, check-ins this month, next check-in, streak, consistency, cycle day (female clients); and the order of the client's daily to-do. One layout for all clients. |
| Sidebar & page layout | Rearrange/hide coach navigation. |
| Food / Supplement / Exercise / Habit / Recipe databases | The coach's libraries. |
| Plan & Billing | *(excluded)* Shows plan gating: template library, automations, AI assistant, AI lab analysis, AI memory, custom check-in builder, team access (multi-coach) as separate features; client capacity per plan. |

### 4.15 Check-in builder (detail)
- A 3-step builder: Questions → Client preview → Review. Guided builds can be turned off.
- Each question is **Core** or **Graded** (graded ones feed the grading engine) and Mandatory or optional; drag or arrow to reorder, "insert here" between any two.
- Answer types seen: **Range** (min–max scale), **Count out of a total** (the app computes the %), number with a **unit** (a long list: %, score, count, steps, lb, kg, oz, g, mg, mcg, in, cm, mm, mL, L, °F, °C, bpm, ms, seconds, minutes, hours, kcal, mg/dL, mmol/L, mmHg, or custom), plus text/choice/photo types.
- Edits change the check-in used across the practice.

### 4.16 Daily log (detail)
- Built-in fields: body weight (lb/kg per client), "workout done today" (dropdown of the client's workouts), "meal plan followed" (dropdown with macros shown to the coach). Custom fields can be added ("Build with AI" too).
- Each field: on/off, audience (all clients or some), usage stat ("logged by N of M clients in 14 days").
- **Daily log reminder:** push notification at a set time, skipped on check-in day and skipped once the client has logged.

---

## 5. The grading engine ("System Status")

The most distinctive feature. Coach-tunable, with a live simulator.

- **Systems graded (7):** nervous system/adrenals, mitochondria, gut, hormones, metabolism, organs, plus **symptom load**. Each system gets a 0–1 score and a letter A–F.
- **Input weights:** each graded check-in answer contributes to one or more systems with a weight. Examples: nervous system ← low stress, sleep quality, sleep hours; mitochondria ← energy, recovery; gut ← digestion, no bloating, no bowel issues; hormones ← mood, libido, cycle; metabolism ← energy, no crash, no brain fog.
- **Grade thresholds:** per system, the minimum score for A, B, C, D (below D is F).
- **Symptom load:** maximum number of reported symptoms for each grade.
- **Lab influence:** penalty per severity point (capped) and bonus per healthy marker (capped), so lab results nudge scores.
- **Phase advancement:** grades decide when a client is eligible for the next phase (a trigger for automations and "who's ready to advance?" queries).
- Tools around it: simulator (recomputes as you change weights), Build with AI, reset to defaults, **regrade all clients**, save. On the client: why-this-grade breakdown, manual overrides, comparisons over time.

Note: the system names are functional-medicine language. For our build they become coach-defined categories with a neutral default set, and the whole feature stays a wellness tool, not a diagnosis.

---

## 6. The AI layer

### 6.1 In-app assistant ("Zyx", page `/ai`, plus a floating launcher)
- Tabs: **Chat**, **Cowork** (beta; voice), **Root-Cause Map**, **AI Brain**, **AI Programming**.
- **Usage meter:** dollars used vs a monthly allowance (shown as $0.02 / $20.00).
- New chat, saved chats (titled automatically).
- **Modes:** Assistant (does what you ask), Proactive (suggests and flags), Masterclass (teaches / explains).
- Composer: attach files, add links, **@Client** mention to load a client's context, **Skills** (reusable capabilities), **Saved prompts** (a library of reusable instructions: check-in reviews, plan-building, client messages).
- Suggested prompts show its reach: who missed a check-in, build a win-back automation, build and assign a training template, add a banner to the client portal, change the portal's accent color, who is ready to advance phases. So the assistant **acts** across the whole app, not only answers.
- The same tool set as the MCP server (the in-app assistant and MCP clients appear to share one tool layer).

### 6.2 AI Brain (memory)
- Practice-level and per-client memory (the client "Brain" tab, the Library's "AI Memories" folder). Tools: remember, search memory, forget.

### 6.3 AI Programming
- Settings that steer how the AI builds programs (the coach's methodology and defaults), used by "Suggest adjustment" and template generation.

### 6.4 Root-Cause Map
- A visual view connecting a client's symptoms and data to systems. Seen only at the tab level; not studied in depth.

### 6.5 AI elsewhere
| Where | What the AI does |
| --- | --- |
| Check-ins | Drafts the review reply (Draft state) for the coach. |
| Client header | Suggest adjustment to the current plan. |
| Onboarding | Drafts a complete client from uploaded documents. |
| Forms, daily log fields, grading algorithm, automations | "Build with AI" drafts the configuration. |
| Labs | Extracts markers from reports and writes an analysis. |
| Automations | AI responder / advisor / accountability steps. |
| Quick Tools | Turns a bug description into a report. |

---

## 7. MCP server and Claude integration (`/settings/connected-ai`)

- **Endpoint:** `https://mcp.launchsite-os.com/api/mcp` (remote MCP, Streamable HTTP, sign-in through the coach's account).
- **Size:** 382 tools: 293 coaching + 88 CRM; 188 are read-only.
- **Usage limits:** 12,000 units per day and 120,000 per month; a read costs 1 unit, a change costs 2.
- **Clients supported:** Claude (web and desktop), ChatGPT, Claude Code, Codex, with setup steps for each.
- **Connected apps list** with revoke.
- **Claude routines:** an automation step can start a Claude routine (routine ID + API trigger token), so Claude can run a job when something happens in the app.
- **Hard limits:** the server never exposes billing, credentials or ownership changes.
- **Tool naming:** verb-first snake_case, grouped by domain. Examples from the coaching set: `list_clients`, `get_client`, `create_client`, `update_client_profile`, `update_client_phase`, `get_check_ins`, `draft_check_in_review`, `review_check_in`, `send_message`, `schedule_client_messages`, `create_meal_plan`, `estimate_meal_macros`, `search_foods`, `create_workout_program`, `search_exercises`, `create_*_template`, `assign_*_template_to_client`, `get_system_status`, `update_grading_config`, `regrade_clients`, `get_labs`, `analyze_labs`, `remember`, `search_memory`, `forget_memory`, `create_automation`, `update_automation_nodes`, `toggle_automation`, `get_calendar_events`, `create_calendar_events`, `book_appointment`, `list_challenges`, `get_league_standings`, `get_attention_radar`, `get_practice_analytics`, `render_chart`, `list_chart_sources`, `get_dashboard_todos`, `add_dashboard_todo`, `update_weekly_check_in_form`, `create_daily_log_field`, `set_hydration_target`, `create_custom_tool`, `list_resources`, `share_resource_with_clients`, community and group-chat tools, week-plan tools. (Import, agreement, contract and payment tools exist too; excluded.)

Design lessons:
1. **One tool layer, two front doors.** The in-app assistant and external AI clients call the same operations, so every feature added becomes AI-usable at once.
2. **Units, not requests.** Writes cost double, which nudges agents toward reads and protects the database.
3. **Hard exclusions by category** (billing, credentials, ownership) instead of per-tool review.

---

## 8. Design system (observed)

| Token | Observed value | Use |
| --- | --- | --- |
| Page background | `#f5f4f1` (warm off-white) | App canvas |
| Card | `#fefeff`, 1px border `#d2d6dc`, radius **18px**, inner top highlight | Every panel |
| Ink | `#20242c` | Headings, big numbers |
| Body text | `#525049` (warm grey) | Paragraphs, labels |
| Accent | gold, text `#845b00`; tinted fills at 10% with 40% border | Badges, Tutorials button, highlights, progress rings |
| Secondary button | transparent, 1px border `#cdc5ae` (warm sand), radius **12px**, 13px/600 | "Add Client" |
| Small button | radius 8px, 12px/600 | Top-bar chips |
| Sidebar | near-black `#0A0A0A`, light text, gold active marker | Navigation |
| Status colors | green (compliant), amber (partial), red (needs attention); blue ring for pending | Compliance, grades |

Typography: Geist for everything; **Geist Mono, uppercase, wide letter-spacing** for small card labels ("ACTIVE CLIENTS"); big numbers ~42px/600; hero headings ~26px/600; body 16px.

Patterns worth keeping:
- Stat card = mono label + big number + tiny trend (sparkline or "vs last week").
- Every list page: KPI cards on top → "needs attention" strip → filter chips → table/grid toggle.
- Builders use "+ insert here" between rows, drag handle + up/down arrows, and a badge row per item (Core/Graded, Mandatory, Profile·field).
- Every config page has "Build with AI" next to the manual editor.
- A live preview or simulator beside anything that changes what clients see or how grades compute.
- Settings pages with a back arrow and a one-paragraph explanation of the effect.
- A persistent disclaimer footer.
- Mascot only on the assistant; the rest of the UI is calm and neutral.

Voice: short, plain, second person ("your clients"), explains consequences ("skipped once they've logged").

---

## 9. Inferred data model (excluding Operations and migration)

`accounts` (practice) · `memberships` (coach roles) · `clients` (status, phase, cadence, timezone) · `phases` · `goals` · `client_notes` · `client_instructions` · `check_in_forms` (versioned) → `check_in_questions` (kind core/graded, answer type, unit, mandatory) · `check_ins` (status: submitted/draft/reviewed) → `check_in_answers`, `check_in_media` · `daily_log_fields` → `daily_log_entries` · `grading_configs` (weights, thresholds, symptom rules, lab influence) · `system_grades` (per client, per check-in, with explanation) · `grade_overrides` · `lab_reports` → `lab_markers` · templates per type (`training`, `meal_plan`, `supplement`, `habit`, `form`, `instruction`) + `template_folders` + assignments · food / recipe / exercise / supplement / habit libraries · `conversations`, `messages`, `message_schedules`, `broadcasts` · `calendar_events`, `booking_types`, `bookings`, `sessions` · `automations` → `automation_nodes`, `automation_runs` · `resources`, `custom_tools`, `resource_shares` · `points_rules`, `point_events`, `tiers`, `challenges`, `challenge_entries` · `ai_chats`, `ai_messages`, `saved_prompts`, `ai_memories`, `ai_usage` · `mcp_connections`, `mcp_usage` · `dashboard_todos`, `dashboard_layouts` · `branding`, `client_app_layout` · `feature_flags` per account.

---

## 10. How our app compares today

| Area | LaunchSite | Our app (coaching-platform) |
| --- | --- | --- |
| Clients list + profile | 16-tab profile, header actions | Clients list and profile, assignments, messages and nutrition pages. Fewer tabs. |
| Intake / onboarding | Intake + offboarding forms with profile mapping; AI onboarding | Onboarding page, invites, forms. No profile-mapped intake, no offboarding, no AI onboarding. |
| Check-ins | Builder, review queue, AI drafts, digest, radar | Check-ins data (`check_ins`, answers, media) and forms; no review queue/builder like theirs. |
| Daily log | Configurable fields, reminders | Workout, nutrition, habit and supplement logs exist; no configurable daily log. |
| Grading engine | Full, tunable | **Readiness** page exists (a start); no tunable engine. |
| Programming | 6 template types, quick assign | Workouts/programs, meal plans, supplements, habits, forms, documents. Template-vs-assignment split partly there. |
| Labs | AI extraction | None. |
| Messaging | Chat, email, groups, broadcast, starred | 1:1 messaging. |
| Calendar / booking | Yes | None. |
| Dashboard | Widgets, compliance, Kanban | Coach home is basic. |
| Automations | Node workflows + AI steps | None. |
| Library | Resources, custom tools | Documents (shares). |
| Gamification | League | None. |
| AI assistant + memory | Yes | None in-app. |
| MCP | Remote, 382 tools, usage units | **Local** MCP server with 5 tools (clients + import). |
| Branding / layout | Branding studio, client app layout | None. |
| Team | Multi-coach (plan-gated) | Team page and memberships exist. |
| Privacy / audit | Disclaimer | Consent records, audit events, privacy migrations: **ahead** here. |

---

## 11. Where to do better than LaunchSite

- **AI that writes to clients should draft, not send,** until the coach turns on auto-send per automation. Their starters are paused by default; ours should also show a review queue for AI messages.
- **Neutral health language.** Use coach-defined categories and keep "not medical advice" visible; lab analysis must say "discuss with a healthcare provider".
- **Age awareness.** Clients under 18 (we have `birth_date`) need guardian consent, no public leaderboard by default, and no AI auto-messages.
- **One registry for tools** from day one, with tests, so the in-app assistant and MCP never drift.
- **Explain every grade** (which answers and markers moved it) and keep a full history, so a regrade is reversible.
