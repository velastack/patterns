# Spike: sending email from a VelaStack app

Throwaway code behind the email design proposal (2026-12-01). Nothing here is
wired into the registry, and none of it is meant to merge.

`app/` holds the files added to or changed in a fresh project
(`vela create`, `vela enable auth`, `vela enable teams`, later `vela enable i18n`;
vela 0.32.3, patterns 0.15.3, PocketBase 0.42.4-beta.1, Svelte 5.57):

- `src/lib/server/mail/core.ts`, `transports.ts`: what would become a package.
  Mailer definition, Svelte render, text part, the claim in `emails`, SMTP.
- `src/lib/server/mail.ts`: the project's configuration.
- `src/lib/emails/`, `src/lib/mailers/team-invite.ts`: templates and a mailer.
- `src/lib/workflows/deliver-email.ts`: the workflow `deliverLater` starts.
- the invite routes rewritten on top, with `mail.server.test.ts`.
- `data/hooks/mail.pb.js` + `src/routes/api/mail/auth`: PocketBase's
  password-reset email rendered by the app.
- `migrations/`: the `emails` collection; token, expiry and indexes on invites.

To run it again: copy `app/` over such a project,
`npm i -D nodemailer @types/nodemailer smtp-server mailparser`, declare the
seven `PB_SMTP_*` / `PB_SENDER_*` names in `src/env.ts`, then
`vela test:server`. `catcher.cjs` is a local SMTP sink on port 1025 and
`drive.mjs` posts an invite to a running `vela dev`; they were used for the
crash and retry runs.

`today.server.test.ts` records what the generated invite flow allows before
any change.

## Second pass (2026-12-02)

After review the delivery rules changed, and the code here is the second
version:

- One `emails` row per attempt, unique on `(key, attempt)`, with a lease. An
  attempt that died before the transport was called is `failed` and retried;
  one that died during the call is `unknown`.
- At-least-once by default: an `unknown` attempt is followed by another, with
  the same `Message-ID`. A mailer that sets `duplicates: 'never'` is held.
- The key is optional and made when the email is queued.
- `sites`: the origin an email is asked from picks its links and its sender.
- `prepare` gets a read-only client. The invite link is an HMAC of the
  invite's id (`APP_SECRET`), so nothing is stored or queued and every email
  for an invite carries the same link.
- The text part comes from `html-to-text`; all of Svelte's comments are
  stripped.
- Accepting an invite no longer marks the account verified.

Also needs `npm i -D html-to-text @types/html-to-text`, and `APP_SECRET` and
`MAIL_LEASE_MS` declared in `src/env.ts`. `src/lib/mailers/spike-ping.ts` and
`src/routes/api/mail/spike` exist only to drive the race, crash and site
runs; `post.sh` and `rows.mjs` are their helpers. 69 server tests passed.

Left as found:

- The subject is not translated: it lives in a `.ts` file wuchale does not read.
- The layout prints `site.name` from `src/lib/site.ts`, so an email from a
  second site still shows the first site's name in its header.
- The auth-email hook (`data/hooks/mail.pb.js`) is from the first pass and is
  no longer part of the recommended first version.
