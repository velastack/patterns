<script lang="ts">
	import Layout from './layout.svelte';
	import Button from './button.svelte';

	let { name, url }: { name: string; url: string } = $props();
</script>

<Layout preheader="Welcome">
	<p style="margin:0 0 16px">Hello{name ? ` ${name}` : ''},</p>
	<p style="margin:0 0 16px">Write what this email says here.</p>
	<Button href={url}>Open the app</Button>
</Layout>
