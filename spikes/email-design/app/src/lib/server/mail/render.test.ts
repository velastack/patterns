import { describe, expect, it } from 'vitest';
import Welcome from '#lib/emails/welcome.svelte';
import { render } from './render';

// What every email relies on, whatever the template says. If you change
// render.ts to use another library, these are the promises to keep.
describe('render', () => {
	const context = { site: { name: 'Acme', origin: 'https://example.com' }, locale: 'en' };

	it('treats a value as text, never as markup', async () => {
		const { html, text } = await render(Welcome, { name: '<img src=x onerror=alert(1)>', url: 'https://example.com/a?b=1&c=2' }, context);
		expect(html).not.toContain('<img');
		expect(html).toContain('&lt;img');
		expect(text).toContain('<img src=x onerror=alert(1)>');
	});

	it('gives both parts, with the link in each', async () => {
		const { html, text } = await render(Welcome, { name: 'Ada', url: 'https://example.com/dashboard' }, context);
		expect(html).toContain('href="https://example.com/dashboard"');
		expect(text).toContain('https://example.com/dashboard');
		expect(text).not.toMatch(/<\/?[a-z]/);
	});

	it('leaves none of Svelte\'s comments behind', async () => {
		const { html } = await render(Welcome, { name: 'Ada', url: 'https://example.com' }, context);
		expect(html).not.toContain('<!--');
		expect(html.startsWith('<!doctype html>')).toBe(true);
	});
});
