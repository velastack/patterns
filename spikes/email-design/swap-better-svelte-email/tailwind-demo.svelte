<script lang="ts">
	import { Html, Head, Body, Container, Text, Button } from '@better-svelte-email/components';

	let { name, url }: { name: string; url: string } = $props();
</script>

<Html>
	<Head />
	<Body class="bg-zinc-100">
		<Container class="mx-auto max-w-[560px] rounded-lg bg-white p-8">
			<Text class="text-base text-zinc-900">Hello {name},</Text>
			<Button href={url} class="rounded-md bg-zinc-900 px-5 py-3 font-semibold text-white">Open</Button>
		</Container>
	</Body>
</Html>
