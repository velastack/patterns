<!-- @wc-ignore-file -->
<script lang="ts">
	let { data } = $props();

	// The address of this page with one of its choices changed.
	const link = (change: Record<string, string | undefined>) => {
		const query = new URLSearchParams();
		const choices = { preview: data.sample, locale: data.locale, part: data.part, ...change };
		for (const [key, value] of Object.entries(choices)) {
			if (value && !(key === 'part' && value === 'html')) query.set(key, value);
		}
		return `/dev/mail/${data.id}?${query}`;
	};

	const chosen = 'font-weight:600;text-decoration:none';
	const other = 'text-decoration:underline';
</script>

<svelte:head>
	<title>{data.email.subject}</title>
</svelte:head>

<main style="max-width:48rem;margin:0 auto;padding:2rem 1rem;font-family:system-ui,sans-serif">
	<p style="margin:0 0 1rem"><a href="/dev/mail" style={other}>Email previews</a></p>
	<h1 style="font-size:1.25rem;font-weight:600;margin:0 0 0.25rem">{data.email.subject}</h1>
	<p style="margin:0 0 1rem;color:#71717a">
		{#if data.kind === 'auth'}
			{data.name}: PocketBase sends this one. It fills in the link or the code, puts the body in a
			page of its own and writes the text version itself.
		{:else}
			{data.name}, from <code>src/lib/mailers</code>
		{/if}
	</p>

	<p style="margin:0 0 1rem;display:flex;flex-wrap:wrap;gap:1rem">
		{#if data.samples.length > 1}
			<span>
				{#each data.samples as sample (sample)}
					<a href={link({ preview: sample })} style={sample === data.sample ? chosen : other}>
						{sample}
					</a>{' '}
				{/each}
			</span>
		{/if}
		{#if data.kind === 'mailer' && data.locales.length > 1}
			<span>
				{#each data.locales as locale (locale)}
					<a href={link({ locale })} style={locale === data.locale ? chosen : other}>
						{locale}
					</a>{' '}
				{/each}
			</span>
		{/if}
		<span>
			<a href={link({ part: 'html' })} style={data.part === 'html' ? chosen : other}>HTML</a>
			<a href={link({ part: 'text' })} style={data.part === 'text' ? chosen : other}>Text</a>
		</span>
	</p>

	{#if data.part === 'text'}
		<pre
			style="margin:0;padding:1rem;border:1px solid #e4e4e7;border-radius:0.5rem;white-space:pre-wrap;font-size:0.875rem">{data
				.email.text}</pre>
	{:else}
		<iframe
			title={data.email.subject}
			srcdoc={data.email.html}
			sandbox=""
			style="width:100%;height:36rem;border:1px solid #e4e4e7;border-radius:0.5rem;background:#ffffff"
		></iframe>
	{/if}
</main>
