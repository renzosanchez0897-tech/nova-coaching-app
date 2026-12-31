# LaunchSite OS: client app teardown

What this is: a read-only study of the **client side** of LaunchSite OS (`launchsite-os.com/client/...`), made from the "Demo Client" account on 2026-11-23. It is the companion to `LAUNCHSITE_ANALYSIS.md` (coach side) and feeds `CLIENT_BUILD_SCRIPT.md`.

How it was made: by reading pages, opening views and sheets, and closing them. Nothing was submitted, saved, logged, sent or swapped. The check-in form was not advanced past step 1, because that could save a draft the coach would see; steps 2–3 are described from a completed check-in instead. "Guided" workout mode was not opened.

Left out on purpose: **Agreements** (contracts), **Memberships / billing** and the client plan purchase page (Operations), and anything about data upload or migration.

Same ground rule as before: copy workflows, not code, wording, brand, mascot or images.

---

## 1. The client experience in one paragraph

The client opens the app to a calm, personal home: a greeting, the one or two things to do next, their tools, four stat tiles and a weight trend. Everything they do feeds the coach: a weekly check-in (sliders, symptoms, photos), an optional daily log (weight, sleep, energy, mood and custom metrics), a daily to-do list generated from their plans (meals, workouts, habits, supplements) that also earns league points, a full food diary, workout logging with set-by-set detail, and a chat with the coach. Plans the coach assigns are read-only and clearly labelled; the client can add their own alongside. Privacy is handled per purpose, with each permission saved and withdrawable on its own.

---

## 2. Information architecture

**Desktop:** dark left sidebar, collapsible groups:

| Group | Items |
| --- | --- |
| Main | Dashboard · Check-Ins · Messages · Calendar |
| Plan | Plans · Meal Logger · To-Do (count badge) |
| Progress | Integrations · Goals · Photos · Challenges |
| Account | Library · Agreements *(excluded)* · Settings |

Sidebar footer: avatar, name, role ("Client"), Report a bug, dark-mode toggle, notifications bell with unread count, sign out.

**Pages not in the sidebar:** Daily Log (`/client/daily-log`, reached from Home and the Check-Ins tab), Community (`/client/community`, appears once the coach adds the client to a space), Privacy choices (`/client/privacy`), Memberships and plan purchase *(excluded)*.

**Mobile:** slim dark top bar (menu, logo, dark mode, notifications) + bottom tab bar (Home, Check-In, To-Do). The Meal Logger has its own floating pill tab bar (Home, Diary, Add, Foods, Dashboard).

**Everywhere:** a floating help button (bottom right) opens **Help & support**, a chat with the platform's human support team (not the coach). A legal footer sits on every page: education and wellness only, not medical advice, call emergency services in an emergency, plus links to Medical Disclaimer, Privacy Policy, Consumer Health Data and Terms.

**Page guides:** each page shows a 2-step coach-mark the first time ("what this page is", "where to find it again"); all guides can be replayed from Settings (`?tour=1`).

---

## 3. Pages in depth

### 3.1 Home (`/client/dashboard`)
- Eyebrow line: weekday and date, plus "check-in day: Monday".
- Serif greeting by time of day with the first name, and one short encouraging line.
- **Next up** card: the next useful actions as rows (complete this week's check-in; N to-dos left today), each linking to its page.
- **Your tools** list: Plans, Daily Log, Messages, Goals, each with a soft-colored icon tile and a one-line subtitle.
- **Four stat tiles** (chosen by the coach in Client App Layout): here weight, consistency %, streak (weeks), check-ins this month.
- **Weight trend** chart (area line) with change since start.

### 3.2 Check-Ins (`/client/check-ins`)
- Header: "check-in day: Monday · due today"; **check-in streak** in weeks.
- Two tabs: **Check-In** and **Daily Log**.
- **3-step weekly check-in** (Step 1 of 3 shown):
  - Step 1: date, weight; five 1–10 sliders (energy, sleep quality, stress, digestion, training recovery) each with a one-line hint; sleep hours slider (4–12 h); **symptom checklist** as multi-select chips (12 options such as fatigue, brain fog, bloating, headaches, poor sleep, afternoon crash); **workout completed** (single choice from the client's assigned workouts, or rest); **meal plan followed** (choice from their plans, or none).
  - Steps 2–3 (seen on a completed check-in): free-text notes; **body-composition photos** in four poses (front, side, back, misc).
- **Trends:** multi-line chart of the five scores over recent check-ins; weight chart with change vs the first visible check-in.
- **Previous check-ins:** cards with five score tiles, sleep hours, weight with change, symptom chips, "photos attached", status (**Reviewed**). Expanding shows every answer, the notes and the photos. Each has **Edit check-in** (the client can correct a past one).

### 3.3 Daily Log (`/client/daily-log`)
- **Recent trends** tiles from the coach's chosen fields (in the demo: weight, glucose, sleep, energy, HRV).
- **30-day streak:** "10/30 days logged" with a colour strip from no entry → low → high energy.
- Form: date; *Biometrics*: weight, workout completed (the scheduled workouts with their dates, or rest), meal plan followed; *Wellbeing*: sleep hours, HRV, energy 1–10, mood 1–10 (labelled ends); notes; Save entry.
- **Recent history:** one row per day with every value (weight, temperature, sleep, glucose, energy, mood) and the note.

### 3.4 Plans (`/client/plans`)
Five sections, each opening in a sheet, each with a PDF export (and one "Export PDF" for all):

| Section | What the client sees |
| --- | --- |
| **Nutrition** | **Grocery list** across all meal plans (collapsible). Meal plans grouped as "Assigned by your coach" (gold lock badge, left gold rule) and "Added by you" (removable). Each plan shows its daily targets (kcal, P/C/F). Plan viewer: collapsible instructions; meals with items (quantity chip + food), a check-off circle per item and per meal, macro tiles per meal; **Swap** on every item → list of foods with similar macros, a % match and the portion recalculated to the same calories → Save swap. |
| **Training** | Assigned program (length in days, number of workouts) and client-added programs; **Log a custom workout**; **training history** (date, workout name, RPE badge, exercises and sets; expandable). Program viewer: day cards by date, "Up next" highlight, rest days with a one-line recovery note; workout card with exercises labelled for supersets (A, A, B, B), sets × reps chip, info popover (description + demo video link), video thumbnail, coach notes; buttons **Guided** (step-by-step mode) and **Log workout**. |
| **Supplements** | A schedule grid: rows = supplements (with dose note), columns = time slots (AM fasted, breakfast, lunch, dinner, evening, pre-bed), cells = how many. Instructions and notes sections. |
| **Habits** | Habit groups as cards (for example a morning routine): purpose line, "since" date, progress x/3, today's tasks with frequency (daily) and check-offs. |
| **Instructions** | The coach's written instructions, or an empty state ("your coach hasn't written these yet"). |

**Workout logger** (sheet): per exercise "Didn't do this" and "Different machine"; each set has reps and weight, mark done ✓ or skipped ✕, **set options** (bodyweight), set notes ("paused, tempo"); **Compare** with the last time; Save workout, Cancel, Discard workout.

### 3.5 Meal Logger (`/client/meal-log`)
A small food-diary app inside the app:
- **Diary:** date navigation; **daily targets** from a personal goal or one of the coach's plans; "macros only" vs "foods" view; target rows (energy, protein, carbs, fat) with Edit goal; **water** as cups (tap to log, tap the last one to undo; target 2.5 L); meals (breakfast, lunch, dinner, snacks) and "Add a meal"; links to My recipes and History.
- **Add sheet:** meal chips; **Search**, **Barcode**, **Photo**, **Quick add**; recent foods with one-tap add; Add water.
- **Foods:** custom recipes: Create recipe, **Generate recipe** (AI).
- **Dashboard:** tabs Dashboard / Charts / Report; energy history bar chart (7 days); a list of days with foods logged and kcal.

### 3.6 To-Do (`/client/to-do`)
- "Built from your plan", for today or any of the last 14 days; done count (0/12); **+10 points per completed item → Performance League**.
- Sections: **Nutrition** (plan picker, macro rings for calories/protein/carbs/fat, one row per meal with kcal and macros), **Training** ("train on your own": pick which workout day to log), **From your plan** (complete this week's check-in, complete today's daily log), **habit groups** with their tasks, **Supplements** with their time slots, **Your to-dos** (the client's own reminders, add/check).

### 3.7 Messages (`/client/messages`)
- One conversation with the coach; search across all messages; date separators; coach bubbles grey with initials, client bubbles blue.
- Per message: actions menu and reactions.
- Composer: rich text (bold, italic, underline, headings, lists, link, code, colour), attach photos/video/files, voice note.

### 3.8 Calendar (`/client/calendar`)
- Month / week / day views, today, previous/next.
- Shows sessions, appointments and coach-added events (weekly review, bloodwork draw, deload week starts) plus synced Google events.
- **Connect Google Calendar**, **Add event**.

### 3.9 Integrations (`/client/health/integrations`)
- **Apple Health** and **Health Connect** tabs. Apple Health connects only from the iPhone app: open the app → Settings → Health Integrations → choose categories → sync last 30 days.
- **Imported workouts** (for example from a watch) appear as context; they do not complete a planned workout or award points.

### 3.10 Goals (`/client/goals`)
- Set by the coach; overall progress % (1 of 4 achieved); in-progress goals with a measurable description and a category chip (Health, Lifestyle, Performance); achieved goals with the date.

### 3.11 Progress photos (`/client/progress-photos`)
- Pose tabs (front, side, back, misc); **before** and **after** date pickers with "N weeks apart".
- Compare modes: **slider**, **side by side**, **smart align** (lines the two photos up), **pair**, **all poses**.
- Gallery grouped by check-in date.

### 3.12 Challenges, Community, Library
- **Challenges:** join a challenge and check in daily to build a streak (empty state until the coach creates one).
- **Community:** spaces the coach adds the client to (empty state).
- **Library:** shared guides, materials and links; **interactive tools**: breathing exercise (box / 4-7-8, timed), macro calculator, sleep wind-down timer, fasting-window calculator, a stool-chart guide, a glucose–ketone index scorer, a digestion self-test, and two **injection dosing calculators** (peptide reconstitution, testosterone dosing). We should not build the dosing calculators (see section 7).

### 3.13 Settings (`/client/settings`)
- **Profile:** full name, phone, date of birth, gender; photo.
- **Measurement units:** weight (lb/kg), body measurements (in/cm), temperature (°F/°C), distance (mi/km), workout weight (lb/kg). Changing units converts the display; stored values keep their meaning.
- **Account:** email, change password, sign out, delete account (with a warning about recurring memberships).
- **Features:** replay the dashboard guide or any page guide; show/hide the to-do count; **Performance League** opt-out (hides it and removes the client from rankings); link to Privacy; **Daily Log reminder** time ("follow my coach" default, none, or any 15-minute slot).

### 3.14 Privacy choices (`/client/privacy`)
Per-purpose permissions, each with its own status ("permission recorded" / "no confirmation recorded"), Save and Withdraw:
1. **Wellness coaching information:** confirms the person is **at least 18** and allows the coach and platform to use the health information they provide; states the platform doesn't sell health data, use it for ads or train AI on it.
2. **AI assistance:** processing by named AI providers for summaries and drafts.
3. **Wearable / Apple Health / Health Connect sync.**
4. **Recording and transcription** of sessions.
5. **Marketing messages** from the coach.
6. **Additional sharing** (needs a stated purpose and recipient).

Plus a data download and a **request form** for access, correction, export, deletion and withdrawal. Withdrawing stops future collection but doesn't erase what was already collected (deletion is a separate request).

### 3.15 Notifications and help
- **Notifications** panel: plan updated, new meal plan assigned, account notices; dismiss one or clear all.
- **Help & support:** chat with the platform's support team, with file attachments, for billing, bugs or anything the AI couldn't answer.

---

## 4. Design (client side)

Same system as the coach app, tuned to be warmer and more personal:

| Element | Observed |
| --- | --- |
| Greeting | **Serif** (Georgia), 32px / 500, slightly tight tracking, two lines ("Good evening, / Demo."). |
| Eyebrows and tile labels | Geist 10px / 600, uppercase, 1.2px letter-spacing, muted warm grey. |
| Numbers in tiles | Monospace, with a small unit next to them ("163.8 lb", "75 %"). |
| Cards | Near-white on a warm off-white canvas, 16px radius, hairline border. |
| Sidebar | Near-black; active item = gold tint at about 16% with light text, 10px radius. |
| Tool rows | Pastel icon tiles (sage, blue, peach, pink) + title + one-line subtitle + chevron. |
| Coach-assigned content | Gold "Assigned by your coach" pill with a lock, gold left rule on the group. |
| Charts | Gold line with a soft gold area fill; dashed gridlines; date ticks. |
| Chat | Client bubbles blue (right), coach bubbles light grey (left) with initials. |
| Sheets | Large rounded modal with icon tile, title, download icon and close; nested sheets for detail (plan → meal → swap). |
| Meal Logger | Floating pill tab bar, centred; the Add sheet uses large coloured action tiles. |
| Dark mode | Toggle in the header/sidebar. |

Voice: second person, short, encouraging, never clinical ("a few small actions today keep your momentum going"; "recovery is part of the program").

---

## 5. How the client side feeds the coach side

| Client action | Lands on the coach side as |
| --- | --- |
| Weekly check-in | Review queue item, grades (scoring engine), trends, photos for compare |
| Daily log | Daily metrics, adherence, streaks, the daily-log usage stats |
| To-do check-offs | Adherence per plan type + league points |
| Meal logs, water | Nutrition adherence vs targets, energy history |
| Workout logs (sets, RPE, swaps) | Training history, progression |
| Food swaps | Plan adherence with substitutions |
| Messages, voice notes | Inbox |
| Photos | Progress photo compare, check-in review |
| Privacy choices | Consent records that gate AI, sync and recording features |

---

## 6. How our client app compares today

Our client app lives under `/app` (home, `today`, `nutrition`, `messages`, `forms/[id]`, `documents`, `privacy`) with onboarding and invites.

| Area | LaunchSite | Ours |
| --- | --- | --- |
| Shell | Sidebar groups (desktop), bottom tabs (mobile), bell, help, guides, dark mode | Header + footer, PWA install hint and service worker. No grouped nav, bell or guides. |
| Home | Greeting, Next up, tools, configurable tiles, weight trend | Basic client home. |
| Check-in | 3 steps, sliders, symptoms, photos, trends, history, edit | A check-in form on Today; imported history exists in the database. |
| Daily log | Configurable fields, streak, history | None as a page. |
| Plans hub | 5 sections, assigned vs added, PDF, grocery list, swaps | Today has workouts (set rows) and a tick list (habits, supplements); Nutrition page with plan and log. |
| Workout logging | Per-set, options, compare, guided, custom workout, history | Set rows on Today. |
| Food diary | Full diary, search/barcode/photo, recipes, water, dashboard | Nutrition log form. |
| To-do | Built from plan, points, own to-dos | Tick list on Today (partial). |
| Messages | Rich text, attachments, voice, reactions, search | Basic chat. |
| Calendar, goals, photos compare, challenges, community, library tools | Yes | Documents only. |
| Settings, units | Full | Partial. |
| Privacy | Per-purpose permissions + requests | Consent form and data export: **already a good base**. |

---

## 7. Where to do better (or differently)

- **No medication or injection dosing tools.** Peptide and testosterone dosing calculators are prescription territory. Our library tools stay in wellness (breathing, timers, macro estimates, fasting window, education).
- **Age gate that matches reality.** LaunchSite's consent requires 18+. Our app has `birth_date`: under-18 clients need a guardian-consent path or are not enrolled, and leaderboards, AI and marketing are off for them. (This is the same issue as Tobias's import.)
- **Photos are sensitive.** Strip location metadata before upload, keep them in a private bucket with short-lived links, and let the client delete any photo.
- **Accessible inputs.** Sliders need keyboard control and spoken values; chip groups need proper checkbox semantics; 44px touch targets.
- **Offline-tolerant.** Check-ins, logs and workout sets should survive a dropped connection (local draft + retry), since clients log at the gym.
- **Edit window.** Let clients edit a check-in until the coach reviews it; afterwards, edits create a visible "changed after review" note.
