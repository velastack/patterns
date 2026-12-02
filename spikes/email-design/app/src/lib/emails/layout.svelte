<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getContext } from 'svelte';

	// Every email is this table: one centred column, inline styles only, since
	// Gmail drops <style> in places and Outlook ignores most of CSS.
	let { preheader = '', children }: { preheader?: string; children: Snippet } = $props();

	// Which site this email is from: set by src/lib/server/mail/render.ts.
	const { site } = getContext<{ site: { name: string; origin: string } }>('mail');
</script>

{#if preheader}
	<div data-email-hidden style="display:none;max-height:0;overflow:hidden">{preheader}</div>
{/if}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5">
	<tbody>
		<tr>
			<td align="center" style="padding:32px 16px">
				<table
					role="presentation"
					width="100%"
					cellpadding="0"
					cellspacing="0"
					style="max-width:560px;background:#ffffff;border-radius:8px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:24px;color:#18181b"
				>
					<tbody>
						<tr>
							<td style="padding:32px">
								<p style="margin:0 0 24px;font-weight:600">{site.name}</p>
								{@render children()}
							</td>
						</tr>
					</tbody>
				</table>
			</td>
		</tr>
	</tbody>
</table>
