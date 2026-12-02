# Mailers

Each file here is one email the app sends. Add one with:

```bash
vela generate mailer welcome
```

That writes the mailer (`welcome.ts`), its template
(`src/lib/emails/welcome.svelte`) and a test (`welcome.server.test.ts`).

## A mailer

```ts
export const welcome = mail.defineMailer({
	name: 'welcome',
	schema: z.object({ userId: z.string() }),
	async prepare({ input, db, url }) {
		const user = await db.collection('users').getOne(input.userId).catch(() => null);
		if (!user?.email) return null;
		return { to: user.email, props: { name: user.name ?? '', url: url('/') } };
	},
	subject: () => 'Welcome',
	component: Welcome,
	previews: { default: { name: 'Ada', url: 'https://example.com/' } }
});
```

- `schema` is what a call passes, and all that is queued. Pass ids, never
  records or secrets: the email is loaded when it is sent.
- `prepare` runs when the email is sent, with a client that can read every
  collection and change none. Return `{ to, props }`, or `null` to send
  nothing (the record is gone, the user has no address).
- `subject` and `component` only turn props into words.
- `previews` are sample props. Open `/dev/mail` while `vela dev` runs.

## Sending

```ts
// From a form action: queued, and tried again until the mail server takes it.
await welcome.deliverLater({ userId: user.id }, { origin: url.origin });

// From a webhook that may arrive twice: the second call starts nothing.
await receipt.deliverLater({ orderId }, { key: `receipt:${event.id}` });

// When the request needs the outcome. Throws if the mail server refuses.
const { status } = await welcome.deliver({ userId: user.id });
```

`deliverLater` starts a run of the `deliver-email` workflow
(`src/lib/workflows/deliver-email.ts`). The run is the record of the email:
its status, its attempts and its error are under Workflows in the PocketBase
dashboard. Delivery is at least once: if the server stops while the mail
server is taking a message, the message is sent again, with the same
`Message-ID`.

`origin` picks the site the email is from, which decides its links and its
sender. Sites are listed in `src/lib/server/mail.ts`; an origin that is not
listed there gets the first one, so a link never points where a request's
headers say.

## Language

`prepare` may return a `locale` next to `to` and `props`; the subject and the
template are rendered in it. Pass the language in the input when the caller
knows it:

```ts
schema: z.object({ userId: z.string(), locale: z.string().optional() }),
// ...
return { to: user.email, locale: input.locale, props };
```

This does something once the project has `vela enable i18n`.

## Templates

A template is a Svelte component in `src/lib/emails`. Use `layout.svelte` and
`button.svelte`, and inline `style` attributes: mail clients ignore most
stylesheets. Every `{value}` is escaped. The text version is made from the
HTML. A template reads the site it is sent from with `getContext('mail')`.

## What is sent, and when

- Under `vela test:server` nothing is sent, whatever `.env` holds. Each email
  is kept as a file, and `emails()` and `waitForEmail()` in `test/mail.ts`
  read them.
- In development nothing is sent until `PB_SMTP_HOST` is set
  (`vela enable email`). The email is printed where `vela dev` runs and kept
  in `data/mail` for a week.
- Deployed, email goes out through the SMTP settings on the target:
  `vela enable email -t production`.
