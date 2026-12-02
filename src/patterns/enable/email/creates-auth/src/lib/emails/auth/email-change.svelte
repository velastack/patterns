<!-- @wc-ignore-file -->
<!--
	PocketBase holds one version of this email for everyone, so it is written
	in one language: change the text here. `vela enable i18n` leaves it alone.
-->
<script lang="ts">
	import Layout from '../layout.svelte';
	import Button from '../button.svelte';

	// PocketBase sends this one, to the new address, and fills in the link.
	let { confirmUrl }: { confirmUrl: string } = $props();
</script>

<Layout preheader="Confirm your new email address">
	<p style="margin:0 0 16px">Confirm that you want to use this address for your account.</p>
	<Button href={confirmUrl}>Confirm new email address</Button>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If you did not ask for this change, you can ignore this email.
	</p>
</Layout>
