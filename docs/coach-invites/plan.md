# Add coach by email: plan

Status: plan, 2026-12-12. Nothing built yet.

What the owner asked for: a button only the owner sees, **Add coach**. It sends an email with a link, and from that link the person creates their coach profile.

## 1. The flow

1. **Owner**: on the Team page, the owner sees **Add coach**. Other coaches never see it.
   - It opens a short form: the coach's **name** and **email**, then **Send invite**.
   - The app emails that person: "*Owner name* added you as a coach on NOVA", with a **Create your coach profile** button.
   - The link is never shown on screen; it only goes to that inbox.
2. **New coach**: the button opens **Create your coach profile**.
   - Their email is filled in and can't be changed, and their name is filled in too (they can edit it).
   - They choose a password, then press **Create profile**.
   - They land straight in the coach area, inside the owner's account.
   - If that email already has a NOVA login, the page says **Sign in to join** instead.
3. **Owner**: sees the new coach under Team, with a notice "*Name* joined as a coach".
   - Invites not used yet show the email and when they expire (after 7 days), with **Resend** and **Cancel**.
   - **Remove** on a coach takes their access away at once.

Why this is safe:
- The link goes only to the coach's inbox, so opening it proves they can read that email.
- The profile can only be made with that same email.
- Each link works once, expires after 7 days, and stops working when you cancel or resend.

## 2. Security changes that come with it

- **Coach sign-up becomes invite-only.** Today anyone can open /sign-up and create their own coaching account (live has 4). After this, new coaches only come through **Add coach**. Clients still join with their join code. This can be reopened later if you sell NOVA to other coaches.
- **The link is tied to the email.** Today's invite link works for anyone who gets it. The old "copy link" invite goes away.
- **Limits:** up to 10 invites a day, so the button can't be used to send spam.
- **Audit log:** coach invited, invite cancelled, coach joined, coach removed.
- **Unchanged:** every coach sees every client in your account. Limiting a coach to their own clients would be a separate, bigger step.
- **Left alone:** the 3 other coaching accounts on live, unless you say otherwise.

## 3. Sending the email, free

The app needs a sender that can reach any inbox. Supabase's built-in one only reaches members of your Supabase team, at 2 emails an hour.

| Option | Free limit | Notes |
|--------|-----------|-------|
| **Brevo** (recommended) | 300 a day | Free account. The key can only send mail. Mail from a gmail.com address may land in spam; your own domain later fixes that. |
| Gmail app password | About 500 a day | Good delivery, but the app password can read your whole Gmail if it leaks. |
| Resend | 100 a day | Needs a domain you own (a yearly cost). |

Everything is built and tested first with Supabase's local test mailbox, so no sender is needed until go-live. At go-live, only you create the sender account and paste its key into Vercel's settings (never into chat). I'll say exactly which boxes.

The same sender can later carry sign-up confirmations and password resets. Live doesn't confirm emails today; that's worth turning on afterwards as its own small step.

## 4. Build steps

1. **Migration:**
   - `coach_invites` gains the email, the name and when it was sent;
   - `create_coach_invite` (owner only, with the daily limit) and `accept_coach_invite` (checks the signed-in email equals the invite email);
   - coach sign-up becomes invite-only;
   - the audit list gains the new actions.
2. **App:**
   - the **Add coach** button and form on the Team page (owner only);
   - the list of unused invites, with Resend and Cancel;
   - the **Create your coach profile** page;
   - the "joined" notice;
   - the coach part of /sign-up is removed.
   - Sending uses a small server-only helper with one free package, nodemailer, which needs your OK as a new dependency.
3. **Tests:**
   - database tests: owner only; wrong email refused; expired, used and cancelled refused; the daily limit; one account per person;
   - unit tests;
   - a full run on the local copy, reading the email in the local test mailbox and creating the profile from it.
4. **Go live:**
   1. You set up the sender.
   2. I check live's Site URL points at novacoachingapp.vercel.app.
   3. Apply the migration and deploy, with your yes for each.
   4. You add a coach using a second email of yours, as a test.

## 5. Built (local copy, 2026-12-12)

- **Migration** `supabase/migrations/20261215100000_coach_invites_by_email.sql`, applied to the local database only:
  - `coach_invites.email`, `invited_name`; open links made before the change are cancelled;
  - `create_coach_invite(account, token, email, name)`: owner only; up to 10 a day per account; refuses someone already coaching in the account; a new invite to the same email cancels the older link (Resend);
  - `coach_invite_preview(token)` for the profile page; only a working invite shows its email and name;
  - `accept_coach_invite` returns `wrong_email` unless the signed-in email is the invite's;
  - audit rows: `coach_invite_sent`, `coach_invite_cancelled`, `coach_joined`, `coach_removed`;
  - `create_account` is closed: no coaching accounts from the app's sign-up.
- **App:**
  - Team page (owner only): **Add coach** opens name + email, **Send invite**; pending invites with Resend and Cancel invite; a "joined" notice for 14 days.
  - `/invite/<token>`: **Create your coach profile** (email locked, name prefilled, password). With a login already: Sign in to join. Signed in with another email: told to sign out.
  - `/sign-up` sends people to sign in; the sign-in page no longer offers "Create an account".
  - `src/lib/mail.ts` (nodemailer): SMTP when `SMTP_*` and `MAIL_FROM` are set; in development without them, the local test mailbox. If the email fails, the invite is cancelled again and the owner sees why.
- **Tested:** 842 database tests and 932 unit tests pass; lint is clean. Locally: add coach, email in the test mailbox, profile, sign in to join, joined notice, Resend, used link.

### Go live, each step with your yes

1. In Brevo: verify the sender address, make an SMTP key.
2. On Vercel (Production): `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM=NOVA <verified address>`, `SITE_URL=https://novacoachingapp.vercel.app`. You paste the login and key yourself.
3. Check live's Supabase Site URL and redirect list include novacoachingapp.vercel.app.
4. Apply the migration to live (it closes open coach sign-up there too), then deploy.
5. Add a coach with a second email of yours.
6. Later, on its own: turn on Confirm email on live. Until then, an invite link alone is the proof: whoever opens the emailed link can create the profile for that email, and someone who signs up first with that email elsewhere could block it.
