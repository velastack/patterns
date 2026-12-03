<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { site } from '#lib/site.js';

	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';

	let { data } = $props();
</script>

<div class="flex flex-col flex-1 items-center justify-center gap-6 p-6 md:p-10">
	<div class="flex w-full max-w-sm flex-col gap-6">
		<a href="/" class="flex items-center gap-2 self-center font-medium">
			<div
				class="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md"
			>
				<img src={favicon} alt="logo" class="size-4" />
			</div>
			{site.name}
		</a>

		<div class="flex flex-col gap-6">
			<Card.Root>
				{#if data.state === 'ok'}
					<Card.Header class="text-center">
						<Card.Title class="text-xl">
							{data.invite.teamName} invited you to join their team
						</Card.Title>
						<Card.Description>Accept the invite to join the team</Card.Description>
					</Card.Header>
					<Card.Content>
						<form method="POST">
							<div class="grid gap-6">
								<div class="grid gap-2">
									<Button type="submit" class="w-full">Accept Invite</Button>
								</div>
							</div>
						</form>
					</Card.Content>
				{:else if data.state === 'ok_other_address'}
					<Card.Header class="text-center">
						<Card.Title class="text-xl">
							Join {data.invite.teamName} as {data.signedInAs}?
						</Card.Title>
						<Card.Description>
							The invitation was sent to {data.invite.email}, and you are signed in as
							{data.signedInAs}. Accepting adds this account to the team.
						</Card.Description>
					</Card.Header>
					<Card.Content>
						<form method="POST">
							<Button type="submit" class="w-full">Join as {data.signedInAs}</Button>
						</form>
					</Card.Content>
				{:else if data.state === 'expired'}
					<Card.Header class="text-center">
						<Card.Title class="text-xl">This invitation has expired</Card.Title>
						<Card.Description>
							Ask someone at {data.invite.teamName} to invite you again.
						</Card.Description>
					</Card.Header>
				{:else if data.state === 'unverified'}
					<Card.Header class="text-center">
						<Card.Title class="text-xl">Verify your email address first</Card.Title>
						<Card.Description>
							This invitation to {data.invite.teamName} is for {data.invite.email}. Open the link in
							the email it was sent with, or verify that address on your account.
						</Card.Description>
					</Card.Header>
					<Card.Content>
						<Button href="/settings" variant="outline" class="w-full">Open your settings</Button>
					</Card.Content>
				{:else}
					<Card.Header class="text-center">
						<Card.Title class="text-xl">This invitation is for another address</Card.Title>
						<Card.Description>
							It is for {data.invite.email}. Sign in with that address, or ask to be invited again
							at the one you use here.
						</Card.Description>
					</Card.Header>
				{/if}
			</Card.Root>
		</div>
	</div>
</div>
