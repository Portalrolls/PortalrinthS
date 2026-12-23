<script setup lang="ts">
import { defineMessages, useVIntl } from '@modrinth/ui'
import { ref } from 'vue'

import {
	activateAdminKey,
	adminActivationBusy,
	adminActivationError,
	adminSectionsEnabled,
} from '@/helpers/portal-admin-activation'

const { formatMessage } = useVIntl()
const key = ref('')

const messages = defineMessages({
	title: { id: 'app.admin-access.title', defaultMessage: 'Portalrinth admin access' },
	description: {
		id: 'app.admin-access.description',
		defaultMessage:
			'One-time key activation for this installation. The key is checked by the Portalrinth server.',
	},
	active: {
		id: 'app.admin-access.active',
		defaultMessage: 'Admin access is active on this device.',
	},
	placeholder: { id: 'app.admin-access.key.placeholder', defaultMessage: 'PortalR…' },
	activate: { id: 'app.admin-access.activate', defaultMessage: 'Activate' },
	checking: { id: 'app.admin-access.checking', defaultMessage: 'Checking…' },
	errorNetwork: {
		id: 'app.admin-access.error.network',
		defaultMessage:
			'Could not connect to the activation server. Check your internet connection and try again.',
	},
	errorInvalid: {
		id: 'app.admin-access.error.invalid',
		defaultMessage: 'This key is invalid. Check that it was entered correctly.',
	},
	errorUsed: {
		id: 'app.admin-access.error.used',
		defaultMessage: 'This key has already been used on another installation.',
	},
	errorGeneric: {
		id: 'app.admin-access.error.generic',
		defaultMessage: 'Activation failed. Please try again later.',
	},
})

const errorMessage = () => {
	switch (adminActivationError.value) {
		case 'network':
			return messages.errorNetwork
		case 'invalid':
			return messages.errorInvalid
		case 'used':
			return messages.errorUsed
		default:
			return adminActivationError.value ? messages.errorGeneric : null
	}
}

async function activate() {
	if (await activateAdminKey(key.value)) key.value = ''
}
</script>

<template>
	<section class="flex flex-col gap-3">
		<div>
			<h2 class="m-0 text-lg font-semibold text-contrast">{{ formatMessage(messages.title) }}</h2>
			<p class="mt-1 text-sm text-secondary">{{ formatMessage(messages.description) }}</p>
		</div>
		<p v-if="adminSectionsEnabled" class="text-sm text-brand">
			{{ formatMessage(messages.active) }}
		</p>
		<template v-else>
			<input
				v-model="key"
				type="password"
				autocomplete="off"
				spellcheck="false"
				:placeholder="formatMessage(messages.placeholder)"
				class="w-full rounded-lg border border-button-border bg-bg p-3 text-contrast"
			/>
			<button
				type="button"
				:disabled="adminActivationBusy || !key.trim()"
				@click="activate"
				class="w-fit rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50"
			>
				{{ formatMessage(adminActivationBusy ? messages.checking : messages.activate) }}
			</button>
			<p v-if="errorMessage()" class="text-sm text-red">{{ formatMessage(errorMessage()!) }}</p>
		</template>
	</section>
</template>
