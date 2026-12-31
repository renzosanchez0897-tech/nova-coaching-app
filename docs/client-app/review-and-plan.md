# Client app script: review, gaps and build order

Source: `client-app-script.md` in this folder. It is an unchanged copy of the upload in Downloads; the original upload was not edited.
Reviewed 2026-12-10 against the live code on branch `meal-plan-builder`.

## 1. Where the app stands, section by section

| Script section | What exists today | Gap |
|---|---|---|
| 1 Design system | A dark teal "NOVA" theme for coach and client, set globally in `globals.css` | The new light/red look, a Light/System/Dark toggle, and the serif greeting font. **Phase 1** |
| 2 App shell | A sidebar plus a bottom bar (Today, Check-in, Daily habits, Messages, More) | Top bar (☰, team name, bell, theme), a floating 5-tab bar and the Menu sheet. **Phase 1** |
| 3 Home | The Today page: greeting, diet card, steps, workout log, cardio and check-in | The new Home: Next Up, Your Week rings, Steps strip, Today list, Progress, Your stats and the disclaimer. **Phase 1** |
| 4 Plans tab | Separate Workouts and Diet plan pages | A Plans hub: Right Now card, All your plans list and the PDF export. Phase 2 |
| 5 Training | Workouts page with set logging; Today shows the day's workout | Day chips, a full-screen logger, a rest timer, a minimized pill, option sheets and a finish summary. Phase 2 |
| 6 Meal plans | Diet page with meal ticks and macro rings | Food-level ticks, the food detail sheet, a Daily Total card, hydration droplets and the grocery list. Phase 3 |
| 7 Meal Logger | **Turned off on purpose earlier**: `/app/food` redirects to the diet plan ("the coach's diet plan is the one place food is shown") | The whole food diary sub-app. **The user needs to decide whether it comes back.** |
| 8 Check-In | Weekly check-in (fixed form or the coach's form) and Daily habits | The 3-step wizard, sliders, photo tiles and the Previous list with Reviewed badges. Phase 4 |
| 9 To-Do | Nothing | To-Do tab, points and the +10 animation. Phase 1 has a read-only list; ticking in place is Phase 3 |
| 10 Messages / bell | 1:1 thread, notifications page, popup for coach messages | Attachments, voice notes, read receipts, typing indicator, a bell panel and push. Phase 5 |
| 11 Menu sheet | Sidebar groups | Accordion sheet. **Phase 1**, with links only to pages that exist |
| 12 Secondary screens | Progress (photos), Labs, Settings, Privacy | Supplements, Habits, Coach instructions, Health Integrations, Challenges, League, Goals, Resources tools, Calendar and Agreements. Phase 6 |
| 13 Data model | Separate tables: `meal_completions`, `set_logs`, `daily_logs`, `check_ins`, form submissions, `supplement_logs`, `habit_logs` | See review point R2 |
| 14 Coach controls | Check-in day plus every 1 to 4 weeks | Select days, "none", Check-Ins Start, reminder time, to-do count, widgets, trackers and add-ons. Needs a migration |
| 15 Fixes | See below | |

## 2. Review: problems in the script and how I'll handle them

- **R1. Branding can't be read by clients.**
  - `account_settings.app_name` exists, but only coaches can read it, and there is no logo or colour column.
  - Phase 1 uses the script's default red (`#B3121B`) and the coach account's name.
  - Real branding needs a migration: `logo_path` and `primary_color` columns, plus a `my_branding()` function clients can call. That goes to hosted only with your approval.
- **R2. "One Completion record for every tick" would mean moving data that already works.**
  - Meal ticks, set logs, daily logs, check-ins, supplements and habits each have their own table with row rules and tests.
  - Plan: keep those tables and build the to-do list by reading all of them (`lib/client-home.ts` does this for Phase 1).
  - Only food-level ticks, personal to-dos and points need new tables. Fix 4 (ticks not flowing between screens) is met because every screen reads the same rows.
- **R3. Weight units (fix 7).**
  - `daily_logs.weight_kg` is already stored in kg.
  - Weekly check-ins store the unit they were saved in, and the progress reader guesses lb/kg from the question label. That guess is a likely cause of "66.9 lb".
  - Home reads kg and converts once, using the client's unit.
  - The new `20261212100000_default_weight_unit_lb.sql` (another session's, not mine) changes the default unit, not storage, so it doesn't conflict.
- **R4. The food diary was switched off before (section 7).** Section 7 brings it back. That contradicts the earlier decision, so it waits for your yes.
- **R5. Apple Health can't be read by a web app.**
  - HealthKit is native-only. Section 12.4 and the "Connect" steps button need the native app that is planned for later.
  - Until then, the Steps card keeps manual entry.
- **R6. Push notifications need the Web Push keys (U7)**, which were deferred on 2026-11-17. The bell panel works without them; push waits.
- **R7. Coach check-in forms vs. the fixed 3-step wizard.**
  - Coaches can already assign their own check-in form.
  - Plan: the wizard becomes the default check-in, and an assigned coach form still replaces it, as today.
- **R8. Barcode scanning.** The browser's own barcode reader is missing on iPhone Safari, so it needs a free library (ZXing) and Open Food Facts. Both are free and fit the free-only rule.
- **R9. Pages the script leaves out.**
  - Labs, Privacy and Notifications aren't in the script's menu. They stay, under Account and the bell.
  - The old Today page stays reachable from the menu ("Today's log") until its workout and cardio parts move to Plans and To-Do in Phase 2.
- **R10. Medical disclaimer.** No coach disclaimer text is stored yet. Home shows the existing line, "Educational wellness tool, not medical advice."

## 3. Build order

1. **Phase 1:** design system, app shell, Menu sheet, Home, and a read-only To-Do list. No database change. ← *built now*
2. **Phase 2:** Plans hub, training plan page and the full-screen workout logger with rest timer and minimize.
3. **Phase 3:** To-Do with ticks, food-level ticks, food detail sheet, Daily Total, hydration and the grocery list. Needs a migration (food ticks, personal to-dos, points, water).
4. **Phase 4:** Check-In wizard, Previous check-ins, and the Daily Log trackers chosen by the coach. Needs a migration (cadence options, trackers).
5. **Phase 5:** Messages attachments, voice, read receipts and the bell panel. Push waits for the U7 keys.
6. **Phase 6:** secondary screens, branding (R1), coach controls (section 14) and the League.
7. **Meal Logger:** only if you say yes (R4).

## 4. Fixes from section 15

| Fix | Where | Phase |
|---|---|---|
| 1 Guided button overflow | workout card | 2 |
| 2 Floating pill over the title | workout logger | 2 |
| 3 Duplicate diary meals | meal logger | Meal Logger |
| 4 Ticks don't flow | shared reads (R2) | 1 (reads), 3 (food ticks) |
| 5 Daily Total eaten bar | meal plan | 3 |
| 6 Empty sets can be ticked | workout logger | 2 |
| 7 Weight conversion | Home reads kg (R3); check-in reader | 1 (Home), 4 (check-in) |
| 8 Grocery days stepper | grocery list | 3 |
