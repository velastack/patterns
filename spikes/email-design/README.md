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

Known rough edges, left as found:

- `core.ts` strips Svelte's hydration comments with a pattern that misses the
  numbered ones (`<!--[0-->`). They are harmless in a mail client.
- A row left `sending` by a crash stays `sending`; it should be marked
  `unknown` when the next attempt finds it.
- The subject is not translated: it lives in a `.ts` file wuchale does not read.
