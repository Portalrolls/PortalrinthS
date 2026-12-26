<script setup lang="ts">
import { CompassIcon, SearchIcon } from '@modrinth/assets'
import {
	alternateSearchLayout,
	Button,
	defineMessages,
	Input,
	Toggle,
	useVIntl,
} from '@modrinth/ui'
import Fuse from 'fuse.js'
import { computed, ref, watch } from 'vue'

import {
	DEFAULT_FEATURE_FLAGS,
	type FeatureFlag,
	useAppSettings,
} from '@/composables/use-app-settings.ts'
import { useInteractiveGuide } from '@/features/guides/use-interactive-guide'
import { get as getSettings, set as setSettings } from '@/helpers/settings.ts'

import PortalrinthSplashCubeSettings from './PortalrinthSplashCubeSettings.vue'

const { formatMessage } = useVIntl()

const messages = defineMessages({
	searchPlaceholder: {
		id: 'app.settings.feature-flags.search.placeholder',
		defaultMessage: 'Search flags...',
	},
	openGuides: {
		id: 'app.settings.feature-flags.open-guides',
		defaultMessage: 'Show guide',
	},
	openGuidesDescription: {
		id: 'app.settings.feature-flags.open-guides.description',
		defaultMessage:
			'Walk through the launcher once more: how to install a modpack, a mod, and what everything around here does.',
	},
})

const appSettings = useAppSettings()
const { openHub: openGuideHub } = useInteractiveGuide()

const settings = ref(await getSettings())
const searchQuery = ref('')
const allFlags = computed(() => Object.keys(DEFAULT_FEATURE_FLAGS) as FeatureFlag[])

const fuse = computed(
	() =>
		new Fuse(allFlags.value, {
			threshold: 0.4,
		}),
)

const filteredFlags = computed(() => {
	if (!searchQuery.value.trim()) {
		return allFlags.value
	}
	const query = searchQuery.value.trim()
	const alternate = alternateSearchLayout(query)
	return [
		...new Set(
			[query, ...(alternate ? [alternate] : [])].flatMap((text) =>
				fuse.value.search(text).map(({ item }) => item),
			),
		),
	]
})

function setFeatureFlag(key: FeatureFlag, value: boolean) {
	appSettings.featureFlags[key] = value
	settings.value.feature_flags[key] = value
}

watch(
	settings,
	async () => {
		await setSettings(settings.value)
	},
	{ deep: true },
)
</script>
<template>
	<div class="flex flex-col gap-2.5">
		<PortalrinthSplashCubeSettings />
		<div class="flex items-center justify-between gap-4 rounded-xl bg-surface-3 p-4">
			<div>
				<h2 class="m-0 text-lg font-semibold text-contrast">
					{{ formatMessage(messages.openGuides) }}
				</h2>
				<p class="m-0 text-sm text-secondary">
					{{ formatMessage(messages.openGuidesDescription) }}
				</p>
			</div>
			<Button type="colored" color="brand" @click="openGuideHub()">
				<CompassIcon aria-hidden="true" />
				{{ formatMessage(messages.openGuides) }}
			</Button>
		</div>
		<Input
			v-model="searchQuery"
			type="search"
			:icon="SearchIcon"
			:placeholder="formatMessage(messages.searchPlaceholder)"
			wrapper-class="w-full"
		/>
		<div v-for="option in filteredFlags" :key="option" class="flex items-center justify-between">
			<div>
				<h2 class="m-0 text-lg font-semibold text-contrast capitalize">
					{{ option.replaceAll('_', ' ') }}
				</h2>
			</div>
			<div class="flex items-center gap-2">
				<Button
					type="quiet"
					:disabled="appSettings.getFeatureFlag(option) === DEFAULT_FEATURE_FLAGS[option]"
					@click="setFeatureFlag(option, DEFAULT_FEATURE_FLAGS[option])"
				>
					Reset to default
				</Button>
				<Toggle
					id="advanced-rendering"
					:model-value="appSettings.getFeatureFlag(option)"
					@update:model-value="() => setFeatureFlag(option, !appSettings.getFeatureFlag(option))"
				/>
			</div>
		</div>
		<p v-if="filteredFlags.length === 0" class="text-center text-secondary">
			No flags found matching "{{ searchQuery }}"
		</p>
	</div>
</template>
