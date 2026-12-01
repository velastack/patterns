<script lang="ts">
	import Layout from './layout.svelte';
	import Button from './button.svelte';

	let { name, resetUrl }: { name: string; resetUrl: string } = $props();
</script>

<Layout preheader="Reset your password">
	<p style="margin:0 0 16px">Hello{name ? ` ${name}` : ''},</p>
	<p style="margin:0 0 16px">Someone asked to reset the password for your account.</p>
	<Button href={resetUrl}>Choose a new password</Button>
	<p style="margin:0;color:#71717a;font-size:14px;line-height:20px">
		If that was not you, ignore this email and your password stays as it is.
	</p>
</Layout>
