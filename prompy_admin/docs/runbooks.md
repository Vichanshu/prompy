# Admin website runbooks

Steps for the owner. None of them needs a secret to be pasted into chat, a pull request or
`context/`. Type secrets only into the place named in the step (Vercel settings, the Neon SQL editor,
your own terminal). Where a step says "owner connection", that is the Neon owner connection string,
which only you hold. The website itself never has it.

Names used below: **main app** is the `prompy` Vercel project, **admin site** is the `prompy_admin`
Vercel project, **role** is the database login `prompy_admin_site`.

## 1. Set up the first superadmin

1. In `prompy/`, give your own Prompy account the superadmin role (this is the only way to get it):
   `npm run auth:set-role -- <your account email> superadmin`
2. In `prompy_admin/`, with the owner connection and the admin site's public address:
   `BOOTSTRAP_DATABASE_URL="<owner connection>" ADMIN_URL="https://<admin domain>" npm run admin:bootstrap -- <your account email>`
3. Open the single-use link it prints (valid 24 hours), choose a password (12+ characters), then sign in.
   You get an emailed 6-digit code each time; the password alone never opens a session.
4. Run the same command again to get back in if the superadmin is ever locked out.

The script writes only the admin login rows, never the main app's tables.

## 2. Invite staff

Only the superadmin can do this. Open **Staff**, enter the person's Prompy account email and the role
(`reviewer` or `admin`), and confirm with a fresh emailed code. The person gets an email with a link that
works once for 24 hours; they choose a password and sign in with an emailed code. To send a new link, use
**Send new invite** on the Staff page. To take access away, use **Switch off** (keeps the login, blocks
sign-in and signs the person out) or **Remove** (takes away the staff role and switches the login off).

## 3. Rotate a secret

Rotate on a schedule you choose, and at once after anyone with access leaves or a laptop is lost.

### `ADMIN_AUTH_SECRET` (signs the admin site's cookies)
1. Generate 32+ random characters: `openssl rand -base64 32`.
2. In Vercel, admin site, Settings, Environment Variables: replace it for Production (and a different
   value for Preview). Redeploy the admin site.
3. Effect: every staff member is signed out and must sign in again. This is also the quickest way to end
   every session (see 4).

### `SEARCH_ADMIN_SECRET` (the admin site runs the search queue on the main app)
1. Generate a new value (32+ characters, different from `CRON_SECRET`).
2. Set the **same** value in the main app and the admin site (Production), then redeploy both. Until both
   are redeployed, "Run the queue now" on the admin site fails with a plain message; the daily job is not
   affected because it uses `CRON_SECRET`.
3. Check: the admin site's Search page, "Run the queue now".

### The role's database password
1. In the Neon console, SQL editor, as the owner, run
   `ALTER ROLE prompy_admin_site LOGIN PASSWORD '<a long random password>';`
   (type the new password into the editor yourself).
2. Build the new connection string (role name, new password, the same pooled host) and set it as
   `DATABASE_URL` in the admin site's Vercel settings. Redeploy the admin site.
3. Check: sign in, open **Overview**. Until step 2 is done the admin site cannot reach the database.
4. Never put the string in `context/`, a pull request or a chat. Never use the role's connection string in
   the main app.

### Other keys the admin site uses
`RESEND_API_KEY` (email): create a new key in Resend, set it in Vercel, redeploy, delete the old key.
The owner connection string: reset the owner password in Neon, then update the main app's `DATABASE_URL`
and `DIRECT_URL` and your local `.env.local` files, and redeploy.

## 4. Sign everyone out (revoke all staff sessions)

Pick the smallest tool that works:
- One person: **Staff** (superadmin) or **Security** (admins, for reviewers) has **Sign out everywhere**
  for that person. It needs a fresh code and is audited. Changing a staff member's role or banning their
  Prompy account in the main app also signs them out (a database trigger deletes their sessions).
- Everyone at once, fastest: rotate `ADMIN_AUTH_SECRET` (section 3). Every cookie stops working.
- Everyone at once, in the database: with the owner connection, `DELETE FROM "admin_session";`
  then look at **Audit log**, sign-in events, to see who comes back.

## 5. Restore from Neon

Neon keeps history for a limited time, and a backup branch is made before each production migration
(name starts `backup-before-`).
1. Stop writes you can: tell staff to stop, and if the damage is ongoing rotate `ADMIN_AUTH_SECRET`.
2. In the Neon console, create a branch from `production` **at a time before the problem** (point-in-time)
   or open the newest `backup-before-` branch. Do not delete or overwrite anything yet.
3. Compare the branch with production for the rows you care about (read only).
4. Copy the missing rows back, or if the whole database must roll back, use Neon's **Restore** on the
   `production` branch to that time. Restoring discards everything written after that time, for the main
   site as well, so say so to users first. Neon keeps a copy of the pre-restore state as a branch.
5. After a restore, run `npm run db:migrate:status` in `prompy/` (the same as `npx prisma migrate status`; it only
   reads) to see which migrations the restored database has. Then, as a separate step, re-apply any
   that are missing with `npm run db:migrate:deploy`.
6. Neon's free plan allows 10 branches; delete old backups only after the new state is confirmed.
7. Record what happened in `context/chat.md` (no secrets).

## 6. A staff account is compromised

Treat a stolen mailbox or password as a stolen staff account.
1. **Cut access first.** Superadmin: **Staff**, **Switch off** the login, then **Sign out everywhere**.
   If the superadmin themself is compromised, rotate `ADMIN_AUTH_SECRET` at once, then act on the rest.
2. **Block the Prompy account** if it is stolen too (ban it in the main app or remove the staff role),
   and have the person reset the password of their mailbox and Prompy account.
3. **See what they did.** **Audit log** (filter by their name) and **Security** (recent changes, sign-in
   events, new-address sign-ins). Bans, takedowns, deletes and revokes are all listed with who and when.
4. **Undo.** Restore taken-down prompts, unban wrongly banned people, re-index. Entitlement revokes can
   be re-granted only by the owner in the main app.
5. **Rotate** anything they could have read or any secret on their machine: section 3. Staff never see
   secrets in the admin site, so this is only needed if they also have Vercel, Neon or GitHub access.
6. **Bring them back** with a new invite once the person and their mailbox are safe. Delete nothing in
   the audit log; it is append-only on purpose.
7. Write a short note in `context/chat.md` (no secrets, no personal emails).

## 7. Checks to run on a new deploy

- `npm run check:headers -- https://<admin domain>` in `prompy_admin/`: headers, CSP and robots.
- Sign in with an emailed code, open **Overview** and **Audit log**.
- `npm audit --omit=dev` in both apps shows 0 vulnerabilities.
