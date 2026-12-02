import { Renderer, toPlainText } from '@better-svelte-email/server';
import type { Component } from 'svelte';

// SPIKE: the same seam, with better-svelte-email behind it. Nothing else in
// the project changed for this.
const renderer = new Renderer();

export async function render<Props extends Record<string, any>>(
	component: Component<Props>,
	props: Props,
	context: { site: { name: string; origin: string }; locale?: string }
): Promise<{ html: string; text: string }> {
	const html = await renderer.render(component, { props, context: new Map([['mail', context]]) });
	return { html, text: toPlainText(html) };
}
