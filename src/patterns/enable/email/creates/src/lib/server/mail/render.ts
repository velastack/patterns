import { render as renderSvelte } from 'svelte/server';
import { convert } from 'html-to-text';
import type { Component } from 'svelte';

/** What a template reads with `getContext('mail')`. */
export interface MailContext {
	/** The site the email is from. */
	site: { name: string; origin: string };
	locale?: string;
}

/**
 * A template and its props, as the two parts of an email. This is the one
 * place that knows how a template becomes HTML: to write emails with another
 * library, change this function and nothing else. It may return a promise.
 *
 * render.test.ts says what any replacement has to keep.
 */
export function render<Props extends Record<string, any>>(
	component: Component<Props>,
	props: Props,
	context: MailContext
): { html: string; text: string } | Promise<{ html: string; text: string }> {
	const out = renderSvelte(component, { props, context: new Map([['mail', context]]) });
	// Everything Svelte leaves for hydration; Outlook's conditional comments stay.
	const body = out.body.replace(/<!--(?!\[if\b)[\s\S]*?-->/g, '');
	const html =
		`<!doctype html><html lang="${context.locale ?? 'en'}"><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width">` +
		`<meta name="color-scheme" content="light dark">${out.head}</head>` +
		`<body style="margin:0">${body}</body></html>`;
	const text = convert(body, {
		wordwrap: false,
		selectors: [
			// The preheader: a mail client shows it beside the subject, not in the body.
			{ selector: '[data-email-hidden]', format: 'skip' },
			{ selector: 'img', format: 'skip' },
			{ selector: 'a', options: { hideLinkHrefIfSameAsText: true, linkBrackets: false } }
		]
	});
	return { html, text };
}
