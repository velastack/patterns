<!-- @wc-ignore-file -->
<!--
	PocketBase holds one version of this email for everyone, so it is written
	in one language: change the text here. `vela enable i18n` leaves it alone.
-->
<script lang="ts">
	import Layout from '../layout.svelte';

	// PocketBase sends this one when one-time codes are turned on for the users
	// collection, and fills in the code.
	let { code }: { code: string } = $props();
</script>

<Layout preheader="Your sign-in code">
	<p style="margin:0 0 16px">Your sign-in code is:</p>
	<p style="margin:0 0 16px;font-size:28px;line-height:36px;font-weight:700;letter-spacing:4px">
		{code}
	</p>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If you did not try to sign in, you can ignore this email.
	</p>
</Layout>
