# Spike: the email pattern for Vela apps

Throwaway code behind the email design proposal (2026-12-01 and 02). Nothing
here is wired into the registry, and none of it is meant to merge. It went
through several passes; this is the last one, and the history has the rest.

`app/` holds the files added to or changed in a fresh project
(`vela create`, `vela enable auth`, `vela enable teams`, `vela enable i18n`;
vela 0.32.3, patterns 0.15.3, PocketBase 0.42.4-beta.1, Svelte 5.57). They are
laid out as `enable/email` would generate them:

- `src/lib/server/mail.ts`: the wiring. Sites, transport, language.
- `src/lib/server/mail/mailer.ts`: `defineMailer`, `deliver`, `deliverLater`, `render`.
- `src/lib/server/mail/render.ts`: a template to HTML and text. `render.test.ts`
  holds the promises a replacement has to keep.
- `src/lib/server/mail/transport.ts`: `smtp`, and `capture`, which writes each
  unsent email to a file.
- `src/lib/server/mail/auth.ts`: renders the five auth templates in
  `src/lib/emails/auth/` with PocketBase's placeholders and saves them as the
  users collection's email templates. `src/hooks.server.ts` calls it at start.
- `src/lib/workflows/deliver-email.ts`: what `deliverLater` starts.
- `test/mail.ts`: `emails()` and `waitForEmail()`, reading the captured files.
- `src/lib/mailers/welcome.ts`, `src/lib/emails/welcome.svelte`,
  `welcome.server.test.ts`: what `vela generate mailer welcome` would write.
- The invite: `src/lib/mailers/team-invite.ts`, the routes under
  `src/routes/(app)`, `mail.server.test.ts`, and the `migrations/`.

There is no `emails` collection and no app secret. The workflow run is the
delivery record; the invite link's secret is a hidden field PocketBase fills in.

With this: 72 server tests and 3 unit tests pass, and `vela build` succeeds.

To run it again: copy `app/` over such a project,
`npm i -D nodemailer @types/nodemailer html-to-text @types/html-to-text`,
declare `PB_SMTP_HOST`, `PB_SMTP_PORT`, `PB_SMTP_TLS`, `PB_SMTP_USERNAME`,
`PB_SMTP_PASSWORD`, `PB_SENDER_ADDRESS`, `PB_SENDER_NAME` and `VELA_DATA_DIR`
in `src/env.ts`, then `vela test:server`. If the shell presets
`POCKETBASE_SUPERUSER_EMAIL`, unset it first: it overrides the project's `.env`.

Also here:

- `swap-better-svelte-email/`: the renderer seam used. Its `render.ts` in place
  of the project's, `better-svelte-email` installed, and
  `ssr: { noExternal: ['@better-svelte-email/server', '@better-svelte-email/components'] }`
  in `vite.config.ts`.
- `today.server.test.ts`: what the generated invite flow allows before any change.
- `catcher.cjs`, `drive.mjs`: a local SMTP sink on port 1025 and a script that
  posts an invite or requests a password reset against a running `vela dev`.
- `auth-reset.png`, `invite-preview.png`: how two of the emails look.

Left as found:

- The subject is not translated: it lives in a `.ts` file wuchale does not read.
- `src/routes/api/mail/spike` and `spike-ping.ts` exist only to drive the tests.
- `src/routes/api/mail/preview` is the data behind a preview page, not the page.
