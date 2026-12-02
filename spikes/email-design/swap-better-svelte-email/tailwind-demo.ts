import { z } from 'zod';
import { mail } from '#lib/server/mail.js';
import TailwindDemo from '#lib/emails/tailwind-demo.svelte';

// SPIKE: a template written with better-svelte-email's components and Tailwind classes.
export const tailwindDemo = mail.defineMailer({
	name: 'tailwind-demo',
	schema: z.object({ to: z.string() }),
	prepare: async ({ input, url }) => ({ to: input.to, props: { name: '<b>Ada</b>', url: url('/x') } }),
	subject: () => 'Tailwind',
	component: TailwindDemo
});
