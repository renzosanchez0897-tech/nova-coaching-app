# Build Script: Interactive Client App

Paste this whole file into your AI coding tool, or hand it to your developer. It describes the client-facing app (what clients see on their phone or in a browser): the design system, every screen, the interactions, the data model and the coach settings that control it.

> **Left out on purpose (do not build):**
> - **Food swap**, everywhere: the client "Swap Food" sheet, swap suggestions with match %, barcode-to-swap, swap filters, and the coach's "Meal Swapper" add-on. Tapping a food in a meal plan opens a read-only food detail sheet instead (section 6.3).
> - **AI features:** meal photo logging, Client AI / personal AI / daily brief, AI-written progress recaps and AI phase suggestions.
> - **Recipes:** the recipe tabs, "New recipe" and the recipe library in the food logger.
>
> These match the exclusions in the meal plan builder script. Exercise swap in the workout logger is **kept**. It swaps exercises, not food.

---

## 0. Instructions for the builder

You are building or updating the **client app** of my coaching platform. It is mobile-first, built for a 390 × 844 screen, and must also work as a responsive web app and an installable PWA.

- Use the app's existing stack, auth and API conventions.
- Every screen reads the coach's assignments: plans, check-in cadence, trackers and widgets.
- Every client action (ticks, logs, check-ins, messages) writes back so the coach sees it.
- **Ticks and logs must feel instant.** Use optimistic updates with background sync, and roll back with a toast if the save fails.
- Build sections 1–12 in order. Section 13 has the data model, section 14 the coach controls, section 15 fixes to make while building, and section 16 the acceptance checklist.

---

## 1. Design system

### Brand

- **The coach's team branding drives the app:** logo, team name and primary colour. The default primary is a deep red (`#B3121B`).
- **Hero headers:** a full-bleed primary-colour block with rounded bottom corners (24 px) and a faint diagonal texture. It holds:
  - An eyebrow line: a thin dash plus UPPERCASE letter-spaced text, e.g. `— MEAL PLAN · FROM YOUR COACH`
  - A large bold white title
  - A white subtitle at 80% opacity
- **Page background:** warm light grey (`#F2EFEF`).
- **Cards:** off-white (`#F7F5F5`), 1 px border (`#E6E1E1`), 16–20 px radius, no heavy shadows.

### Type

- Sans-serif UI font.
- The Home greeting uses a **serif display font**, with the client's name in *serif italic*: "Good afternoon, *Henrique*".
- **Section labels:** 11 px UPPERCASE, letter-spacing 0.12em, in the primary colour, e.g. `NEXT UP`, `YOUR WEEK`, `TODAY`.

### Colours with meaning

- **Done / success:** green `#2E7D4F`. Used for ticked circles and the "Reviewed" badge.
- **Calories:** green kcal number in macro tiles.
- **Macros** (use consistently everywhere): Protein green, Carbs blue, Fat amber.
- **Coach-assigned chips:** light primary tint with a primary-colour label, e.g. the amount chip `100 g`, the `Due` badge, `+10`.

### Components

- **Pill buttons:**
  - Primary: filled gradient with white text
  - Secondary: outline
  - Ghost: grey fill
- **Ring gauges:** circular progress with the value in the centre and a label under it.
- **Bottom sheets:** for every secondary action. They have a grab handle, a title, a `×` close button, slide up with a 250 ms ease-out, close on drag-down or backdrop tap, and trap focus.
- **Check circles:** an empty ring becomes a filled green circle with a white check. On tick: scale 0.9 → 1.1 → 1, a light haptic on mobile, and the item text gets a strikethrough plus 50% opacity.
- **Partial state** on a parent check (e.g. a meal with some foods eaten): a primary-colour circle with a minus sign.
- **Empty states:** a centred icon in a tinted circle, a bold title and one helper line (e.g. "No goals set yet").
- **Loading:** skeleton blocks shaped like the final cards. No spinners on full screens.

### Theme

- The header icon cycles **Light → System → Dark** and the choice is saved per user.
- Dark mode uses a near-black background, dark grey cards and the same primary colour.

### Motion and feel

- Page transitions slide horizontally. Tab switches cross-fade.
- Pull-to-refresh on list screens.
- Numbers count up when they change (rings and totals).
- Respect `prefers-reduced-motion`.

### Disclaimer

The bottom of Home carries a tinted warning card: **"Not medical advice."** followed by the coach's disclaimer text and a "Full medical disclaimer" link.

---

## 2. App shell

### Top bar

On every main tab, over the hero:

- **Left:** `☰` opens the Menu sheet (section 11)
- **Centre:** team logo and team name
- **Right:**
  - `🔔` notification bell with an unread badge (section 10)
  - Theme toggle (☀ / ◐ / ☾)

### Bottom tab bar

- A floating rounded bar with 5 tabs: **Home, Plans, Check-In, To-Do, Messages**.
- **Active tab:** a filled circle behind the icon, with the icon and label in the primary colour.
- **Badges:**
  - To-Do shows the count of open to-dos (the coach can hide this number)
  - Messages shows unread messages

### Navigation

- Sub-pages show a `‹ Back` link or a round back button in the hero.
- **Full-screen flows hide the tab bar.** These are the workout logger and the food logger, which has its own tab bar.

---

## 3. Home

Top to bottom:

### 1. Hero

- Date eyebrow: `— THURSDAY, DECEMBER 10`
- Greeting by time of day: "Good morning / afternoon / evening, *{First name}*" (serif)
- Subline: "A few small actions today keep your momentum going."
- **Right side:** a round avatar with initials or a photo, plus a small camera badge. Tapping it changes the profile photo.

### 2. NEXT UP card (overlaps the hero)

- **Row 1:** list icon, then **"{n} to-dos left today"**, then a round primary arrow button that opens the To-Do tab.
- **Row 2:** calendar icon, then **"{Cadence} Check-In due {weekday}"** (e.g. "Bi-Weekly Check-In due Wednesday"), then a chevron that opens Check-In.
- Show only rows that apply. When everything is done: "You're all set for today ✓".

### 3. YOUR WEEK card: 3 ring gauges

- **Consistency %:** share of this week's to-dos completed so far
- **Tasks Left:** open to-dos today
- **Next Check-In:** the date (e.g. "Dec 16"). The ring fills as the date gets closer.

### 4. Steps card

- Before a connection: "Steps · See your steps here every day" plus a `Connect ›` button that opens Health Integrations.
- Underneath: a 7-day dot strip with weekday initials, with today ringed in the primary colour. Once connected, each dot fills by that day's steps against the target, and the card shows today's count.

### 5. TODAY list (a card of rows)

Each row has a coloured icon tile, a title, a subtitle and a chevron:

- **{Cadence} Check-In:** "Two minutes, due this cycle · {weekday}s", plus a `Due` badge when due
- **Plans:** "Your assigned plans"
- **Daily Log:** "Log today's metrics"
- **Resources:** "Calendar, library, tools"
- **Meal Logger:** "Meals, macros and water"

### 6. Progress

- **Weight card** (full width): `WEIGHT` label, a big number with the unit, "Latest weight".
- **Two half cards:**
  - **Last Check-In:** "{n} days ago", the date, and a M–S weekday dot row with the check-in day ringed.
  - **Streak:** "{n} weeks", "In a row, with a check-in", and a 4-bar rising mini chart that fills as the streak grows.

### 7. Your stats ("Set by your coach")

A 2×2 grid of **4 coach-chosen widgets** (section 14). Each widget has a label, an icon tile at the top right, a big value and a sub line. Defaults:

- **Weight:** latest weight and date
- **Last check-in:** as above
- **Change:** weight change since the first check-in, with a trend arrow. Until there are two check-ins, show "-" and "After your second check-in".
- **Check-ins:** "{n} this month", "{n} more due {weekday}", and segmented bars for the month's due check-ins

### 8. Disclaimer card

See section 1.

---

## 4. Plans tab

### "My Plans" hero

- Title "My Plans", subtitle "{n} plans from your coach"
- A round **download** button that exports all plans as a PDF

### RIGHT NOW card

- **Active training plan:** an icon tile, the plan name and "{n} workouts".
  - Primary button **`Start a workout ▶`**.
  - While a workout is running: a green pill `● 1 workout in progress` and the button becomes **`Resume your workout ▶`**.
- **Active meal plan row:** the name, "{kcal} kcal a day", the chip `✓ Selected in meal logger` and a chevron.

### All your plans

A list card of rows, each with an icon, a name, a sub line, a count on the right and a chevron:

- **Training:** "1 plan · 1 in progress"
- **Meal plans:** "2 plans · {active plan} in use"
- **Supplements:** "1 stack · 4 items"
- **Habits:** "Nothing assigned yet"
- **Coach instructions:** "Nothing written yet"

---

## 5. Training

### 5.1 Training plan page

- **Hero:**
  - Back button and download button
  - Eyebrow `TRAINING PLAN · FROM YOUR COACH`, the plan name, "{n} workouts · updated {date}"
  - A **horizontally scrollable day chip row**: `1 Pull`, `2 Push`, `3 bjj`… The selected chip is white with the label in the primary colour.
- **Program notes:** a collapsible card with the coach's rich text.
- **Workout card** for the selected day:
  - The date in primary caps (e.g. `OCT 8`) and a status dot on the right: `Not started` / `In progress` / `Done`
  - The workout name and "{n} exercises"
  - Exercise rows: a thumbnail (an image, or a dumbbell icon tile as fallback), the name, and "{sets} sets · {reps} reps"
  - **Footer buttons:** **`Start {Day} ▶`** (primary, full width) and **`Guided`** (outline). Both must fit inside the card (see the fix in section 15).

### 5.2 Workout logger (full screen, no tab bar)

**Hero**

- `×` (leave), `⋯` (workout options)
- Eyebrow `THU, DEC 10 · PULL`, title "Log workout"
- An **elapsed timer** (`⏱ 0:02`) with a pause button, and "{done} of {total} sets"
- A thin progress bar under it

**Exercise cards**

- Thumbnail, name, `⋯` (exercise options) and a collapse chevron
- Sub line: "{sets} sets · {reps} · ⏱ {rest} rest" (the rest value in the primary colour)
- **Set rows:** the set number, a **Reps** box, a **Weight · {unit}** box and a square ✓ button
  - Prefill the boxes with the target reps and last session's weight, shown as grey placeholders
  - Ticking a set turns the row primary-tinted, fills the ✓ button and **starts the rest timer**
- **Card footer:** `+ Add set` (dashed), `Notes`, `Video` (attach a form video)

**Rest timer bar**

- Docked above the footer, in the primary colour
- Shows `REST`, a mute bell, the countdown (`1:29`), and buttons for pause, `+15s` and `Skip`
- At 0: a soft sound and vibration (unless muted), then the bar slides away

**Footer:** `✓ All changes saved on device` (autosaves locally and works offline), plus the primary button **`✓ Log workout`**.

**Exercise options sheet** (eyebrow `EXERCISE OPTIONS`, exercise name):

- Add set
- Swap exercise › (pick an alternative from the coach's exercise library)
- Attach form video ›
- Different machine (no PR): this session doesn't count toward personal records
- Skip exercise

**Workout options sheet** (eyebrow `WORKOUT OPTIONS`, workout name and plan):

- Edit assigned workout ›
- Session notes & videos ›
- Minimize workout
- Pause and leave
- Discard workout

**Leave sheet** (opens from `×`): "Leave this workout?" plus "{done} of {total} sets logged · {time}"

- **Minimize workout:** "Keeps the clock running. It floats over the app and stays on your lock screen."
- **Pause and leave:** "Keeps your sets. The clock stops until you come back."
- **Discard workout** (red): "Deletes this session's sets and notes." Ask for confirmation first.
- `Keep logging` (grey button)

**Minimized state**

- A **floating draggable pill** shows across the app: `⠿ REST 0:40 ⏸ ×`, or the elapsed time when no rest is running. Tapping it reopens the logger.
- It must snap away from headers and titles (see the fix in section 15).

**Finishing**

- On `Log workout`, show a summary sheet: duration, sets, total volume and any new PRs (with a small confetti burst).
- Then mark the To-Do training item done and award points (section 9.4).

---

## 6. Nutrition (meal plans)

### 6.1 Meal plan hub

- **Hero:** back button, download button, a fork-and-knife icon tile, "Meal plan", "{n} plans from your coach".
- **Plan cards:** an icon, the name, "{meals} meals · {kcal} kcal", a chevron, and a `✓ Selected in meal logger` chip on the active one.
- **Two tiles:**
  - **Grocery list** (cart icon): "Built from your plans"
  - **Log a meal** (pencil icon): "Off-plan or extra"
- **Hydration card:**
  - `HYDRATION ›` and a pill on the right: "{drunk} / {goal} L drunk"
  - **8 droplets.** Each holds goal ÷ 8 (e.g. 0.31 L of 2.5 L).
  - Tapping droplet *n* fills droplets 1…n with a blue water-fill animation and shows a small bubble under it with the running total ("0.63 L").
  - Tapping the last filled droplet again un-fills it.
  - Helper text: "Tap a droplet to log {0.31} L."
- **Attribution** (when using Open Food Facts data): "Includes food data from Open Food Facts, available under the Open Database License (ODbL)." with both links.

### 6.2 Meal plan detail

**Hero**

- Back button, and a pill `🛒 Grocery list` on the right
- Eyebrow `MEAL PLAN · FROM YOUR COACH`, the plan title, "{n} meals · updated {date}"
- Macro pills: `1,682 kcal`, `123 g protein`, `213 g carbs`, `31 g fat`

**Meal cards** (one per meal)

- **Header:** an icon tile, the meal name (and the time if the coach set one), and a **meal check circle** on the right.
  - Ticking it ticks every food in the meal.
  - With some foods ticked it shows the partial state, and the sub line reads "**{x} of {y} eaten**" in the primary colour.
- **`MEAL INSTRUCTIONS`** (collapsible, only when the coach wrote notes), e.g. "Lean protein source: chicken breast, tilapia, lean turkey, shrimp."
- **Food rows:**
  - A check circle, a photo or illustration, an **amount chip** (`100 g`, `2 large`, `1 serving`), the food name and a chevron
  - Ticking the circle marks the food eaten (green check, strikethrough)
  - Tapping the row opens the **food detail sheet** (6.3). There is **no swap**.
- **Macro tiles** under the foods: `CALORIES` (green number), `PROTEIN`, `CARBS`, `FATS`.
  - A second row (`FIBER`, `POTASSIUM`, `SODIUM`) shows only when every food in the meal has that data.

**Daily Total card**

- A primary-colour header showing "Daily Total **{kcal} kcal**" and Protein / Carbs / Fats grams.
- **Eaten progress bar:** "{eaten} of {total} kcal eaten". It fills as foods are ticked (see section 15).
- **`MACRO SPLIT · BY CALORIES`:** a 3-colour stacked bar plus a legend (`123g Protein · 30%`, `213g Carbs · 52%`, `31g Fats · 17%`).
- Note: "Percentages compare this day to a general daily reference (fiber 28 g, sodium 2,300 mg, potassium 4,700 mg). Your coach's targets may differ."

**Sticky bottom button:** **`Log a meal ✎`**

### 6.3 Food detail sheet (read-only, replaces swap)

- The food photo and name
- The amount and unit the coach assigned
- Tiles for kcal, protein, carbs and fat, then fiber, sodium and potassium if known
- The coach's note for this food, if any
- Button **`✓ Mark as eaten`** (or "Eaten ✓ · Undo")

### 6.4 Grocery list

**Hero**

- Back button, and a download/share button that exports a PDF or a plain-text list
- Eyebrow `BUILT FROM YOUR PLANS`, title "Grocery list", "{n} items · {m} in the cart"
- A progress bar showing the cart fill

**Days stepper:** "Shopping for [ − 7 days + ]". It multiplies all amounts. This replaces the old warning text (see section 15).

**Category cards**, each with an icon, a name and "{checked} of {n}":

- Meat & Seafood
- Dairy & Eggs
- Bakery & Grains
- Produce
- Pantry
- Other

Rows show a check circle, the item name and the total amount on the right. Ticked items move to the bottom of their group.

Amounts are summed across every day of the assigned meal plans, then multiplied by the stepper.

---

## 7. Meal Logger (food diary)

A sub-app with its **own bottom bar**: `Home` (back to the main app), `Diary`, a raised round **`+`** button, `Foods`, `Dashboard`.

### 7.1 Diary

**Hero**

- `☰` menu, plus `📅` (date picker), `👤` (profile) and `⋯` on the right
- Eyebrow `FOOD DIARY · TODAY`
- A **week strip**: MON 7 … SUN 13. The selected day is a white rounded pill with a dot under it. Swipe to change week.
- **Remaining ring** (large): "{n} remaining"
- Next to the ring: Goal {kcal}, Food − {kcal}
- A **plan selector pill** ("{active plan} ▾") that switches the targets

**Macro card**

- Protein / Carbs / Fat bars showing "{eaten} / {target} g"
- `Micronutrients ›` link: a sheet of logged micronutrients against the coach's targets

**Segmented control:** `Macros only` | `Food plan`

- **Macros only:** free logging against the macro targets.
- **Food plan:** shows the active meal plan's meals with tick-to-log.

**Meal sections**

- One card per meal: the name, "{kcal} kcal", a round `+` and `⋯` (copy meal, clear meal, rename, move).
- **Use the meal names from the active plan.** Show the default Breakfast/Lunch/Dinner/Snacks only when no plan is active (see section 15).
- Logged foods list under each meal. Swipe left to delete, tap to edit the amount.

**Other rows**

- `+ Add a meal` (dashed)
- **Water row:** a drop icon, "Water · {n} of 8 glasses · {drunk} / {goal} L", round `−` and `+` buttons, and 8 segment bars. This shares its data with the Hydration card in section 6.1.

**Sticky compact header** (appears on scroll): `‹ Today ›`, "{n} kcal left" and mini P/C/F bars.

### 7.2 "Add to" sheet (opens from the `+` button)

- Title "Add to", sub "Today"
- **Meal chips** to choose the target meal. The default is picked by time of day.
- **2-column tile grid:**
  - **Search foods**
  - **Scan barcode**
  - **Quick add**
  - **Recent**
  - **My foods**
  - **Copy a meal** (from another day)
- **Water row:** "0 / 2.5 L today" plus a `+ 0.31 L` pill

### 7.3 Search and add

- **Header:**
  - Back button, and a title switcher **"Add to {Meal} ▾"** with "Today" under it
  - Calendar button on the right
- **Search field:** "Search foods, brands…", with a barcode button inside it
- **Tabs:** `All foods` | `Recent` | `My foods`
- **`+ Quick add`** pill
- **"Browse foods"** with a `Filter` button. Filters: category, "Coach's foods" / "Branded" / "All foods", high protein, low carb.
- **Food rows:**
  - Thumbnail, name, "{serving}, P {p}, C {c}, F {f}"
  - Bold kcal on the right
  - A round `+` that adds the default serving to the basket, with a bounce animation
  - A `☆` that toggles favourite
- **Basket bar** (sticky at the bottom): "{Meal} · {n} items · {kcal} kcal" and **`Log ›`**, which is disabled when the basket is empty.

### 7.4 Food sheet (tap a row)

- The name and a `☆` favourite toggle
- **Amount** input and **Serving** select (g, ml, oz, the food's own units)
- Live tiles: kcal, protein, carbs, fat
- **`✓ Add to {Meal}`** (primary) and "Choose another food" (link)

### 7.5 Quick add sheet

- Text: "Quick add · Enter what one serving holds."
- **Food name** (placeholder "e.g. Homemade smoothie")
- **Serving size:** amount and unit
- **Cal, Protein, Carbs, Fat** inputs
- **`+ Add food`**, which is disabled until a name and calories are entered

### 7.6 Foods tab

- Hero: eyebrow `YOUR FOODS`, title "Foods", a search field, and a `+` button on the right
- Tabs: `Favorites {n}` | `My foods {n}`
- Hint: "Star foods and meals to find them here."
- **CREATE** card with pills: `New food`, `New meal` (save a group of foods to reuse)

### 7.7 Dashboard tab

- Hero: eyebrow `NUTRITION`, title "Dashboard", "Your week at a glance", toggle `7 days` | `30 days`
- **Today card:** a kcal ring ("{eaten} of {goal} kcal") and a legend for Protein / Carbs / Fat with grams and % of target
- **History:**
  - Daily kcal bars with a target line
  - Average macros
  - Days on target
  - Logging streak
- Empty state: "Your first logged meal starts your history here."

---

## 8. Check-In tab

### Layout

- `‹ Back`, title "Check-Ins", subtitle from the cadence (e.g. "Bi-weekly report for your coach")
- Segmented control: `Check-In` | `Daily Log`

### 8.1 Check-In

**Streak card:** a flame icon, `CHECK-IN STREAK`, "{n} Weeks".

**"This Week's Check-In"** is a **3-step wizard**, with a 3-segment progress bar and "STEP {n} OF 3" in primary caps.

**Step 1: Your week**

- Date (date picker, default today)
- **Weight ({unit})**, with the last value as a placeholder
- **Sliders, 1–10** (each shows "{v}/10", default 5):
  - Energy Level
  - Sleep Quality
  - Stress Level
  - Digestion Quality
  - Training Recovery
- **Sleep Hours** slider (0–12 h, step 0.5, shows "7h")
- **Symptom Checklist** (multi-select sheet; default "None this week")
- **Workout Completed** (select from the assigned workouts, or "No workout, rest day")
- **Meal Plan Followed** (select: fully / mostly / partly / not following a plan)
- `Continue →`

**Step 2: Body**

- **Progress photos (optional):** a 2×2 grid of dashed tiles (Front, Side, Back, Misc). Tapping a tile opens the camera or library; after upload the tile shows a thumbnail with a × button.
- **Body measurements (optional),** collapsible: Waist, Hips, Chest, Arms and Legs, in the client's units
- `Back` | `Continue →`

**Step 3: Notes**

- A textarea for the coach
- `Back` | **`Save Check-In`**

**Behaviour**

- Save a draft locally between steps.
- On save: a success sheet, the streak updates, the To-Do item is ticked and points are added.

**PREVIOUS CHECK-INS:** an accordion list.

- Each item shows the date, "Energy {x}/10 · Sleep {h}h · Stress {x}/10 · {weight}", a green `Reviewed` badge once the coach has reviewed it, and a chevron.
- Expanded: the full answers and photos, plus `✎ Edit check-in`.

### 8.2 Daily Log

Only the trackers the coach turned on are shown (section 14).

- **Date** (picker)
- **BIOMETRICS:** Weight ({unit})
- **WELLBEING:** Sleep (hrs), HRV (ms), Energy (- / 10 slider), Mood (- / 10 slider)
- **TRAINING & NUTRITION:**
  - Workout Completed (select)
  - Meal Plan Followed (select)
  - **MEALS TODAY:** "Saves as you tick", "{x} of {n} eaten", and tick rows showing each meal name and its foods
  - **Supplements:** "{x} of {n} doses taken · {next time} is next" with a chevron to the Supplements page
- **Notes**
- **`Save Entry`**
- **RECENT HISTORY:** the last 7 entries. Empty state: "No entries yet · Log your first daily entry above and it will show here."

**Ticks are one source of truth.** Ticking a meal here, in the meal plan, in the diary or in To-Do is the same record (section 13).

---

## 9. To-Do tab

### Hero

- Eyebrow `TODAY · THURSDAY, DEC 10`, title "Daily To-Do"
- Sub: "{done} of {total} done · built from your plan"
- Small line: "**+10 pts each → Performance League**"
- Round `+` button on the right (adds a personal to-do)
- **Scrollable day strip** (FRI 4 … THU 10) with a calendar button. Past days are read-only unless the coach allows back-filling.

### 9.1 Nutrition card

- A header with an icon, "Nutrition" and "{x} of {n}"
- **Plan chips** to switch between the client's meal plans (e.g. OFF days / Training days)
- **4 small rings:** Cals ({eaten}/{target}), Protein (g), Carbs (g), Fat (g)
- **Meal rows:**
  - A check circle, the meal name, "{kcal} kcal · {p}p · {c}c · {f}f · {n} foods", an expand chevron that shows the foods, and a `+10` badge
  - Ticking a meal fills the rings, plays a "+10" fly-up animation toward the header, and updates the count

### 9.2 Training card

- **"Choose a day to log" ▾** opens the plan's days. Picking one starts the logger.
- Row: "Train on your own · Pick which day of this workout to log above."

### 9.3 CHECK-INS & HABITS

- **Check-in card**, "{x} of {n}":
  - "Complete your bi-weekly check-in ›" (only in a due week)
  - "Complete today's daily log ›"
- Assigned habits appear here as tick rows.

### 9.4 SUPPLEMENTS ("{x} of {n} doses")

- **Time-group cards** (Breakfast, Lunch, Pre-workout, Bedtime, Anytime):
  - A clock icon, the name, a `NOW` badge on the current window, and "{n} to take now"
  - A `Mark all` pill and a collapse chevron
- The current group gets a primary-colour border and is expanded by default.
- Item rows: a check, the name, and the dose ("5000iu & 100mcg").
- Footnote: "Times follow your coach's schedule. Ticking a dose here also ticks it on your Supplements screen."

### 9.5 Your to-dos

- An input "Add a personal to-do for today…" and an `Add` button
- Personal items can be ticked, edited and swiped to delete
- Empty state: "Nothing yet. Add your own reminders for today."

### Points and badge

- Each completed coach-assigned item awards **+10 points**.
- The tab badge shows the open count unless the coach hides it.

---

## 10. Messages and notifications

### 10.1 Messages (1:1 with the coach)

**Hero:** the coach's avatar, name, "Your coach", and a search button for searching the thread.

**Thread**

- Bubbles: client on the right in the primary colour, coach on the left in grey
- Timestamps grouped by day
- Read receipts and a typing indicator
- Long-press a bubble to copy, reply or react
- Empty state: "No messages yet. Say hello to your coach."

**Composer**

- `+` opens an **Add attachment** sheet with:
  - **Photos:** "Choose from your library or take a photo"
  - **Video:** "Record or choose a clip, up to 5 minutes"
  - **Files:** "PDF, Word, Excel, PowerPoint, CSV, or text"
  - Cancel
- A text field: "Send a message to your coach…"
- A **mic button**: hold to record a voice message, slide to cancel, with a waveform preview. Hide it if the coach turned voice messages off.
- When text is entered, the mic becomes a send button.

### 10.2 Notifications (bell)

- A dropdown panel under the top bar:
  - A primary header: "Notifications", "{n} new", and a `Clear all` pill
  - Groups: TODAY / EARLIER
- **Items:** an icon tile, a bold title, a body, a time ago ("18m ago") and a `×` to dismiss. Tapping an item opens the related screen.
- **Types:**
  - Phase change ("You've advanced to Fat Loss")
  - New or updated plan
  - Check-in reviewed
  - New message
  - Goal achieved
  - Challenge invite
  - Reminder
- **Push notifications** (PWA / native):
  - The daily log reminder at the coach-set time, in the client's local time
  - Check-in due
  - New message

---

## 11. Menu sheet (☰)

An accordion bottom sheet titled `MENU`. Only one group is open at a time.

- **Resources:**
  - Calendar
  - Library
  - Meal Logger
- **Progress:**
  - Health Integrations
  - Progress Photos
  - Challenges
  - Performance League
  - Goals
- **Account:**
  - Settings
  - Agreements
  - Help & Support
- **Sign out** (muted red, at the bottom)

---

## 12. Secondary screens

### 12.1 Supplements

- **Stack list:** cards with an icon, the stack name, "{n} items · {timing}" and chips for the items.
- **Stack detail:**
  - Hero: eyebrow `SUPPLEMENT STACK · FROM YOUR COACH`, the name, "{n} items", a timing chip (`⏱ Breakfast`)
  - `INSTRUCTIONS` (collapsible)
  - Primary button **`✓ Mark Today's Stack`**
  - Filter pills: `All Times ▾`, `All Types ▾`
  - A date selector (`📅 Thursday, December 10 ▾`)
  - Toggle `By time` | `By supplement`
  - Time groups with tick rows. "Anytime" items show "No fixed schedule. Take as needed."
  - Category sections (e.g. vitamins, minerals, medications)
  - NOTES
- Ticks sync with To-Do and the Daily Log.

### 12.2 Habits

- Assigned habits with their frequency (daily, or chosen weekdays) and a tick per day
- A 7-day dot streak for each habit
- Empty state: "Nothing assigned yet."

### 12.3 Coach instructions

- The coach's rich text: headings, lists, links, and **collapsible sections** that the client taps to expand
- Empty state: "Nothing written yet."

### 12.4 Health Integrations

- Hero: eyebrow `HEALTH INTEGRATIONS`, title "Your health, in context", subtitle "A clear view of the wellness signals you choose to share."
- **Apple Watch workouts** card: "Connect Apple Health and view your sessions ›"
- **CONNECTION AND PRIVACY:**
  - **Read-only Apple Health source:** steps, sleep duration, resting heart rate, HRV, weight, body fat, nutrition and blood glucose. Two-way sync applies to weight only.
  - **You stay in control:** metrics refresh when the page opens or on `Sync`. Daily totals are saved so the coach can see trends.
  - A note that a missing metric can mean no data or a declined permission, with a link to change access in Apple Health, and a link to the Health Data Privacy Policy.
- **YOUR DEVICES:** "{n} live", then rows for Oura, Whoop, Ultrahuman and Wahoo. Each shows "Not available yet · Locked" until supported.
- Connecting steps fills the Home Steps card.

### 12.5 Progress Photos

- A timeline grid grouped by check-in date
- A **compare** mode: pick two dates and view them side by side or with a slider overlay (Front / Side / Back)

### 12.6 Challenges

- Hero: eyebrow `CHALLENGES`, title "Join, check in, build your streak"
- **Challenge cards:**
  - Title, dates, participant avatars and a progress bar
  - `Join` button
  - A daily check-in button once joined
- Empty state: a trophy icon, "No active challenges · Your coach will add challenges here when they are ready."

### 12.7 Performance League

- Title "Performance League", "Points from check-ins, weekly streaks, and system grades"
- **"Appear on leaderboard"** toggle: "Turn off to hide the League and remove yourself from client-facing rankings."
- **YOUR STANDING:**
  - "{points} points · {tier}" and a round rank badge (e.g. 28)
  - A progress bar and "{n} points to next tier"
- **LEADERBOARD:** rank (in the primary colour), name, "{tier} · {n} wk streak · {n} check-ins" and points on the right. Highlight the client's own row.
- **Tiers:** Bronze → Silver → Gold → Platinum. Suggested thresholds: 0 / 250 / 750 / 1500. Make them coach-configurable.
- **Points:**
  - +10 per completed to-do item
  - +50 per check-in
  - +25 per week of streak
  - Bonus points from system grades
- Empty state: "No league entries yet · Opt in and submit check-ins to start earning points."

### 12.8 Goals

- Hero: eyebrow `GOALS AND PROGRESS`, title "My goals", "Set by your coach, who checks them off as you achieve them"
- Goal cards: title, target, progress, and an achieved badge with the date
- Empty state: "No goals set yet."

### 12.9 Resources, Library and Calendar

- **Resources:** eyebrow `FROM YOUR COACH`, "Courses, tools and files your coach shared"
- **TOOLS** grid. Each tile has an icon tile, a title and a 3-line description. Each tool opens its own interactive screen:
  - **GKI Scorer:** enter glucose and ketones, see the index with a coloured band
  - **Breathing Exercise:** box or 4-7-8 breathing, with an animated circle and a session timer
  - **Macro Calculator:** weight, goal and activity give calories and macros
  - **Sleep Wind-Down Timer:** a 10 / 20 / 30 minute bedtime routine with staged prompts
  - **Understanding the Bristol Stool Chart:** a visual reference of the 7 types
  - **Fasting Window Calculator:** start and end times give the eating and fasting windows
- **Courses and Files:** lists of what the coach shared, with progress per course.
- **Calendar:** sessions and calls booked with the coach, check-in due dates and challenge dates. Optional "Request Consult" link when the coach turns it on.

### 12.10 Account

- **Settings:**
  - Profile photo, name, units (weight lb/kg, body in/cm, temperature °F/°C)
  - Language ("Reads in")
  - Theme
  - Notification preferences
  - Daily log reminder opt-out
  - Journal opt-out
- **Agreements:** signed agreements, which can be viewed and downloaded, plus any pending ones with a sign flow.
- **Help & Support.**

### 12.11 Journal (only if the coach turns it on)

- A daily reflection entry with a prompt, a mood chip and free text
- Past entries list
- The client can opt out in Settings

---

## 13. Data model (key records)

```ts
type ID = string;

interface ClientAppConfig {            // set by the coach (section 14)
  homeWidgets: [WidgetKey, WidgetKey, WidgetKey, WidgetKey];
  dailyLogTrackers: TrackerKey[];      // e.g. ['weight','workoutCompleted','mealPlanFollowed', ...]
  checkInCadence: 'weekly' | 'biweekly' | 'every4weeks' | 'customDays' | 'none';
  checkInDay?: Weekday; checkInsStart?: string; customDays?: Weekday[];
  dailyLogReminder: 'default' | 'off' | string; // "08:00"
  showTodoCount: boolean | 'default';
  language?: string;
  addOns: { journal: boolean; voiceMessages: boolean; requestConsult: boolean };
  league: { enabled: boolean; tiers: { name: string; min: number }[] };
}

interface Completion {                 // ONE record type for every tick in the app
  id: ID; clientId: ID; date: string;  // YYYY-MM-DD in the client's timezone
  kind: 'food' | 'meal' | 'supplementDose' | 'habit' | 'checkin' | 'dailyLog' | 'workout' | 'personalTodo';
  refId: ID;                           // foodLineId / mealId / doseId / habitId / ...
  planId?: ID;
  done: boolean; at: string;           // timestamp
  points: number;                      // 10 for coach-assigned items, 0 for personal
}

interface DiaryEntry { id: ID; clientId: ID; date: string; mealKey: string;
  foodId?: ID; name: string; amount: number; unit: string;
  kcal: number; protein: number; carbs: number; fat: number; source: 'search'|'barcode'|'quick'|'plan'|'copy' }

interface WaterLog { clientId: ID; date: string; liters: number }      // shared by section 6.1 and 7.1

interface CheckIn { id: ID; clientId: ID; date: string; weight?: number;
  energy: number; sleepQuality: number; stress: number; digestion: number; recovery: number; sleepHours: number;
  symptoms: string[]; workoutCompleted?: string; mealPlanFollowed?: string;
  photos: { front?: string; side?: string; back?: string; misc?: string };
  measurements: { waist?: number; hips?: number; chest?: number; arms?: number; legs?: number };
  notes?: string; reviewedAt?: string }

interface DailyLog { id: ID; clientId: ID; date: string; values: Partial<Record<TrackerKey, number | string>>; notes?: string }

interface WorkoutSession { id: ID; clientId: ID; planId: ID; dayId: ID; startedAt: string;
  status: 'active' | 'paused' | 'minimized' | 'done' | 'discarded'; elapsedSec: number;
  exercises: { exerciseId: ID; swappedFrom?: ID; noPR?: boolean; skipped?: boolean; notes?: string; videoUrl?: string;
    sets: { reps?: number; weight?: number; done: boolean }[] }[] }

interface Notification { id: ID; clientId: ID; type: string; title: string; body?: string; link?: string; readAt?: string; createdAt: string }
```

**Rules**

- **Store body weight in kg** and convert for display with the client's unit setting (see section 15).
- **Derived values** are computed on the server and cached per day: Home rings (consistency, tasks left), streaks, points and tiers, "{x} of {n} eaten", and the grocery totals.
- **Offline:** the workout logger, ticks and water logs queue locally (IndexedDB) and sync when the client is back online. The UI shows "All changes saved on device" while it is offline.

**API sketch** (match your conventions):

- `GET /me/today`: the Home payload, with Next Up, rings, the Today list, progress and widgets
- `GET /me/plans`, `GET /me/plans/:id`
- `POST /me/completions` (toggle), `GET /me/completions?date=`
- `GET/POST /me/diary?date=`, `POST /me/water`
- `POST /me/checkins`, `GET /me/checkins`, `POST /me/daily-logs`
- `POST /me/workouts` (start), `PATCH /me/workouts/:id`, `POST /me/workouts/:id/finish`
- `GET /me/grocery?days=7`
- `GET /me/league`, `PATCH /me/league` (opt in or out)
- `GET /me/messages`, `POST /me/messages` (text, attachment, voice)
- `GET /me/notifications`, `POST /me/notifications/clear`
- `GET /foods?search=&filter=`, `GET /foods/barcode/:code`, `POST /me/foods`, `POST /me/favorites`

---

## 14. Coach controls that shape the client app

These live on the coach's client profile page. Each one changes what the client sees.

- **Check-In Day and Frequency:**
  - Options: Weekly, Bi-Weekly, Every 4 Weeks, Select days, Network Member Only (no check-in day)
  - Plus an optional **Check-Ins Start** date that fixes which weeks are due
  - Drives the "{Cadence} Check-In" labels, due badges, the Next Check-In ring and reminders
- **Daily Log Reminder:** the coach's default (e.g. 8:00 AM), off, or a specific time in 15-minute steps. It is sent in the client's local time, skipped on check-in days, and skipped if the client already logged.
- **To-Do Count:** default / show / hide. This hides only the number on the To-Do badge and on Home, never the list itself.
- **Custom Phase Label:** shown to the client, e.g. in the "You've advanced to {phase}" notification.
- **Reads in (language):** offers a translation of the coach's content.
- **Daily Log Trackers:** which trackers appear in the Daily Log (e.g. Weight, Workout Completed, Meal Plan Followed).
- **Home Widgets:** the 4 "Your stats" slots. Options include Weight, Last check-in, Change and Check-ins this month. There is a coach-wide default plus per-client overrides.
- **Add-ons:**
  - Journal (off by default)
  - Voice messages (on by default)
  - Request Consult link (off by default; needs public booking turned on)
- **Quick view:** a read-only phone preview of this client's app inside the coach page (390 × 844 at 82%). Nothing tapped there is saved or sent.

---

## 15. Fix while building

These are issues I saw in the current client app:

1. **"Guided" button overflows the workout card.** The `Start {Day}` and `Guided` pair must fit inside the card. Use a flex row with `min-width: 0`, and let Guided shrink to an icon button on narrow screens.
2. **The floating rest/workout pill covers the page title.** Dock it below the top bar by default, keep it out of headers when dragged, and give it a safe-area offset.
3. **Duplicate meals in the food diary.** It lists the plan's meals (Meal 1–4) *and* the default Breakfast/Lunch/Dinner/Snacks. Show the plan's meals when a plan is active and the defaults only when none is.
4. **Ticks don't flow between screens.** Foods ticked in the meal plan didn't show in "Meals today" in the Daily Log (0 of 4 eaten) or in the diary totals. Use the single `Completion` record from section 13 everywhere.
5. **The Daily Total card shows no eaten progress.** Add "{eaten} of {total} kcal eaten" and fill the bar as foods are ticked.
6. **Workout sets can be ticked with empty reps and weight.** Prefill from the target and last session, or ask for reps when ticking an empty set.
7. **The weight looks mis-converted.** 66.9 lb shows as the latest weight while the check-in placeholder is 165.0 lb, which looks like kg shown as lb. Store kg and convert once for display.
8. **The grocery list makes the client multiply amounts.** Replace the warning text with a "Shopping for N days" stepper.

---

## 16. Acceptance checklist

- [ ] Branding (logo, team name, primary colour) comes from the coach's team settings. The Light / System / Dark toggle works and is remembered.
- [ ] **Home:** greeting by time of day, and Next Up rows link to the right screens.
  - The Your Week rings, the Steps card (Connect state and the 7-day dots), the Today list, the Progress cards and the 4 coach-set widgets all show real data.
  - The disclaimer card is at the bottom.
- [ ] **Plans:** the Right Now card switches between Start and Resume, the counts are correct, and the PDF download works.
- [ ] **Workout logger:**
  - The timer runs, ticking a set starts the rest bar (pause, +15s, skip), and sets can be added
  - Notes and video attach, and the exercise and workout option sheets all work
  - The leave sheet's three options work, and a minimized workout floats and resumes
  - It works offline, and the finish summary is shown
- [ ] **Meal plan:**
  - Meal and food ticks show partial and complete states and "x of y eaten", and they update the Daily Total
  - Meal instructions collapse and expand
  - Tapping a food opens the read-only detail sheet, with **no swap anywhere**
- [ ] Hydration droplets and the diary's water row share the same data.
- [ ] Grocery list: categories, ticks, the days stepper and export all work.
- [ ] **Food logger:**
  - Week strip, the remaining ring, the plan selector and the Macros only / Food plan toggle all work
  - Meal sections are not duplicated
  - The Add-to sheet works (search, barcode, quick add, recent, my foods, copy a meal, water)
  - The basket logs, and favourites, the Foods tab and the Dashboard (7 / 30 days) work
- [ ] **Check-In:**
  - The 3-step wizard works: sliders, selects, photos, measurements and notes
  - Drafts are kept, and saving updates the streak, the To-Do list and points
  - Previous check-ins expand and show the Reviewed badge
- [ ] **Daily Log** shows only the coach-enabled trackers. "Meals today" and Supplements stay in sync with the other screens.
- [ ] **To-Do:** day strip, plan chips, the 4 rings, meal ticks with the +10 animation, training day picker, check-in items, supplement time groups (NOW, Mark all) and personal to-dos all work. The badge count can be hidden.
- [ ] **Messages:** attachments (photos, video up to 5 min, files), voice notes (hidden if the coach turned them off), search, read receipts. **Notifications:** panel, dismiss, Clear all, deep links, push.
- [ ] **Menu sheet:** the accordion groups link to all the secondary screens. The secondary screens (Supplements, Habits, Coach instructions, Health Integrations, Progress Photos compare, Challenges, Performance League with opt-out and tiers, Goals, Resources tools, Calendar, Settings, Agreements) are built.
- [ ] All 8 fixes in section 15 are done.
- [ ] Nothing from the "Left out on purpose" list is present (no food swap, no AI features, no recipes).
