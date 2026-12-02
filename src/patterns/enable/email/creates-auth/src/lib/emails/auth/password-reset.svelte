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
	let { resetUrl }: { resetUrl: string } = $props();
</script>

<Layout preheader="Reset your password">
	<p style="margin:0 0 16px">Someone asked to reset the password for your account.</p>
	<Button href={resetUrl}>Choose a new password</Button>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If that was not you, ignore this email and your password stays as it is.
	</p>
</Layout>
