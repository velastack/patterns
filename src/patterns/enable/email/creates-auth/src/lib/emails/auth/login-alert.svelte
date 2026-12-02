<script lang="ts">
	import Layout from '../layout.svelte';

	// PocketBase sends this one after a sign-in from somewhere new, and fills
	// in where from.
	let { info }: { info: string } = $props();
</script>

<Layout preheader="A new sign-in to your account">
	<p style="margin:0 0 16px">Your account was just signed in to from a new location:</p>
	<p style="margin:0 0 16px;font-weight:600">{info}</p>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If this was you, there is nothing to do. If it was not, change your password now.
	</p>
</Layout>
