# Client phase C1 report: settings, units, privacy center and notifications

Date: 2026-11-23. Part of the client build script (`docs/blueprint/CLIENT_BUILD_SCRIPT.md`, phase C1). Status: built and
checked on the **local** database. Not applied to the hosted project. Two migrations are waiting for your yes (section 2).

## 1. What was built

- **Settings** (`/app/settings`): profile (name, phone, gender, date of birth), units (weight, body measurements,
  temperature, distance, workout weight), features (league opt-out, daily log reminder), account (email,
  sign out, account deletion **request**).
- **Privacy** (`/app/privacy`): the wellness card as before (`accept_consent`), then one card per purpose (AI assistance,
  health-app and wearable sync, session recording, marketing, additional sharing) with status, date, Save and Withdraw.
  Then the data export and a privacy request form (access, correction, export, deletion, withdrawal). The client's
  past requests are listed with their status.
- **Notifications** (`/app/notifications`): the list, newest first, with Dismiss and Clear all. Opening the page marks
  the list read. The header link shows the unread count, for example "Notifications (1)".
- **Header**: Notifications and Settings links added to the client header.
- **Age rule**: a client under 18 (or with no birth date) cannot save a purpose grant, is not in the league, and sees a
  notice that the league, AI, marketing, recording, health-app sync and sharing stay off. Withdrawing is always allowed.

**Migration** `supabase/migrations/20261123110000_client_app_c1.sql`
- `client_preferences`, `client_profiles`, `purpose_consent_events` (append only), `privacy_requests`, `notifications`.
- Functions the client calls: `save_client_preferences`, `save_client_profile`, `record_purpose_consent`,
  `create_privacy_request`, `mark_notifications_read`, `dismiss_notifications`.
- A trigger on `assignments` writes a `plan_assigned` notification for the client.
- Row policies: a client reads only their own rows; the coach of the account reads them too. No direct writes.

**Code**
- `app/src/lib/client-settings.ts`: unit display helpers (weight reuses `convertWeight`), reminder slots, league rule,
  the purpose and request lists.
- `app/src/lib/consent.ts`: `purposeConsentState` and `hasPurposeConsent`. The latest row for a purpose decides it.
- `app/src/app/app/_actions/settings.ts`, `privacy-center.ts`, `notifications.ts`.
- Pages and forms under `app/src/app/app/settings/`, `app/src/app/app/privacy/`, `app/src/app/app/notifications/`.
- `app/src/app/app/layout.tsx`: the unread count and the two new links.

## 2. Migrations (local only)

| File | What it does | Hosted |
|---|---|---|
| `20261123100000_add_client_phase.sql` | Optional starting phase on `add_client` (from the earlier step today) | Not applied |
| `20261123110000_client_app_c1.sql` | The C1 tables, functions, row policies and the assignment trigger | Not applied |

Order on hosted: apply both migrations first. The add-client form now sends the new argument, so deploying the form before
the first migration would make adding a client fail there.

## 3. Checks

| Check | Result |
|---|---|
| Typecheck (`npx tsc --noEmit`) | No errors |
| Lint (`npx eslint src tests`) | No errors |
| Full suite (`npx vitest run`) | 97 files, 1154 tests, all passed (run before the local UI checks; no code changed after it) |
| Database: `tests/rls/client-app-c1.test.ts` | 17 tests pass: preferences, profile, the minor refusal, grants and withdrawals, requests, notifications, and direct-write refusals |
| Unit: `tests/unit/client-settings.test.ts`, `purpose-consent.test.ts`, `client-settings-actions.test.ts` | 30 tests pass: unit display, reminder slots, the league rule, the consent state (a withdrawn AI consent reads as off), and the save actions' input checks |
| Local app, signed in as a test client (joined with a test code) | Preferences saved and read back from the database. An under-18 birth date refused with the message. Purposes granted and withdrawn, with the events in the database. Export request recorded. A test assignment gave one notification, the bell showed the count, Clear all removed it. For a minor: every Save disabled, the league checkbox disabled, the notice shown |
| Phone width (375px) on the settings page | No horizontal scroll |

Not checked: the hosted project; a keyboard-only pass on the new forms; dark mode; the other pages in the phone layout;
an actual save through the coach's side for privacy requests (the coach can read the rows, but no coach screen shows them yet).

## 4. Decisions and deviations from the build script

- **Phase number.** "Phase 1" here means client phase C1, the first phase after the shell in the table.
- **Privacy wording stays a draft.** Each purpose's text is marked "[Draft wording, not approved.]". The privacy text itself
  is still the placeholder. The consent version is still `draft-unapproved-1`.
- **Account deletion is a request.** The settings page sends a `deletion` request. Nothing is deleted from the client's side.
  The coach processes it, as the privacy rules require.
- **Notifications come from a database trigger, not from domain events.** The app does not write domain events yet, so
  the trigger on `assignments` writes the notification directly. Move it to the job from domain events when those exist.
- **Notifications are a page, not a panel.** The header link carries the count. A dropdown panel can come with the C0 shell.
- **Profile photo is not built.** It needs the private bucket, on-device resizing and signed links (rule 7), which belong
  with the photos work in C10.
- **Replay guides are not built.** They belong to C12.
- **Under-18 changes.** A client cannot move their birth date to an age under 18. A client already under 18 keeps the
  notice. The guardian-consent path itself is not built.
- **Units are display only.** Only the settings page shows them so far. The other pages will read the preference when
  they are built.
- **Touch targets.** The checkboxes are 20px inside 44px labels. The labels are the tap targets.
- **Headings** use the `font-serif` class. The serif typeface itself belongs to C0.

## 5. Questions for you

a. **Hosted apply.** Both migrations in section 2 are local only. Show me the SQL and approve each apply?
b. **Test client.** "Phase Test None" (local) is now a test client who has joined, with preferences, consents and a request.
   The test coach account and the test client account are also local. Delete them?
c. **Privacy wording.** The six purpose texts are placeholders. Write the approved wording, or keep the placeholders for now?
