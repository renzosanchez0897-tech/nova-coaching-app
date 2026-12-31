# Import format

Status: draft, 2026-11-19. This format is not tied to any other app. Anything that can write these files can import into the coaching platform. The sample is `app/public/templates/import-sample.zip`.

## 1. In plain words

- An import is one **zip file**. Inside are plain-text spreadsheets (`.csv`), a few `.json` files, and a `media/` folder with photos.
- A **CSV** file is a table. Open it in any spreadsheet program. When you save it, choose **CSV UTF-8** (on Windows, Excel's default CSV can break accents and names).
- Every row needs an **external_id**: your own code for that row, such as `SC-001`. It must be unique inside its file. The files use it to link to each other.
- An empty cell means "not given". It is not zero.
- Dates have no time. Use the day the client was in, as written on a calendar, for example `2026-09-07`.

## 2. Zip layout

```
import.zip
  clients.csv              required
  body_metrics.csv         required
  check_ins.csv            required
  check_in_answers.csv     required
  check_in_media.csv       required
  intake_answers.csv       required
  exercises.csv            required
  supplements.csv          required
  programs.json            required
  nutrition_plans.json     required
  forms.json               required
  workout_logs.csv         optional
  nutrition_logs.csv       optional
  supplement_assignments.csv  optional
  habit_answers.csv        optional
  coach_notes.csv          optional
  media/                   required folder (photos; may be empty)
    photos/...
```

A required file must be in the zip even when it has only its header row.

## 3. Rules for every file

- **Encoding and layout.** UTF-8. Commas separate the cells. The first row is the header, with the column names exactly as written below.
- **Quotes.** A cell with a comma, a quote or a line break goes in double quotes, for example `"Sore on Monday, fine by Wednesday."`. A quote inside a cell is written twice: `""`.
- **Column order.** The order in the file does not matter. An **unknown column** is ignored, and the import report warns about it.
- **Missing required column.** If a required column is missing from the header, the whole file is refused.
- **external_id.** Required on every row (every CSV row, and every object in the JSON files). Unique within its file.
- **Matching a client.** The importer first looks for a client with the same `import_source` and `external_id`. If there is none, it looks for a client with the same email (ignoring capitals). If there is still none, it creates the client. `import_source` is the name you give this import on the import screen, for example `old-app-2026`.
- **Dates.** `YYYY-MM-DD`, the client's local calendar date. It is never converted to UTC.
- **Timestamps.** ISO 8601 in UTC, ending in `Z`, for example `2026-09-07T18:30:00Z`. Leave the cell empty if you do not have the time.
- **Numbers.** A full stop for the decimal point, no thousands separator: `1250.5`, not `1,250.5`.
- **Units.** Weight in `kg` or `lb`. Body fat in `%`. Lengths in `cm` or `in`. The database keeps weight in kg, body fat in %, and lengths in cm.
- **Sanity ranges.** Weight 20 to 500 kg. Body fat 1 to 70 %. Lengths 10 to 300 cm. A value outside its range is refused.
- **Time zone.** An IANA name, for example `Europe/London` or `America/New_York`.
- **Photos.** Files in `media/`. Type `image/jpeg`, `image/png` or `image/webp`. At most 15 MB each (15,728,640 bytes). The file must really be that type.
- **Videos.** Not supported yet. A video row is skipped and listed in the import report.
- **Bad rows.** A bad row is reported with its file name and row number, and skipped. The rest of the file still imports. In a JSON file, a bad program or plan is skipped as a whole.
- **Consent.** Before anything is written, the coach confirms that the clients agreed to their data being imported. The import records when the coach confirmed.

## 4. CSV files

### clients.csv

One row per client. Each client is one person.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. Up to 200 characters. | SC-001 |
| name | text | yes | 1 to 80 characters. | Sample Client A |
| email | text | no | A real-looking email address, up to 200 characters. Used for matching when external_id does not match. | sample.a@example.test |
| phone | text | no | Up to 40 characters. | +1 555 0100 |
| birth_date | date | no | `YYYY-MM-DD`, not in the future. Blank means the client is flagged **DOB needed**. | 1990-04-12 |
| sex | text | no | `female`, `male`, `other` or `prefer_not_to_say`. | female |
| start_date | date | no | `YYYY-MM-DD`. | 2026-09-01 |
| goal | text | no | Up to 280 characters. | Build strength and sleep better |
| package | text | no | Up to 80 characters. | Monthly coaching |
| unit_pref | text | no | `kg` or `lb`. Blank means `kg`. | kg |
| timezone | text | no | IANA name, up to 64 characters. | Europe/London |
| phase | text | no | `active`, `paused`, `finished`, `on_hold` or `imported`. Blank means not set. | active |
| checkin_day | text | no | `mon`, `tue`, `wed`, `thu`, `fri`, `sat` or `sun`. Give it with checkin_every_weeks, or leave both blank. | mon |
| checkin_every_weeks | whole number | no | `1` to `4`: the check-in comes every this many weeks. Give it with checkin_day, or leave both blank. | 1 |

Example row: `SC-001,Sample Client A,sample.a@example.test,,1990-04-12,female,2026-09-01,Build strength and sleep better,Monthly coaching,kg,Europe/London,active,mon,1`

### body_metrics.csv

One value per client, per metric, per day. A second row for the same client, metric and day is refused.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | BM-001 |
| client_external_id | text | yes | Must match an external_id in clients.csv. | SC-001 |
| metric | text | yes | `weight`, `body_fat`, `waist`, `hips`, `chest`, `arm` or `thigh`. | weight |
| measured_on | date | yes | `YYYY-MM-DD`, the client's local day. | 2026-09-01 |
| value | number | yes | Above 0. | 72.4 |
| unit | text | yes | Weight: `kg` or `lb`. Body fat: `%`. Lengths (waist, hips, chest, arm, thigh): `cm` or `in`. | kg |

Example row: `BM-001,SC-001,weight,2026-09-01,72.4,kg`

### check_ins.csv

One row per weekly check-in (a submitted form). Its answers are in check_in_answers.csv.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | CI-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| form_external_id | text | no | Must match an external_id in forms.json. Blank means no form. | FRM-001 |
| form_title | text | yes | The form's name as it was when the client filled it in. Up to 80 characters. | Weekly check-in |
| submitted_on | date | yes | `YYYY-MM-DD`, the client's local day. | 2026-09-07 |
| submitted_at | timestamp | no | ISO 8601 in UTC ending in `Z`. | 2026-09-07T18:30:00Z |

Example row: `CI-001,SC-001,FRM-001,Weekly check-in,2026-09-07,2026-09-07T18:30:00Z`

### check_in_answers.csv

One row per question and answer. Keep the question's wording exactly as the client saw it.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | ANS-001 |
| check_in_external_id | text | yes | Must match check_ins.csv. | CI-001 |
| position | whole number | yes | 0 or more. Unique within one check-in. The order of the questions. | 0 |
| question_text | text | yes | The question as asked. 1 to 500 characters. | How many hours did you sleep on average? |
| answer_text | text | no | Up to 5000 characters. For several picks, join them with `; `. | 7 |
| answer_number | number | no | For numeric answers. | 7 |

Example row: `ANS-001,CI-001,0,How many hours did you sleep on average?,7,7`

### check_in_media.csv

Photos attached to a check-in. The file itself is in `media/`.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | MED-001 |
| check_in_external_id | text | yes | Must match check_ins.csv. | CI-001 |
| kind | text | yes | `photo` or `video`. A video row is skipped and reported (not supported yet). | photo |
| path | text | yes | **Relative to `media/`**. No leading slash, no `..`. | photos/SC-001/2026-09-07-front.png |
| mime_type | text | yes | `image/jpeg`, `image/png` or `image/webp`. Must match the file. | image/png |

The path `photos/SC-001/2026-09-07-front.png` points to the file `media/photos/SC-001/2026-09-07-front.png` inside the zip. The importer measures the file size itself.

Example row: `MED-001,CI-001,photo,photos/SC-001/2026-09-07-front.png,image/png`

### intake_answers.csv

The answers to a first intake questionnaire. Every row is one answer. All rows of one intake repeat the same `submission_external_id`, `client_external_id`, `form_title` and `submitted_on`.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | INT-001 |
| submission_external_id | text | yes | Groups the answers of one intake. | INTSUB-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-002 |
| form_title | text | yes | Up to 80 characters. Same on every row of the intake. | Intake questionnaire |
| submitted_on | date | yes | `YYYY-MM-DD`. Same on every row of the intake. | 2026-10-01 |
| position | whole number | yes | 0 or more. Unique within one intake. | 0 |
| question_text | text | yes | 1 to 500 characters. | What is your main goal? |
| answer_text | text | no | Up to 5000 characters. | Lose body fat and keep strength |
| answer_number | number | no | For numeric answers. | 4 |

Example row: `INT-001,INTSUB-001,SC-002,Intake questionnaire,2026-10-01,0,What is your main goal?,Lose body fat and keep strength,`

### exercises.csv

The coach's exercise list. Programs refer to these rows by external_id.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | EX-001 |
| name | text | yes | 1 to 80 characters. | Bench press |
| muscle_group | text | no | `Chest`, `Back`, `Shoulders`, `Arms`, `Legs`, `Glutes`, `Core`, `Full body`, `Cardio` or `Unassigned`. A blank cell becomes `Unassigned`, and the report lists the row. | Chest |
| equipment | text | no | Up to 80 characters. | Barbell and bench |
| cue | text | no | One short tip. Up to 1000 characters. | Shoulder blades pinched back. |

Example row: `EX-001,Bench press,Chest,Barbell and bench,Shoulder blades pinched back.`

### supplements.csv

The coach's supplement library. Who takes what, and when, is in supplement_assignments.csv. The external_id is kept, so an assignment can name the item.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | SUP-001 |
| name | text | yes | 1 to 80 characters. | Vitamin D3 |
| default_dose | text | no | Up to 80 characters. | 1000 IU |
| notes | text | no | Up to 500 characters. Seen by coaches only. | Sample library item. Not medical advice. |

Example row: `SUP-001,Vitamin D3,1000 IU,Sample library item. Not medical advice.`

### workout_logs.csv (optional)

Sets the client logged in the past. Read-only history, stored in the workout log history (the `workout_logs` table).

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | WL-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| performed_on | date | yes | `YYYY-MM-DD`, the client's local day. | 2026-09-07 |
| exercise_name | text | yes | The name as logged. 1 to 80 characters. | Bench press |
| set_number | whole number | yes | 1 to 20. | 1 |
| reps_done | whole number | no | 0 to 100. | 8 |
| weight | number | no | 0 or more. Its unit is the next column. | 60 |
| weight_unit | text | no | `kg` or `lb`. Required when weight is given. | kg |

Example row: `WL-001,SC-001,2026-09-07,Bench press,1,8,60,kg`

### nutrition_logs.csv (optional)

Food the client logged in the past. Read-only history.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | NL-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| log_date | date | yes | `YYYY-MM-DD`, the client's local day. | 2026-09-07 |
| meal_name | text | no | Up to 80 characters. | Breakfast |
| food_name | text | yes | The food as written. Up to 500 characters. | Greek yogurt, plain |
| grams | number | yes | Above 0, up to 5000. | 200 |

Example row: `NL-001,SC-001,2026-09-07,Breakfast,"Greek yogurt, plain",200`

### supplement_assignments.csv (optional)

Who takes which library supplement, its dose and timing, and the dates. Each row names its supplement by `supplement_external_id` (an item in `supplements.csv`, or one from an earlier import of the same source) or by `supplement_name` (a library item the account already has, not case-sensitive). Give one of the two. If both are given, the external_id is used. A supplement that is not in the library is an error: nothing is created for it.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | SA-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| supplement_external_id | text | one of the two | Must match an external_id in supplements.csv. | SUP-001 |
| supplement_name | text | one of the two | A library item's name. Up to 80 characters. | Omega-3 |
| dose | text | yes | Up to 80 characters. Copied in as written. | 1000 IU |
| timing | text | no | Up to 80 characters. | With breakfast |
| starts_on | date | yes | `YYYY-MM-DD`. | 2026-09-01 |
| ends_on | date | no | `YYYY-MM-DD`, not before starts_on. Blank means the assignment is open. | 2026-12-31 |

Two assignments of the same supplement to the same client may not have dates that overlap. The kit's name for this file is `client_supplements.csv`; either name works.

Example rows: `SA-001,SC-001,SUP-001,,1000 IU,With breakfast,2026-09-01,` and `SA-002,SC-002,,Omega-3,1 g,With lunch,2026-10-01,2026-12-31`

### habit_answers.csv (optional)

The client's answer to a daily habit question, on one day. Read-only history.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | HA-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| log_date | date | yes | `YYYY-MM-DD`, the client's local day. Not in the future. | 2026-09-07 |
| question | text | yes | The question as asked. 1 to 500 characters. | Did you sleep seven hours or more? |
| answer | text | no | Up to 2000 characters. An answer that is a number is also kept as a number. Blank means not given. | Yes |

A second answer to the same question on the same day for the same client is refused. This applies within the file, and to an answer imported before under another external_id. The kit's name for this file is `daily_answers.csv`; either name works.

Example rows: `HA-001,SC-001,2026-09-07,Did you sleep seven hours or more?,Yes` and `HA-002,SC-001,2026-09-07,"Water intake, in litres",2.5`

### coach_notes.csv (optional)

A note the coach kept about a client, on a day. Only the coaches of the account see these notes. A client cannot read them.

| Column | Type | Required | Allowed values and limits | Example |
|---|---|---|---|---|
| external_id | text | yes | Unique in this file. | CN-001 |
| client_external_id | text | yes | Must match clients.csv. | SC-001 |
| body | text | yes | The note's text. 1 to 5000 characters. | Asked about sleep before the next check-in. |
| log_date | date | yes | `YYYY-MM-DD`, the day the note is for. Not in the future. | 2026-09-07 |

A second note with the same text for the same client is refused. This applies within the file, and to a note the account already holds for that client under another external_id.

Example row: `CN-001,SC-001,"Sample note, invented. Asked about sleep before the next check-in.",2026-09-07`

## 5. JSON files

JSON files nest their rows. Use the same external_id rule. Lists keep their order.

### forms.json

```json
{
  "forms": [
    { "external_id": "FRM-001", "title": "Weekly check-in", "type": "check_in" }
  ]
}
```

- `external_id`: required, unique.
- `title`: required, 1 to 80 characters.
- `type`: `check_in`, `daily_habits` or `questionnaire`.

### programs.json

An old training program, kept as read-only history.

```json
{
  "programs": [
    {
      "external_id": "PRG-001",
      "client_external_id": "SC-001",
      "name": "Strength block",
      "starts_on": "2026-09-07",
      "ends_on": "2026-09-20",
      "weeks": [
        {
          "week_number": 1,
          "days": [
            {
              "day_number": 1,
              "title": "Push",
              "notes": "Warm up for ten minutes first.",
              "exercises": [
                { "position": 0, "exercise_external_id": "EX-001", "exercise_name": "Bench press", "sets": 3, "reps": "8", "rest_seconds": 120, "notes": null }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

- Program: `external_id` and `client_external_id` required. `name` 1 to 120 characters. `starts_on` required. `ends_on` optional, not before `starts_on`. `description` optional, up to 2000 characters.
- Week: `week_number` 1 or more, unique in the program.
- Day: `day_number` 1 or more, unique in the week. `title` up to 120 characters. `notes` up to 1000 characters.
- Exercise: `position` 0 or more, unique in the day. `exercise_external_id` optional, must match exercises.csv. `exercise_name` required, kept as written (up to 80 characters). `sets` 1 to 20. `reps` text, up to 20 characters. `rest_seconds` 0 to 900. `notes` up to 500 characters.

### nutrition_plans.json

An old meal plan, kept as read-only history. Its targets become a calorie and macro target from `starts_on`.

```json
{
  "plans": [
    {
      "external_id": "NP-001",
      "client_external_id": "SC-001",
      "starts_on": "2026-09-01",
      "targets": { "kcal": 2100, "protein_g": 160, "carbs_g": 210, "fat_g": 65 },
      "meals": [
        {
          "position": 0,
          "name": "Breakfast",
          "items": [
            { "food_name": "Greek yogurt, plain", "grams": 200 }
          ]
        }
      ]
    }
  ]
}
```

- Plan: `external_id` and `client_external_id` required. `starts_on` required.
- Targets: `kcal` 0 to 10000 (a whole number). `protein_g`, `carbs_g`, `fat_g` 0 or more.
- Meal: `position` 0 or more, unique in the plan. `name` up to 80 characters.
- Plan: `day_type` is `training` or `rest`, or empty. `notes` optional, up to 1000 characters.
- Meal: `position` 0 or more, unique in the plan. `name` up to 80 characters. `notes` optional, up to 500 characters.
- Item: `food_name` required, up to 500 characters, kept as written. An item is measured one of two ways. Give `grams` (above 0, up to 5000), or give `count_unit` (`piece` or `serving`) with `count` (above 0). Give both if you have both. An item with neither is refused.

## 6. What the decisions mean for your data

- **A client with no date of birth** is imported and flagged **DOB needed**. The coach can add the date later.
- **Old programs and meal plans** come in as **read-only history**. The coach can look at them, but not change them in the app. A new program is made as a new item.
- **Check-ins and intakes** appear on the client's timeline, marked **imported**.
- **Consent.** The coach confirms, before the import runs, that every client agreed to their data being imported.
- **Supplement assignments** are written as the client's current items, with their dates. A supplement that is not in the library is refused, not created.
- **Habit answers** are read-only history. A client can read its own, and cannot change them.
- **Client settings.** The phase, the check-in day and the check-in interval are stored on the client. A linked client can read its own, as it reads its other client details. Blank means not set.
- **Client access.** A linked client can read its own rows of the imported data: body measurements, check-in and intake answers, programs, meal plans and nutrition targets, workout logs, habit answers and supplement assignments. A client cannot write any of them.

## 7. Not in this format yet

- Videos (skipped with a report).
- Habit assignments (which habit a client is given, and when). Only the answers are imported.
- Showing the imported workout logs, nutrition logs and habit answers in the app. They are stored, read-only, in their own tables; no page reads them yet.
