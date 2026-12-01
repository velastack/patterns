<script lang="ts">
	import Layout from './layout.svelte';
	import Button from './button.svelte';

	let {
		teamName,
		inviterName,
		acceptUrl,
		expiresInDays
	}: { teamName: string; inviterName: string; acceptUrl: string; expiresInDays: number } = $props();
</script>

<Layout preheader="{inviterName} invited you to join {teamName}">
	<p style="margin:0 0 16px">
		{inviterName} invited you to join the team <strong>{teamName}</strong>.
	</p>
	<Button href={acceptUrl}>Accept invitation</Button>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		The invitation expires in {expiresInDays} days. If you were not expecting it, you can ignore this
		email.
	</p>
</Layout>
