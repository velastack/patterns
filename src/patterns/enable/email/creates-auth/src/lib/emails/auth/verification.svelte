<!-- @wc-ignore-file -->
<!--
	PocketBase holds one version of this email for everyone, so it is written
	in one language: change the text here. `vela enable i18n` leaves it alone.
-->
<script lang="ts">
	import Layout from '../layout.svelte';
	import Button from '../button.svelte';

	// PocketBase sends this one. It fills in the link when it does, so the
	// template can show the link and nothing else that differs per person.
	let { verifyUrl }: { verifyUrl: string } = $props();
</script>

<Layout preheader="Confirm your email address">
	<p style="margin:0 0 16px">
		Confirm that this is your email address to finish setting up your account.
	</p>
	<Button href={verifyUrl}>Confirm email address</Button>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If you did not create an account, you can ignore this email.
	</p>
</Layout>
