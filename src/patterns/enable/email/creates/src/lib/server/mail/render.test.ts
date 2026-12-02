import { describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import Layout from '#lib/emails/layout.svelte';
import Button from '#lib/emails/button.svelte';
import { render } from './render';

// What every email relies on, whatever its template says. If you change
// render.ts to use another library, these are the promises to keep; rewrite
// the rest of this file to suit the library.
describe('render', () => {
	const context = { site: { name: 'Acme', origin: 'https://example.com' }, locale: 'en' };
	const words = (html: string) => createRawSnippet(() => ({ render: () => html }));

	it('treats a value as text, never as markup', async () => {
		const hostile = '<img src=x onerror=alert(1)>';
		const { html, text } = await render(
			Layout,
			{ children: words('<p>Hello</p>') },
			{ ...context, site: { ...context.site, name: hostile } }
		);
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;img');
		expect(text).toContain(hostile);
	});

	it('gives both parts, with the link in each', async () => {
		const href = 'https://example.com/dashboard?a=1&b=2';
		const { html, text } = await render(
			Button,
			{ href, children: words('<span>Open</span>') },
			context
		);
		expect(html).toContain('href="https://example.com/dashboard?a=1&amp;b=2"');
		expect(text).toContain('Open');
		expect(text).toContain(href);
		expect(text).not.toMatch(/<\/?[a-z]/);
	});

	it('keeps the preheader out of the text part', async () => {
		const { html, text } = await render(
			Layout,
			{ preheader: 'Shown beside the subject', children: words('<p>Hello</p>') },
			context
		);
		expect(html).toContain('Shown beside the subject');
		expect(text).not.toContain('Shown beside the subject');
		expect(text).toContain('Hello');
	});

	it('is a whole page, with none of the comments Svelte leaves behind', async () => {
		const { html } = await render(Layout, { children: words('<p>Hello</p>') }, context);
		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain('<html lang="en">');
		expect(html).not.toContain('<!--');
	});
});
