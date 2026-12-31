# Email confirmation with Brevo

A new client gets an email after signing up. Opening its link proves the email is theirs, finishes joining, and opens the app. People who have already joined are not affected.

The Brevo key goes only into Supabase. Never paste it into a chat or a file.

## 1. Brevo

1. Create a free account at https://www.brevo.com.
2. Open **Settings**, then **Senders, Domains & Dedicated IPs**. Add a sender with the name **NOVA** and your email, and type in the 6-digit code Brevo sends you.
3. Open https://app.brevo.com/settings/keys/smtp. On the **SMTP** tab, copy the **login** and press **Generate SMTP key**. Use the SMTP key, not the API key. Keys can have an end date: choose none if Brevo offers it, or note the date, because emails stop when the key ends.
4. Leave **Activate for SMTP keys** off. It blocks Supabase, which has no fixed address.

## 2. Supabase

Open https://supabase.com/dashboard/project/syiwhtpzediejyyznxym/auth/smtp and turn on **Enable custom SMTP**.

| Box | Value |
|---|---|
| Sender email address | the email you verified in Brevo |
| Sender name | NOVA |
| Host | smtp-relay.brevo.com |
| Port number | 587 |
| Username | the login from Brevo's SMTP tab |
| Password | the SMTP key |

Save. **Do not turn on "Confirm email" yet.**

Done on 2026-12-23. The sender is `novacoachingapp@gmail.com`, verified in Brevo. The key should be the one named **NOVA 2**, which has no end date; Brevo's **Last used on** column shows which key is in use after the first email.

## 3. The email's text

In Supabase, open **Authentication**, **Emails**, **Templates**, **Confirm signup**.

- Subject: `Confirm your email for NOVA`
- Body: the contents of `confirm-email.html` in this folder.

Done on 2026-12-23.

## 4. Turn it on, in this order

1. Done on 2026-12-23: the app change that finishes joining from the email link is live.
2. Turn on **Confirm email** in Supabase: **Authentication**, **Sign In / Providers**, **Email**.
3. Add a test client with a second email of yours, join as that client, and check the email arrives, is not in spam, and its link opens the app.
4. If it does not arrive, turn **Confirm email** off again. New clients cannot join while it is on and the emails fail. Brevo shows why under **Transactional**, **Email logs**.

Already checked on 2026-12-23: the live Site URL and the allowed return address are right, every existing login is confirmed, and **Confirm email** is still off.

## 5. Forgot password email

The sign-in page has **Forgot password?**. It works with Supabase's standard **Reset password** email, but that email's link works only in the browser where the person pressed the button. On a phone, the mail app often opens a different browser, and the home-screen app has a separate browser of its own, so the link fails there and the person is asked to get a new one.

This template's link works in any browser. In Supabase, open **Authentication**, **Emails**, **Templates**, **Reset password**.

- Subject: `Reset your NOVA password`
- Body: the contents of `reset-password.html` in this folder.

Its link starts with the **Site URL** (**Authentication**, **URL Configuration**), which must be `https://novacoachingapp.vercel.app` with no `/` at the end.

## 6. Client invite email

When a coach adds a client with an email, the box **Email the invite** sends the app link and the join code. The client's page has the same button for sending it again with a new code. The link opens the sign-in page with the code already filled in.

This email goes out from the app itself, so the app needs its own Brevo key. Until it has one, the box and the button stay hidden and coaches share the code as before.

1. In Brevo, open https://app.brevo.com/security/authorised_ips. In the row **SMTP keys**, click **Deactivate for SMTP keys**. Brevo blocks SMTP keys used from internet addresses that are not on its list. Vercel (free plan) and Supabase do not send from fixed addresses, so there is nothing to put on the list. This matters for the Supabase emails (Forgot password) too. Without the block, anyone who gets a key could send email as NOVA, so never share a key, and delete it in Brevo if it leaks.
2. In Brevo, open https://app.brevo.com/settings/keys/smtp and generate a new SMTP key named **NOVA app**, with no end date.
3. In Vercel, open the project **novacoachingapp**, then **Settings**, **Environment Variables**, and add these for **Production**:

| Name | Value |
|---|---|
| `SMTP_HOST` | `smtp-relay.brevo.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | the login from Brevo's SMTP tab |
| `SMTP_PASS` | the new key (choose the type **Secret**) |
| `MAIL_FROM` | `NOVA <novacoachingapp@gmail.com>` |
| `SITE_URL` | `https://novacoachingapp.vercel.app` |

4. Deploy the app again. Vercel gives new values only to new deployments.

With this email, **Confirm email** can stay off: the code reaches only the client's inbox, and the app checks that they join with the email the coach saved. Turning it on would send clients a second email.

Status on 2026-12-23: live, with all six settings in Vercel and Brevo's block for SMTP keys off. The first key was refused by Brevo (EAUTH in the Vercel log). The key **NOVA app 2** was accepted, saved and deployed the same day. Three real invites were delivered that evening (Brevo's log), and the first was opened and clicked. A brand-new client joining from the link has not been seen on live yet.

## Good to know

- Brevo's copy icon does nothing in Claude's browser pane, so an old text gets pasted instead. Click in the key's field and press Cmd+A, then Cmd+C. To test a key and save it in Vercel in one go, copy it and run `pbpaste | node scripts/save-brevo-key.mjs` (add `--check` to only test it).
- Brevo stops an SMTP key after 90 days without use, even one with no end date. The app's key (client invites) and the Supabase key (Forgot password) count separately. If emails stop, look at **Last used on** and the status in Brevo's key list first.
- Brevo's free plan sends 300 emails a day. Supabase allows 30 an hour once this is on.
- Without a domain of your own, Brevo changes the end of the sender's address (to `t-sender-sib.com` or `brevosend.com`) but keeps the part before the @, so clients can see it. It also warns that such emails may land in spam. Your own domain fixes both.
- To use another sender email: add it in Brevo under Senders, type in the code Brevo sends there, then change only **Sender email address** in Supabase. The key stays the same.
- The **Add coach** email uses the same Vercel settings as the client invite. It also needs a database change that is not on live yet (docs/coach-invites/plan.md).
