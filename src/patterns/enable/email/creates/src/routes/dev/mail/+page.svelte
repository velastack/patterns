<!-- @wc-ignore-file -->
<script lang="ts">
	let { data } = $props();

	const mailers = $derived(data.previews.filter((preview) => preview.kind === 'mailer'));
	const auth = $derived(data.previews.filter((preview) => preview.kind === 'auth'));
</script>

<svelte:head>
	<title>Email previews</title>
</svelte:head>

<main style="max-width:40rem;margin:0 auto;padding:2rem 1rem;font-family:system-ui,sans-serif">
	<h1 style="font-size:1.5rem;font-weight:600;margin:0 0 0.5rem">Email previews</h1>
	<p style="margin:0 0 2rem;color:#71717a">
		Every mailer in <code>src/lib/mailers</code>, rendered with its <code>previews</code>. This page
		exists in development only.
	</p>

	<h2 style="font-size:1rem;font-weight:600;margin:0 0 0.5rem">Mailers</h2>
	{#if mailers.length === 0}
		<p style="margin:0 0 2rem;color:#71717a">
			None yet. Add one with <code>vela generate mailer welcome</code>.
		</p>
	{:else}
		<ul style="margin:0 0 2rem;padding:0;list-style:none">
			{#each mailers as preview (preview.id)}
				<li style="padding:0.25rem 0">
					{#if preview.samples.length > 0}
						<a href="/dev/mail/{preview.id}" style="text-decoration:underline">{preview.name}</a>
					{:else}
						{preview.name} <span style="color:#71717a">(no <code>previews</code>)</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if auth.length > 0}
		<h2 style="font-size:1rem;font-weight:600;margin:0 0 0.5rem">Sent by PocketBase</h2>
		<p style="margin:0 0 0.5rem;color:#71717a">
			From <code>src/lib/emails/auth</code>. PocketBase fills in the link or the code as it sends.
		</p>
		<ul style="margin:0;padding:0;list-style:none">
			{#each auth as preview (preview.id)}
				<li style="padding:0.25rem 0">
					<a href="/dev/mail/{preview.id}" style="text-decoration:underline">{preview.name}</a>
				</li>
			{/each}
		</ul>
	{/if}
</main>
