<script setup lang="ts">
import {
	CodeIcon,
	CoffeeIcon,
	CurseForgeIcon,
	EyeOffIcon,
	GaugeIcon,
	GlobeIcon,
	HeartHandshakeIcon,
	KeyboardIcon,
	LanguagesIcon,
	LightBulbIcon,
	NewspaperIcon,
	PaintbrushIcon,
	PlugIcon,
	RefreshCwIcon,
	SearchIcon,
	Settings2Icon,
	SparklesIcon,
	ToggleRightIcon,
	UserIcon,
	Volume2Icon,
	WindowIcon,
	WrenchIcon,
	XIcon,
} from '@modrinth/assets'
import {
	commonMessages,
	commonSettingsMessages,
	defineMessage,
	defineMessages,
	injectNotificationManager,
	ProgressBar,
	TabbedModal,
	UnsavedChangesPopup,
	useVIntl,
} from '@modrinth/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { getVersion } from '@tauri-apps/api/app'
import { platform as getOsPlatform, version as getOsVersion } from '@tauri-apps/plugin-os'
import { computed, ref } from 'vue'

import { useAppSettings } from '@/composables/use-app-settings.ts'
import PrivacySettings from '@/features/settings/account/privacy-settings.vue'
import ProfileSettings from '@/features/settings/account/profile-settings.vue'
import SocialSettings from '@/features/settings/account/social-settings.vue'
import AppearanceSettings from '@/features/settings/display/appearance-settings.vue'
import BehaviorSettings from '@/features/settings/display/behavior-settings.vue'
import FeatureFlagSettings from '@/features/settings/display/feature-flag-settings.vue'
import FeaturesSettings from '@/features/settings/display/features-settings.vue'
import LanguageSettings from '@/features/settings/display/language-settings.vue'
import SoundSettings from '@/features/settings/display/SoundSettings.vue'
import JavaAndMemorySettings from '@/features/settings/instance-defaults/java-and-memory-settings/index.vue'
import LaunchHooksSettings from '@/features/settings/instance-defaults/launch-hooks-settings.vue'
import WindowSettings from '@/features/settings/instance-defaults/window-settings.vue'
import type { InstanceDefaultsTab } from '@/features/settings/settings-actions'
import SyncingSettings from '@/features/settings/syncing/syncing-settings.vue'
import AiAssistantSettings from '@/features/settings/system/ai-assistant-settings.vue'
import ChangesSettings from '@/features/settings/system/ChangesSettings.vue'
import ConnectionsSettings from '@/features/settings/system/connections-settings.vue'
import CurseforgeSettings from '@/features/settings/system/CurseforgeSettings.vue'
import HotkeysSettings from '@/features/settings/system/hotkeys-settings.vue'
// Каталог и управление плагинами — как в Noctrinth: их рантайм, их вкладка.
import PluginsSettings from '@/features/settings/system/PluginsSettings.vue'
import ResourceManagementSettings from '@/features/settings/system/resource-management-settings/index.vue'
import TroubleshootingSettings from '@/features/settings/system/troubleshooting-settings.vue'
import { appSettingsKeys, appSettingsQueryOptions, set } from '@/helpers/settings.ts'
import { injectAppUpdateDownloadProgress } from '@/providers/download-progress.ts'

import { provideAppSettingsModal, type UnsavedChangesController } from './context'

// TODO: Apply COMPONENT_STRUCTURE.md here and extract out common setting option components
const appSettings = useAppSettings()

const { formatMessage } = useVIntl()
const { handleError } = injectNotificationManager()
const queryClient = useQueryClient()

const devModeCounter = ref(0)

// Sidebar search: filters the tab list in the left bar only.
const settingsSearch = ref('')

const developerModeEnabled = defineMessage({
	id: 'app.settings.developer-mode-enabled',
	defaultMessage: 'Developer mode enabled.',
})

const tabCategories = defineMessages({
	display: {
		id: 'settings.sidebar.label.display',
		defaultMessage: 'Display',
	},
	account: {
		id: 'settings.sidebar.label.account',
		defaultMessage: 'Account',
	},
	instanceDefaults: {
		id: 'app.settings.sidebar.label.instance-defaults',
		defaultMessage: 'Instance defaults',
	},
	system: {
		id: 'app.settings.sidebar.label.system',
		defaultMessage: 'System',
	},
})

const tabs = [
	{
		name: defineMessage({
			id: 'app.settings.tabs.appearance',
			defaultMessage: 'Appearance',
		}),
		category: tabCategories.display,
		icon: PaintbrushIcon,
		content: AppearanceSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.sound',
			defaultMessage: 'Sound',
		}),
		category: tabCategories.display,
		icon: Volume2Icon,
		content: SoundSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.features',
			defaultMessage: 'Features',
		}),
		category: tabCategories.display,
		icon: LightBulbIcon,
		content: FeaturesSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.behavior',
			defaultMessage: 'Behavior',
		}),
		category: tabCategories.display,
		icon: Settings2Icon,
		content: BehaviorSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.changes',
			defaultMessage: 'Изменения',
		}),
		category: tabCategories.display,
		icon: NewspaperIcon,
		content: ChangesSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.language',
			defaultMessage: 'Language',
		}),
		category: tabCategories.display,
		icon: LanguagesIcon,
		content: LanguageSettings,
		badge: commonMessages.beta,
	},
	...(!__PORTALRINTH_ADMIN_BUILD__
		? [
				{
					name: defineMessage({
						id: 'portalrinth.admin.activation',
						defaultMessage: 'Portalrinth admin access',
					}),
					category: tabCategories.system,
					icon: CodeIcon,
					content: PortalAdminActivation,
					developerOnly: true,
				},
			]
		: []),
	{
		name: commonSettingsMessages.featureFlags,
		category: tabCategories.display,
		icon: ToggleRightIcon,
		content: FeatureFlagSettings,
		developerOnly: true,
	},
	{
		name: commonSettingsMessages.profile,
		category: tabCategories.account,
		icon: UserIcon,
		content: ProfileSettings,
	},
	{
		name: commonSettingsMessages.social,
		category: tabCategories.account,
		icon: HeartHandshakeIcon,
		content: SocialSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.privacy',
			defaultMessage: 'Privacy',
		}),
		category: tabCategories.account,
		icon: EyeOffIcon,
		content: PrivacySettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.java-and-memory',
			defaultMessage: 'Java and memory',
		}),
		category: tabCategories.instanceDefaults,
		icon: CoffeeIcon,
		content: JavaAndMemorySettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.window',
			defaultMessage: 'Window',
		}),
		category: tabCategories.instanceDefaults,
		icon: WindowIcon,
		content: WindowSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.launch-hooks',
			defaultMessage: 'Launch hooks',
		}),
		category: tabCategories.instanceDefaults,
		icon: CodeIcon,
		content: LaunchHooksSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.syncing',
			defaultMessage: 'Syncing',
		}),
		category: tabCategories.instanceDefaults,
		icon: RefreshCwIcon,
		content: SyncingSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.resources',
			defaultMessage: 'Resources',
		}),
		category: tabCategories.system,
		icon: GaugeIcon,
		content: ResourceManagementSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.troubleshooting',
			defaultMessage: 'Troubleshooting',
		}),
		category: tabCategories.system,
		icon: WrenchIcon,
		content: TroubleshootingSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.curseforge',
			defaultMessage: 'CurseForge',
		}),
		category: tabCategories.system,
		icon: CurseForgeIcon,
		content: CurseforgeSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.ai-assistant',
			defaultMessage: 'AI assistant',
		}),
		category: tabCategories.system,
		icon: SparklesIcon,
		content: AiAssistantSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.hotkeys',
			defaultMessage: 'Hotkeys',
		}),
		category: tabCategories.system,
		icon: KeyboardIcon,
		iconClass: 'portalrinth-accent-shortcuts',
		content: HotkeysSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.connections',
			defaultMessage: 'Connections',
		}),
		category: tabCategories.system,
		icon: GlobeIcon,
		content: ConnectionsSettings,
	},
	{
		name: defineMessage({
			id: 'app.settings.tabs.plugins',
			defaultMessage: 'Plugins',
		}),
		category: tabCategories.system,
		icon: PlugIcon,
		content: PluginsSettings,
	},
]

const availableTabs = computed(() =>
	tabs.filter((tab) => !tab.developerOnly || appSettings.devMode || __PORTALRINTH_ADMIN_BUILD__),
)

const modal = ref<InstanceType<typeof TabbedModal> | null>(null)
const unsavedChangesPopup = ref<{ nudge: () => void } | null>(null)
const unsavedChangesController = ref<UnsavedChangesController | null>(null)
const emptyUnsavedChangesState: Record<string, unknown> = {}
const originalUnsavedChangesState = computed(
	() => unsavedChangesController.value?.getOriginal() ?? emptyUnsavedChangesState,
)
const modifiedUnsavedChangesState = computed(
	() => unsavedChangesController.value?.getModified() ?? emptyUnsavedChangesState,
)
const savingUnsavedChanges = computed(() => unsavedChangesController.value?.isSaving() ?? false)
const hasUnsavedChanges = computed(
	() =>
		(unsavedChangesController.value?.hasChanges() ?? false) ||
		(unsavedChangesController.value?.isSaving() ?? false),
)

function canLeaveCurrentTab(): boolean {
	if (
		!unsavedChangesController.value?.hasChanges() &&
		!unsavedChangesController.value?.isSaving()
	) {
		return true
	}
	unsavedChangesPopup.value?.nudge()
	return false
}

function close(): boolean {
	return modal.value?.hide() ?? false
}

function registerUnsavedChangesController(controller: UnsavedChangesController | null): void {
	unsavedChangesController.value = controller
}

provideAppSettingsModal({
	close,
	registerUnsavedChangesController,
})

function resetUnsavedChanges(): void {
	unsavedChangesController.value?.reset()
}

function saveUnsavedChanges(): void {
	void unsavedChangesController.value?.save()
}

function show() {
	modal.value?.show()
}

function showProfile(): void {
	const profileTabIndex = availableTabs.value.findIndex((tab) => tab.content === ProfileSettings)
	if (profileTabIndex >= 0) {
		modal.value?.setTab(profileTabIndex)
	}
	modal.value?.show()
}

function showFeatureFlags(): void {
	const featureFlagsTabIndex = availableTabs.value.findIndex(
		(tab) => tab.content === FeatureFlagSettings,
	)
	if (featureFlagsTabIndex >= 0) {
		modal.value?.setTab(featureFlagsTabIndex)
	}
	modal.value?.show()
}

function showSyncedOptions(): void {
	const syncedOptionsTabIndex = availableTabs.value.findIndex(
		(tab) => tab.content === SyncingSettings,
	)
	if (syncedOptionsTabIndex >= 0) {
		modal.value?.setTab(syncedOptionsTabIndex)
	}
	modal.value?.show()
}

function showInstanceDefaults(tab: InstanceDefaultsTab): void {
	const content = {
		java: JavaAndMemorySettings,
		window: WindowSettings,
		hooks: LaunchHooksSettings,
	}[tab]
	const tabIndex = availableTabs.value.findIndex((tab) => tab.content === content)
	if (tabIndex >= 0) {
		modal.value?.setTab(tabIndex)
	}
	modal.value?.show()
}

function showCurseforge(): void {
	const tabIndex = availableTabs.value.findIndex((tab) => tab.content === CurseforgeSettings)
	if (tabIndex >= 0) {
		modal.value?.setTab(tabIndex)
	}
	modal.value?.show()
}

function showChanges(): void {
	const tabIndex = availableTabs.value.findIndex((tab) => tab.content === ChangesSettings)
	if (tabIndex >= 0) {
		modal.value?.setTab(tabIndex)
	}
	modal.value?.show()
}

defineExpose({
	show,
	showChanges,
	showProfile,
	showFeatureFlags,
	showSyncedOptions,
	showInstanceDefaults,
	showCurseforge,
})

const { progress, version: downloadingVersion } = injectAppUpdateDownloadProgress()

const { data: appInfo } = useQuery({
	queryKey: ['app-info'],
	queryFn: async () => ({
		version: await getVersion(),
		osPlatform: getOsPlatform(),
		osVersion: getOsVersion(),
	}),
	staleTime: Infinity,
})

const developerModeMutation = useMutation({
	mutationKey: appSettingsKeys.update,
	scope: { id: 'app-settings' },
	mutationFn: async (enabled: boolean) => {
		const settings = await queryClient.fetchQuery(appSettingsQueryOptions())
		const nextSettings = { ...settings, developer_mode: enabled }
		await set(nextSettings)
		return nextSettings
	},
	onMutate: () => queryClient.cancelQueries({ queryKey: appSettingsKeys.all }),
	onSuccess: (settings) => {
		const selectedTab = modal.value ? availableTabs.value[modal.value.selectedTab] : undefined

		queryClient.setQueryData(appSettingsKeys.all, settings)
		appSettings.devMode = settings.developer_mode

		if (modal.value) {
			const selectedTabIndex = selectedTab ? availableTabs.value.indexOf(selectedTab) : -1
			modal.value.setTab(selectedTabIndex >= 0 ? selectedTabIndex : 0)
		}
	},
	onError: handleError,
	onSettled: () => queryClient.invalidateQueries({ queryKey: appSettingsKeys.all }),
})

function devModeCount() {
	if (developerModeMutation.isPending.value) return
	devModeCounter.value++
	if (devModeCounter.value > 5) {
		devModeCounter.value = 0
		developerModeMutation.mutate(!appSettings.devMode)
	}
}

const messages = defineMessages({
	searchSettings: { id: 'app.settings.search', defaultMessage: 'Search settings' },
	clearSearch: { id: 'app.settings.search.clear', defaultMessage: 'Clear search' },
	downloading: {
		id: 'app.settings.downloading',
		defaultMessage: 'Downloading v{version}',
	},
	appVersion: {
		id: 'app.settings.app-version',
		defaultMessage: 'Modrinth App {version}',
	},
	macos: {
		id: 'app.settings.operating-system.macos',
		defaultMessage: 'macOS',
	},
	developerModeButtonLabel: {
		id: 'app.settings.developer-mode-button.label',
		defaultMessage: 'Toggle developer mode',
	},
})
</script>
<template>
	<TabbedModal
		ref="modal"
		:tabs="availableTabs"
		width="928px"
		max-width="928px"
		:before-hide="canLeaveCurrentTab"
		:before-tab-change="canLeaveCurrentTab"
		:filter-query="settingsSearch"
		:on-after-hide="() => (settingsSearch = '')"
		:floating-action-bar-shown="hasUnsavedChanges"
	>
		<template #sidebar-header>
			<div class="relative shrink-0">
				<SearchIcon
					class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-secondary"
				/>
				<input
					v-model="settingsSearch"
					type="text"
					spellcheck="false"
					class="w-full rounded-[14px] border-none bg-surface-4 py-2 pl-9 text-sm font-medium text-contrast placeholder:text-secondary focus:outline-none"
					:class="{ 'pr-8': settingsSearch }"
					:placeholder="formatMessage(messages.searchSettings)"
				/>
				<button
					v-if="settingsSearch"
					type="button"
					class="absolute right-1 top-1/2 flex -translate-y-1/2 cursor-pointer items-center border-0 bg-transparent p-1.5 text-secondary hover:text-contrast"
					:aria-label="formatMessage(messages.clearSearch)"
					@click="settingsSearch = ''"
				>
					<XIcon class="size-4" />
				</button>
			</div>
		</template>
		<template #title>
			<span class="text-2xl font-semibold text-contrast">
				{{ formatMessage(commonMessages.settingsLabel) }}
			</span>
		</template>
		<template #floating-action-bar>
			<UnsavedChangesPopup
				ref="unsavedChangesPopup"
				:original="originalUnsavedChangesState"
				:modified="modifiedUnsavedChangesState"
				:saving="savingUnsavedChanges"
				inline
				@reset="resetUnsavedChanges"
				@save="saveUnsavedChanges"
			/>
		</template>
		<template #footer>
			<div class="mt-auto text-secondary text-sm">
				<div class="mb-3">
					<template v-if="progress > 0 && progress < 1">
						<p class="m-0 mb-2">
							{{ formatMessage(messages.downloading, { version: downloadingVersion }) }}
						</p>
						<ProgressBar :progress="progress" />
					</template>
				</div>
				<p v-if="appSettings.devMode" class="text-brand font-semibold m-0 mb-2">
					{{ formatMessage(developerModeEnabled) }}
				</p>
				<div class="flex items-center gap-3">
					<button
						:aria-label="formatMessage(messages.developerModeButtonLabel)"
						:disabled="developerModeMutation.isPending.value"
						class="p-0 m-0 bg-transparent border-none cursor-pointer button-animation"
						:class="{
							'text-brand': appSettings.devMode,
							'text-secondary': !appSettings.devMode,
						}"
						@click="devModeCount"
					>
						<span class="portalrinth-settings-mark" aria-hidden="true" />
					</button>
					<div v-if="appInfo" class="max-w-[200px]">
						<p class="m-0">
							{{ formatMessage(messages.appVersion, { version: appInfo.version }) }}
						</p>
						<p class="m-0">
							<span v-if="appInfo.osPlatform === 'macos'">{{ formatMessage(messages.macos) }}</span>
							<span v-else class="capitalize">{{ appInfo.osPlatform }}</span>
							{{ appInfo.osVersion }}
						</p>
					</div>
				</div>
			</div>
		</template>
	</TabbedModal>
</template>

<style scoped>
/* Our mark, drawn without any colour of its own: the artwork is worn
   as a mask over the text colour, so it sits beside the version as
   quietly as the Modrinth icon it replaced - secondary in a normal
   window, brand while developer mode is on. */
.portalrinth-settings-mark {
	display: block;
	width: 1.5rem;
	height: 1.5rem;
	background-color: currentColor;
	-webkit-mask: url('@/assets/portalrinth-icon.png') center / contain no-repeat;
	mask: url('@/assets/portalrinth-icon.png') center / contain no-repeat;
}
</style>
