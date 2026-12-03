<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { goto } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { teamInviteSchema } from '#lib/schemas/teamInvite.js';
	import * as Form from '#lib/components/ui/form/index.js';

	let { data } = $props();

	const form = superForm(
		untrack(() => data.form),
		{
			validators: zod4Client(teamInviteSchema)
		}
	);

	const { form: formData } = form;

	const handleOpenChange = (open: boolean) => {
		if (!open) {
			goto(`/teams/${data.team.id}`, { reset: false });
		}
	};
</script>

<Dialog.Root open onOpenChange={handleOpenChange}>
	<Dialog.Content>
		<form method="POST">
			<Dialog.Header class="mb-4">
				<Dialog.Title>Invite to Team</Dialog.Title>
			</Dialog.Header>
			<Form.Field {form} name="email">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Email</Form.Label>
						<Input {...props} type="email" bind:value={$formData.email} />
					{/snippet}
				</Form.Control>
				<Form.Description>
					{#if data.sends}
						We email this address a link to join. It works for {data.days} days.
					{:else}
						Email is not set up, so nothing is sent. You get a link to share, and it works for a
						verified account with this address.
					{/if}
				</Form.Description>
				<Form.FieldErrors class="contents text-destructive" />
			</Form.Field>
			<Dialog.Footer class="mt-4">
				<Form.Button>{data.sends ? 'Send invitation' : 'Create invitation'}</Form.Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
