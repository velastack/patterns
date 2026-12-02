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

## Third pass (2026-12-02): the files a pattern would generate

The runtime is no longer one file standing in for a package. It is split into
the files `enable/email` would write into a project, each one a seam:

- `src/lib/server/mail.ts`: the wiring. Sites, transport, secret, locale.
- `src/lib/server/mail/mailer.ts`: `defineMailer`, `deliver`, `deliverLater`.
- `src/lib/server/mail/deliver.ts`: the delivery rules, with no dependency on
  PocketBase, SMTP or Svelte. `deliver.test.ts` runs them against fakes.
- `src/lib/server/mail/log.ts`: the attempts, in PocketBase.
- `src/lib/server/mail/render.ts`: a template to HTML and text. `render.test.ts`
  holds the promises a replacement has to keep.
- `src/lib/server/mail/transport.ts`: `smtp` and `capture`.

`src/lib/mailers/welcome.ts`, `src/lib/emails/welcome.svelte` and
`welcome.server.test.ts` are what `vela generate mailer welcome` would write.

`swap-better-svelte-email/` is the renderer seam used: its `render.ts` in place
of the project's, `better-svelte-email` installed, and
`ssr: { noExternal: ['@better-svelte-email/server', '@better-svelte-email/components'] }`
in `vite.config.ts`. With only that, all 72 server tests passed (run with
`SWAPPED=1` to include the Tailwind one) and Tailwind classes came out inline.

With the default renderer: 12 unit tests and 71 server tests pass, and
`vela build` succeeds.

## Fourth pass (2026-12-02): no app secret

The invite link no longer needs `APP_SECRET`. `team_invites` has a hidden
`secret` field that PocketBase fills in on create (`autogeneratePattern`,
40 characters), the way it keeps a `tokenKey` on every auth record. The mailer
reads it with the superuser client; no API response carries it. `mail.sign`
and `mail.verify` are gone from the runtime. 71 server tests and 12 unit tests
pass.

## Fifth pass (2026-12-02): auth emails with no hook

`src/lib/server/mail/auth.ts` renders the auth templates in
`src/lib/emails/auth/` once, with PocketBase's own placeholders
(`{APP_URL}`, `{TOKEN}`) where the links go, and saves the result as the
users collection's email templates. `src/hooks.server.ts` calls it when the
server starts. Nothing runs when PocketBase sends: it has the finished HTML.
The hook and the render endpoint from the first pass are removed.

Run in dev against the SMTP sink: PocketBase sent the reset email from the
Svelte template (`auth-reset.png`), and wrote the change as a migration.
Only reset and verification are done; the other three follow the same shape.

Left as found:

- The subject is not translated: it lives in a `.ts` file wuchale does not read.
- The layout prints `site.name` from `src/lib/site.ts`, so an email from a
  second site still shows the first site's name in its header.
