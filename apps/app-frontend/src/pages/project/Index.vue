<template>
	<div v-if="data">
		<Teleport to="#sidebar-teleport-target">
			<ProjectExtrasSidebar
				:project-id="data.id"
				:project-title="data.title"
				:project-slug="data.slug"
				:project-type="data.project_type"
				:authors="projectAuthorNames"
				:has-versions="versions.length > 0"
				:has-links="hasProjectLinks"
				:has-tags="hasProjectTags"
				:source-url="data.source_url"
				:discord-url="data.discord_url"
				@open-graph="openDependencyGraph"
			>
				<template #compatibility>
					<ProjectSidebarCompatibility
						v-if="!isServerProject"
						:project="data"
						:tags="{ loaders: allLoaders, gameVersions: allGameVersions }"
						:project-v3="projectV3"
					/>
					<ProjectSidebarServerInfo
						v-if="isServerProject"
						:project-v3="projectV3"
						:tags="{ loaders: allLoaders, gameVersions: allGameVersions }"
						:required-content="serverRequiredContent"
						:recommended-version="serverRecommendedVersion"
						:supported-versions="serverSupportedVersions"
						:loaders="serverModpackLoaders"
						:ping="serverPing"
						:status-online="serverStatusOnline"
					/>
				</template>
				<template #links>
					<ProjectSidebarLinks link-target="_blank" :project="data" :project-v3="projectV3" />
				</template>
				<template #tags>
					<ProjectSidebarTags :project="data" />
				</template>
				<template #creators>
					<ProjectSidebarCreators
						:organization="organization"
						:members="members"
						:org-link="(slug) => `/organization/${slug}`"
						:user-link="(username) => `/user/${encodeURIComponent(username)}`"
						:user-link-target="null"
					/>
					<ProjectMoreFromCreator
						:project-id="data.id"
						:organization="organization"
						:owner="members.find((member) => member.is_owner)?.user ?? null"
					/>
				</template>
				<template #details>
					<ProjectSidebarDetails
						:project="data"
						:has-versions="versions.length > 0"
						:link-target="`_blank`"
						:hide-license="isServerProject"
						:show-followers="isServerProject"
					/>
				</template>
			</ProjectExtrasSidebar>
		</Teleport>
		<div class="flex flex-col gap-4 px-6 pb-6 pt-5">
			<div
				v-if="projectInstallContext"
				class="browse-install-header sticky top-0 z-20 -mx-6 -mt-5 rounded-tl-[--radius-xl] border-0 border-b border-solid bg-surface-1 pl-3 pr-[2.5rem] py-4 border-surface-5"
			>
				<BrowseInstallHeader :install-context="projectInstallContext" />
			</div>
			<InstanceIndicator v-if="instance && !projectInstallContext" :instance="instance" />
			<template v-if="data">
				<Teleport
					v-if="appSettings.featureFlags.project_background"
					to="#background-teleport-target"
				>
					<ProjectBackgroundGradient :project="data" />
				</Teleport>
				<ProjectPageHeader
					v-else
					:project="data"
					:project-v3="projectV3"
					:show-status-badge="data.status !== 'approved'"
					@contextmenu.prevent.stop="handleRightClick"
					@category="(category) => router.push(`${projectSearchUrl}?f=categories:${category}`)"
				>
					<template #actions>
						<template v-if="isServerProject">
							<Button
								v-if="serverPlaying"
								type="colored"
								color="red"
								size="xl"
								native-type="button"
								@click="handleStopServer"
							>
								<StopCircleIcon />
								{{ formatMessage(commonMessages.stopButton) }}
							</Button>
							<Button
								v-else
								type="colored"
								color="brand"
								size="xl"
								native-type="button"
								:disabled="serverInstallLoading"
								@click="handleClickPlay"
							>
								<PlayIcon />
								{{
									serverInstallLoading
										? formatMessage(commonMessages.installingLabel)
										: formatMessage(commonMessages.playButton)
								}}
							</Button>
							<IconButton
								v-tooltip="formatMessage(commonMessages.addServerToInstanceButton)"
								size="xl"
								:label="formatMessage(commonMessages.addServerToInstanceButton)"
								native-type="button"
								@click="handleAddServerToInstance"
							>
								<PlusIcon />
							</IconButton>
							<TeleportOverflowMenu
								type="quiet"
								size="xl"
								:label="formatMessage(messages.moreOptions)"
								:options="serverProjectHeaderMoreActions"
							>
								<MoreVerticalIcon />
							</TeleportOverflowMenu>
						</template>
						<template v-else>
							<Transition name="install-remove-slide">
								<Button
									v-if="removeRevealed && installButtonInstalled && !serverProjectInstallContext"
									type="colored"
									color="red"
									size="xl"
									native-type="button"
									:disabled="removingProject"
									@click="removeFromInstance"
								>
									<SpinnerIcon v-if="removingProject" class="animate-spin" />
									<TrashIcon v-else />
									{{ formatMessage(messages.removeFromInstance) }}
								</Button>
							</Transition>
							<InstallProgressPopover :active="installing">
								<Button
									v-if="showSwitchVersion && onVersionsPage"
									v-tooltip="formatMessage(messages.alreadyInstalled)"
									size="xl"
									native-type="button"
									disabled
								>
									<CheckIcon />
									{{ formatMessage(commonMessages.installedLabel) }}
								</Button>
								<Button
									v-else-if="showSwitchVersion"
									size="xl"
									native-type="button"
									@click="goToVersions"
								>
									<SwapIcon />
									{{ formatMessage(messages.switchVersion) }}
								</Button>
								<Button
									v-else
									v-tooltip="
										installButtonInstalled && !serverProjectInstallContext
											? formatMessage(messages.installedHint)
											: installButtonInstalled
												? formatMessage(messages.alreadyInstalled)
												: undefined
									"
									type="colored"
									color="brand"
									size="xl"
									native-type="button"
									:disabled="
										installButtonLoading || (installButtonInstalled && serverProjectInstallContext)
									"
									:class="
										installButtonInstalled && !serverProjectInstallContext ? 'installed-quiet' : ''
									"
									@click="handleInstallClick"
								>
									<component :is="installButtonIcon" :class="installButtonIconClass" />
									{{
										installButtonInstalled
											? formatMessage(commonMessages.installedLabel)
											: installButtonValidating
												? formatMessage(commonMessages.validatingLabel)
												: installButtonLoading
													? formatMessage(commonMessages.installingLabel)
													: serverProjectSelected
														? formatMessage(commonMessages.selectedLabel)
														: formatMessage(commonMessages.installButton)
									}}
								</Button>
							</InstallProgressPopover>
							<IconButton
								v-tooltip="
									formatMessage(
										!currentUserId
											? messages.signInToFollow
											: isFollowing
												? commonMessages.unfollowButton
												: commonMessages.followButton,
									)
								"
								type="quiet"
								size="xl"
								:label="formatMessage(commonMessages.followButton)"
								:disabled="!currentUserId || followLoading"
								@click="toggleFollow"
							>
								<HeartIcon :class="{ 'text-brand fill-current': isFollowing }" aria-hidden="true" />
							</IconButton>
							<SaveToCollectionButton v-if="currentUserId" :project-id="data.id" />
							<TeleportOverflowMenu
								type="quiet"
								size="xl"
								:label="formatMessage(messages.moreOptions)"
								:options="projectHeaderMoreActions"
							>
								<MoreVerticalIcon />
							</TeleportOverflowMenu>
						</template>
					</template>
				</ProjectPageHeader>
				<div class="flex flex-wrap items-center justify-between gap-3">
					<NavTabs
						:links="[
							{
								label: formatMessage(messages.descriptionTab),
								href: projectDescriptionHref,
							},
							{
								label: formatMessage(messages.versionsTab),
								href: versionsHref,
								subpages: ['version'],
								shown: projectV3?.minecraft_server == null,
							},
							{
								label: formatMessage(messages.galleryTab),
								href: projectGalleryHref,
								shown: data.gallery.length > 0,
							},
						]"
					/>
					<div id="project-tabs-actions" class="flex items-center empty:hidden" />
				</div>
				<RouterView
					v-if="route.path.startsWith('/project')"
					:project="data"
					:versions="versions"
					:members="members"
					:instance="instance"
					:install="install"
					:installed="installed"
					:installing="installing"
					:installed-version="installedVersion"
				/>
			</template>
			<template v-else>{{ formatMessage(messages.loadError) }}</template>
		</div>
		<SelectedProjectsFloatingBar
			v-if="projectInstallContext"
			:install-context="projectInstallContext"
		/>
		<ContextMenu ref="options" :label="formatMessage(messages.projectActionsLabel)">
			<template #open_link="{ option }">
				<GlobeIcon /> {{ option.label }} <ExternalIcon />
			</template>
		</ContextMenu>
		<DependencyGraphModal
			v-if="!isServerProject && data.versions?.length"
			ref="dependencyGraphModal"
			:project-id="data.id"
			:project-name="data.title"
			:project-icon="data.icon_url"
		/>
		<CreationFlowModal
			v-if="serverInstallContent.isServerContext.value && data?.project_type === 'modpack'"
			ref="serverSetupModalRef"
			:type="
				serverInstallContent.serverFlowFrom.value === 'reset-server'
					? 'reset-server'
					: 'server-onboarding'
			"
			:available-loaders="['vanilla', 'fabric', 'neoforge', 'forge', 'quilt', 'paper', 'purpur']"
			:show-snapshot-toggle="true"
			:on-back="serverInstallContent.onServerFlowBack"
			:search-modpacks="serverInstallContent.searchServerModpacks"
			:get-project-versions="serverInstallContent.getServerProjectVersions"
			:get-loader-manifest="getLoaderManifest"
			@hide="() => {}"
			@browse-modpacks="() => {}"
			@create="serverInstallContent.handleServerModpackFlowCreate"
		/>
	</div>
	<div v-else class="project-load-failed">
		<div class="project-load-failed__card">
			<h2>{{ formatMessage(messages.loadErrorTitle) }}</h2>
			<p>{{ formatMessage(messages.loadError) }}</p>
			<Button :disabled="retryingLoad" @click="retryLoad">
				<SpinnerIcon v-if="retryingLoad" class="animate-spin" />
				<UpdatedIcon v-else />
				{{ formatMessage(messages.retryLoad) }}
			</Button>
		</div>
	</div>
</template>

<script setup>
import {
	CheckIcon,
	ClipboardCopyIcon,
	DownloadIcon,
	ExternalIcon,
	GlobeIcon,
	HeartIcon,
	ListTreeIcon,
	MoreVerticalIcon,
	PlayIcon,
	PlusIcon,
	ReportIcon,
	ShareIcon,
	SpinnerIcon,
	StopCircleIcon,
	TrashIcon,
	UpdatedIcon,
} from '@modrinth/assets'
import {
	BrowseInstallHeader,
	Button,
	commonMessages,
	ContextMenu,
	CreationFlowModal,
	defineMessages,
	getTargetInstallPreferences,
	IconButton,
	injectNotificationManager,
	NavTabs,
	ProjectBackgroundGradient,
	ProjectPageHeader,
	ProjectSidebarCompatibility,
	ProjectSidebarCreators,
	ProjectSidebarDetails,
	ProjectSidebarLinks,
	ProjectSidebarServerInfo,
	ProjectSidebarTags,
	requestInstall,
	SelectedProjectsFloatingBar,
	TeleportOverflowMenu,
	useVIntl,
} from '@modrinth/ui'
import { useQueryClient } from '@tanstack/vue-query'
import { openUrl } from '@tauri-apps/plugin-opener'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { computed, defineAsyncComponent, provide, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { SwapIcon } from '@/assets/icons/index.js'
import InstallProgressPopover from '@/components/ui/InstallProgressPopover.vue'
import InstanceIndicator from '@/components/ui/InstanceIndicator.vue'
import { openResourceShare } from '@/components/ui/messenger/ui-bus'
import ProjectMoreFromCreator from '@/components/ui/ProjectMoreFromCreator.vue'
import SaveToCollectionButton from '@/components/ui/SaveToCollectionButton.vue'
import {
	fetchCachedServerStatus,
	getFreshCachedServerStatus,
} from '@/composables/instances/use-server-status-query'
import { useAppEvent } from '@/composables/use-app-event'
import { useAppSettings } from '@/composables/use-app-settings.ts'
import ProjectExtrasSidebar from '@/features/projects/extras/ProjectExtrasSidebar.vue'
import { dependencyGraphOpenerKey } from '@/features/projects/graph-opener'
import {
	get_organization,
	get_project,
	get_project_v3,
	get_project_versions,
	get_team,
	get_version,
	get_version_many,
} from '@/helpers/cache.js'
import {
	get as getInstance,
	get_content_items,
	get_projects as getInstanceProjects,
	getInstanceIconUrl,
	kill,
	list as listInstances,
	remove_project,
} from '@/helpers/instance'
import { get_loader_versions as getLoaderManifest } from '@/helpers/metadata'
import { followProject, isFollowingProject, unfollowProject } from '@/helpers/modrinth-api'
import { get as getCreds } from '@/helpers/mr_auth.ts'
import { adminSectionsEnabled } from '@/helpers/portal-admin-activation'
import { get_by_instance_id } from '@/helpers/process'
import { get_categories, get_game_versions, get_loaders } from '@/helpers/tags'
import { getServerAddress } from '@/helpers/worlds'
import { injectContentInstall } from '@/providers/content-install'
import { injectServerInstall } from '@/providers/server-install'
import { createServerInstallContent } from '@/providers/setup/server-install-content'
import { provideBreadcrumbParent, useBreadcrumb } from '@/shared/breadcrumbs'

dayjs.extend(relativeTime)

const { handleError, addNotification } = injectNotificationManager()
const { install: installVersion } = injectContentInstall()
const route = useRoute()
const router = useRouter()
const displayedProjectRoute = shallowRef(router.currentRoute.value)
watch(
	() => router.currentRoute.value,
	(nextRoute) => {
		if (nextRoute.path.startsWith('/project/')) {
			displayedProjectRoute.value = nextRoute
		}
	},
	{ immediate: true },
)
const projectBreadcrumbTo = computed(() => {
	const currentRoute = displayedProjectRoute.value
	if (currentRoute.name === 'Version') {
		return {
			name: 'Versions',
			params: { id: currentRoute.params.id },
			query: currentRoute.query,
		}
	}

	return currentRoute.fullPath
})
const queryClient = useQueryClient()
const appSettings = useAppSettings()
const { formatMessage } = useVIntl()

const DependencyGraphModal = defineAsyncComponent(
	() => import('@/features/projects/DependencyGraphModal.vue'),
)

const messages = defineMessages({
	moreOptions: { id: 'app.project.more-options', defaultMessage: 'More options' },
	dependencyGraph: {
		id: 'app.dependency-graph.title',
		defaultMessage: 'Dependency graph',
	},
	signInToFollow: { id: 'app.project.sign-in-to-follow', defaultMessage: 'Sign in to follow' },
	projectActionsLabel: { id: 'app.project.actions.label', defaultMessage: 'Project actions' },
	descriptionTab: { id: 'app.project.tab.description', defaultMessage: 'Description' },
	versionsTab: { id: 'app.project.tab.versions', defaultMessage: 'Versions' },
	galleryTab: { id: 'app.project.tab.gallery', defaultMessage: 'Gallery' },
	loadError: {
		id: 'app.project.load-error',
		defaultMessage: 'Project data could not be loaded.',
	},
	loadErrorTitle: {
		id: 'app.project.load-error.title',
		defaultMessage: 'Project page is unavailable',
	},
	retryLoad: { id: 'app.project.load-error.retry', defaultMessage: 'Try again' },
	comingSoon: { id: 'app.project.coming-soon', defaultMessage: 'Coming soon' },
	backToBrowse: {
		id: 'app.project.install-context.back-to-browse',
		defaultMessage: 'Back to discover',
	},
	backToInstance: {
		id: 'app.project.install-context.back-to-instance',
		defaultMessage: 'Back to instance',
	},
	alreadyInstalled: {
		id: 'app.project.install-button.already-installed',
		defaultMessage: 'This project is already installed',
	},
	installedHint: {
		id: 'app.project.install-button.installed-hint',
		defaultMessage: 'Нажмите, чтобы удалить из сборки',
	},
	removeFromInstance: {
		id: 'app.project.remove-from-instance',
		defaultMessage: 'Удалить',
	},
	removedFromInstance: {
		id: 'app.project.removed-from-instance',
		defaultMessage: 'Удалено из сборки',
	},
	switchVersion: {
		id: 'app.project.install-button.switch-version',
		defaultMessage: 'Switch version',
	},
	linkCopied: {
		id: 'app.project.copy-link.copied',
		defaultMessage: 'Link copied to clipboard',
	},
})

const { installingServerProjects, playServerProject, showAddServerToInstanceModal } =
	injectServerInstall()
const installing = ref(false)
const data = shallowRef(null)

function getProjectBreadcrumbSummary(projectId) {
	const identifier = Array.isArray(projectId) ? projectId[0] : projectId
	if (typeof identifier !== 'string' || !identifier) return undefined

	return queryClient.getQueryData(['projects', 'summary', identifier])
}

function getProjectBreadcrumbLabel(projectId) {
	const summary = getProjectBreadcrumbSummary(projectId)
	return summary?.name ?? summary?.title ?? formatMessage(commonMessages.loadingLabel)
}

const projectBreadcrumbLabel = ref(getProjectBreadcrumbLabel(route.params.id))
const projectBreadcrumb = useBreadcrumb({
	slot: 'project',
	id: () => `project:${String(displayedProjectRoute.value.params.id ?? '')}`,
	label: projectBreadcrumbLabel,
	visual: () => {
		const identifier = String(displayedProjectRoute.value.params.id ?? '')
		const loadedProject =
			data.value?.id === identifier || data.value?.slug === identifier ? data.value : undefined
		const project = loadedProject ?? getProjectBreadcrumbSummary(identifier)
		return {
			type: 'image',
			src: project?.icon_url,
			alt: projectBreadcrumbLabel.value,
			tintBy: identifier,
		}
	},
	to: projectBreadcrumbTo,
})
provideBreadcrumbParent(projectBreadcrumb)

const versions = shallowRef([])
const dependencyGraphModal = ref()
const projectAuthorNames = computed(() => {
	const names = new Set()
	if (organization.value?.name) names.add(organization.value.name)
	if (organization.value?.slug) names.add(organization.value.slug)
	for (const member of members.value ?? []) {
		if (member?.user?.username) names.add(member.user.username)
	}
	for (const member of organization.value?.members ?? []) {
		if (member?.user?.username) names.add(member.user.username)
	}
	return [...names]
})
const hasProjectLinks = computed(
	() =>
		!!(
			data.value?.issues_url ||
			data.value?.source_url ||
			data.value?.wiki_url ||
			data.value?.discord_url ||
			data.value?.site_url ||
			projectV3.value?.link_urls?.site?.url ||
			projectV3.value?.link_urls?.store?.url ||
			data.value?.donation_urls?.length
		),
)
const hasProjectTags = computed(
	() =>
		!!((data.value?.categories?.length ?? 0) + (data.value?.additional_categories?.length ?? 0)),
)

function openDependencyGraph(event) {
	dependencyGraphModal.value?.show(event)
}
provide(dependencyGraphOpenerKey, openDependencyGraph)
const members = shallowRef([])
const categories = shallowRef([])
const organization = shallowRef(null)
const instance = ref(null)
const instanceProjects = ref(null)

const installed = ref(false)
const installedVersion = ref(null)
const isServerProject = ref(false)
const isFollowing = ref(false)
const followLoading = ref(false)
const currentUserId = ref(null)

async function refreshFollowState() {
	try {
		const creds = await getCreds()
		if (!creds || !data.value?.id) {
			isFollowing.value = false
			currentUserId.value = null
			return
		}
		currentUserId.value = creds.user_id
		isFollowing.value = await isFollowingProject(creds.user_id, data.value.id)
	} catch {
		isFollowing.value = false
	}
}

async function toggleFollow() {
	if (!data.value?.id || followLoading.value) return
	followLoading.value = true
	const wasFollowing = isFollowing.value
	try {
		if (wasFollowing) {
			await unfollowProject(data.value.id)
			isFollowing.value = false
			data.value = {
				...data.value,
				followers: Math.max(0, (data.value.followers ?? 0) - 1),
			}
		} else {
			await followProject(data.value.id)
			isFollowing.value = true
			data.value = {
				...data.value,
				followers: (data.value.followers ?? 0) + 1,
			}
		}
	} catch (e) {
		handleError(e)
	} finally {
		followLoading.value = false
	}
}
const projectV3 = shallowRef(null)
const serverRequiredContent = shallowRef(null)
const serverRecommendedVersion = shallowRef(null)
const serverSupportedVersions = shallowRef([])
const serverModpackLoaders = shallowRef([])
const serverPing = ref(undefined)
const serverStatusOnline = ref(false)
const serverInstancePath = ref(null)
const serverPlaying = ref(false)
const serverSetupModalRef = ref(null)
const serverInstallContent = createServerInstallContent({ serverSetupModalRef })

serverInstallContent.watchServerContextChanges()
await serverInstallContent.initServerContext()

const instanceFilters = computed(() => {
	if (!instance.value) {
		return {}
	}

	const loaders = []
	if (data.value.project_type === 'mod') {
		if (instance.value.loader !== 'vanilla') {
			loaders.push(instance.value.loader)
		}
		if (instance.value.loader === 'vanilla' || data.value.loaders.includes('datapack')) {
			loaders.push('datapack')
		}
	}

	return { l: loaders, g: instance.value.game_version }
})

function buildProjectHref(path, extraQuery = {}) {
	const params = new URLSearchParams()
	for (const [key, val] of Object.entries({ ...route.query, ...extraQuery })) {
		if (Array.isArray(val)) {
			for (const v of val) params.append(key, v)
		} else if (val) {
			params.append(key, String(val))
		}
	}
	const qs = params.toString()
	return qs ? `${path}?${qs}` : path
}

function buildBrowseHref(path) {
	const params = new URLSearchParams()
	for (const [key, val] of Object.entries(route.query)) {
		if (key === 'b') continue
		if (Array.isArray(val)) {
			for (const v of val) params.append(key, v)
		} else if (val) {
			params.append(key, String(val))
		}
	}
	const qs = params.toString()
	return qs ? `${path}?${qs}` : path
}

const projectDescriptionHref = computed(() => buildProjectHref(`/project/${route.params.id}`))
const versionsHref = computed(() =>
	buildProjectHref(`/project/${route.params.id}/versions`, instanceFilters.value),
)
const projectGalleryHref = computed(() => buildProjectHref(`/project/${route.params.id}/gallery`))

const projectBrowseBackUrl = computed(() => {
	const browsePath = route.query.b
	if (typeof browsePath === 'string' && browsePath.startsWith('/browse/')) return browsePath
	const instanceId = route.query.i
	if (typeof instanceId === 'string' && instanceId) {
		return `/instance/${encodeURIComponent(instanceId)}`
	}
	const type = data.value?.project_type ? `${data.value.project_type}` : 'mod'
	return buildBrowseHref(`/browse/${type}`)
})
const projectBackLabel = computed(() =>
	typeof route.query.i === 'string' && typeof route.query.b !== 'string'
		? formatMessage(messages.backToInstance)
		: formatMessage(messages.backToBrowse),
)

const projectInstallContext = computed(() => {
	const serverData = serverInstallContent.serverContextServerData.value
	if (serverData) {
		return {
			name: serverData.name,
			loader: serverData.loader ?? '',
			gameVersion: serverData.mc_version ?? '',
			serverId: serverInstallContent.serverIdQuery.value,
			upstream: serverData.upstream,
			iconSrc: null,
			isMedal: serverData.is_medal,
			backUrl: projectBrowseBackUrl.value,
			backLabel: projectBackLabel.value,
			heading: serverInstallContent.serverBrowseHeading.value,
			queuedCount: serverInstallContent.queuedServerInstallCount.value,
			selectedProjects: serverInstallContent.selectedServerInstallProjects.value,
			isInstallingSelected: serverInstallContent.isInstallingQueuedServerInstalls.value,
			installProgress: serverInstallContent.queuedInstallProgress.value,
			clearQueued: serverInstallContent.clearQueuedServerInstalls,
			clearSelected: serverInstallContent.clearQueuedServerInstalls,
			discardSelectedAndBack: serverInstallContent.discardQueuedServerInstallsAndBack,
			installSelected: serverInstallContent.installQueuedServerInstallsAndBack,
		}
	}

	if (instance.value) {
		return {
			name: instance.value.name,
			loader: instance.value.loader,
			gameVersion: instance.value.game_version,
			iconSrc: getInstanceIconUrl(instance.value.icon_path),
			backUrl: projectBrowseBackUrl.value,
			backLabel: projectBackLabel.value,
			heading: formatMessage(commonMessages.installingContentLabel),
		}
	}

	return null
})

const serverProjectInstallContext = computed(
	() =>
		!!serverInstallContent.serverContextServerData.value &&
		['modpack', 'mod', 'plugin', 'datapack'].includes(data.value?.project_type),
)
const serverProjectSelected = computed(
	() => !!data.value && serverInstallContent.queuedServerInstallProjectIds.value.has(data.value.id),
)
const serverProjectInstalled = computed(
	() =>
		!!data.value &&
		(serverInstallContent.serverContentProjectIds.value.has(data.value.id) ||
			serverInstallContent.serverContextServerData.value?.upstream?.project_id === data.value.id),
)
const installButtonLoading = computed(
	() => installing.value || serverInstallContent.isInstallingQueuedServerInstalls.value,
)
const installButtonValidating = computed(
	() =>
		serverProjectInstallContext.value &&
		installing.value &&
		data.value?.project_type !== 'modpack' &&
		!serverInstallContent.isInstallingQueuedServerInstalls.value,
)
const installButtonInstalled = computed(() =>
	serverProjectInstallContext.value ? serverProjectInstalled.value : installed.value,
)
const installButtonDisabled = computed(
	() => installButtonInstalled.value || installButtonLoading.value,
)
const serverInstallLoading = computed(
	() => !!data.value && installingServerProjects.value.includes(data.value.id),
)
const installButtonIcon = computed(() => {
	if (installButtonLoading.value && !installButtonInstalled.value) return SpinnerIcon
	if (!installButtonInstalled.value && !serverProjectSelected.value) return DownloadIcon
	return CheckIcon
})
const installButtonIconClass = computed(() =>
	installButtonLoading.value && !installButtonInstalled.value ? 'animate-spin' : undefined,
)
const serverProjectHeaderMoreActions = computed(() => [
	{
		id: 'copy-link',
		label: formatMessage(commonMessages.copyLinkButton),
		icon: ClipboardCopyIcon,
		action: copyProjectLink,
	},
	{
		id: 'open-in-browser',
		label: formatMessage(commonMessages.openInModrinthButton),
		icon: ExternalIcon,
		action: openProjectInBrowser,
	},
	{
		type: 'divider',
	},
	{
		id: 'report',
		label: formatMessage(commonMessages.reportButton),
		icon: ReportIcon,
		tone: 'red',
		action: reportProject,
	},
])
const projectHeaderMoreActions = computed(() => [
	...(!isServerProject.value && data.value?.versions?.length
		? [
				{
					id: 'dependency-graph',
					label: formatMessage(messages.dependencyGraph),
					icon: ListTreeIcon,
					action: (event) => openDependencyGraph(event),
				},
			]
		: []),
	...(adminSectionsEnabled.value
		? [
				{
					id: 'share-in-messenger',
					label: 'Поделиться в MC',
					icon: ShareIcon,
					action: () => {
						if (!adminSectionsEnabled.value || !projectPageUrl.value || !data.value) return
						const url = projectPageUrl.value
						const title = data.value.title
						void router.push('/messenger').then(() => openResourceShare(url, title))
					},
				},
			]
		: []),
	{
		id: 'copy-link',
		label: formatMessage(commonMessages.copyLinkButton),
		icon: ClipboardCopyIcon,
		action: copyProjectLink,
	},
	{
		id: 'open-in-browser',
		label: formatMessage(commonMessages.openInModrinthButton),
		icon: ExternalIcon,
		action: openProjectInBrowser,
	},
	{
		type: 'divider',
	},
	{
		id: 'report',
		label: formatMessage(commonMessages.reportButton),
		icon: ReportIcon,
		tone: 'red',
		action: reportProject,
	},
])
const projectSearchUrl = computed(
	() => `/browse/${isServerProject.value ? 'server' : data.value?.project_type}`,
)

const showSwitchVersion = computed(() => !!instance.value && installed.value)
const onVersionsPage = computed(() => route.name === 'Versions')

function goToVersions() {
	router.push(versionsHref.value)
}

const [allLoaders, allGameVersions] = await Promise.all([
	get_loaders().catch(handleError).then(ref),
	get_game_versions().catch(handleError).then(ref),
])

async function handleClickPlay() {
	if (!isServerProject.value) return
	await playServerProject(data.value.id).catch(handleError)
	await updateServerPlayState()
}

async function updateServerPlayState() {
	if (!isServerProject.value || !data.value) return
	const packs = await listInstances()
	const inst = packs.find((p) => p.link?.project_id === data.value.id)
	if (inst) {
		serverInstancePath.value = inst.id
		const processes = await get_by_instance_id(inst.id).catch(() => [])
		serverPlaying.value = Array.isArray(processes) && processes.length > 0
	} else {
		serverInstancePath.value = null
		serverPlaying.value = false
	}
}

async function handleStopServer() {
	if (!serverInstancePath.value) return
	await kill(serverInstancePath.value).catch(() => {})
	serverPlaying.value = false
}

function handleAddServerToInstance() {
	const address = getServerAddress(projectV3.value?.minecraft_java_server)
	if (!address || !data.value) return
	showAddServerToInstanceModal(data.value.title, address)
}

const projectPageUrl = computed(() => {
	if (!data.value) return null
	const type = isServerProject.value ? 'project' : data.value.project_type
	return `https://modrinth.com/${type}/${data.value.slug}`
})

function openProjectInBrowser() {
	if (!projectPageUrl.value) return
	void openUrl(projectPageUrl.value)
}

async function copyProjectLink() {
	if (!projectPageUrl.value) return
	try {
		await navigator.clipboard.writeText(projectPageUrl.value)
		addNotification({
			title: formatMessage(messages.linkCopied),
			text: projectPageUrl.value,
			type: 'success',
		})
	} catch (e) {
		handleError(e)
	}
}

function reportProject() {
	if (!data.value) return
	void openUrl(`https://modrinth.com/report?item=project&itemID=${data.value.id}`)
}

async function fetchProjectData() {
	const requestedId = String(route.params.id ?? '')
	projectBreadcrumbLabel.value = getProjectBreadcrumbLabel(requestedId)
	const [project, projectV3Result] = await Promise.all([
		get_project(requestedId, 'must_revalidate').catch(handleError),
		get_project_v3(requestedId, 'must_revalidate').catch(handleError),
	])
	if (String(route.params.id ?? '') !== requestedId) {
		return
	}

	projectV3.value = projectV3Result

	if (!project) {
		handleError('Error loading project')
		return
	}

	data.value = project
	projectBreadcrumbLabel.value = project.title
	;[versions.value, members.value, categories.value, instance.value, instanceProjects.value] =
		await Promise.all([
			get_version_many(project.versions ?? [], 'must_revalidate').catch(handleError),
			project.team ? get_team(project.team).catch(() => []) : Promise.resolve([]),
			get_categories().catch(handleError),
			route.query.i ? getInstance(route.query.i).catch(handleError) : Promise.resolve(),
			route.query.i ? getInstanceProjects(route.query.i).catch(handleError) : Promise.resolve(),
		])
	if (String(route.params.id ?? '') !== requestedId) {
		return
	}
	if (!Array.isArray(versions.value) || (!versions.value.length && project.versions?.length)) {
		versions.value = await get_project_versions(project.id, 'must_revalidate').catch(() => [])
		if (String(route.params.id ?? '') !== requestedId) {
			return
		}
	}
	// Last resort before an empty versions table: the whole-ids request can
	// come back short or empty for projects with many versions (a long
	// `ids` list may be dropped along the way), and then "Change version"
	// reads as "No data available" although every version is right there.
	// The ids are re-asked in small batches, which always fits.
	if (
		(!Array.isArray(versions.value) || !versions.value.length) &&
		Array.isArray(project.versions) &&
		project.versions.length
	) {
		const chunked = []
		for (let i = 0; i < project.versions.length; i += 50) {
			const part = await get_version_many(
				project.versions.slice(i, i + 50),
				'must_revalidate',
			).catch(() => [])
			if (Array.isArray(part)) chunked.push(...part)
		}
		if (String(route.params.id ?? '') !== requestedId) {
			return
		}
		if (chunked.length) {
			versions.value = chunked
		}
	}
	versions.value = Array.isArray(versions.value) ? versions.value.filter(Boolean) : []
	members.value = Array.isArray(members.value) ? members.value.filter((m) => m?.user) : []
	categories.value = Array.isArray(categories.value) ? categories.value : []

	for (const member of members.value) {
		for (const identifier of [member.user.id, member.user.username]) {
			if (identifier) {
				queryClient.setQueryData(['users', 'summary', identifier], member.user)
			}
		}
	}

	versions.value = versions.value.sort((a, b) => dayjs(b.date_published) - dayjs(a.date_published))

	const installedFile = instanceProjects.value
		? Object.values(instanceProjects.value).find(
				(x) => x.metadata && x.metadata.project_id === data.value.id,
			)
		: undefined
	installed.value = !!installedFile
	installedVersion.value = installedFile?.metadata.version_id ?? null

	if (project.organization) {
		organization.value = (await get_organization(project.organization).catch(() => null)) ?? null
	} else {
		organization.value = null
	}
	if (String(route.params.id ?? '') !== requestedId) {
		return
	}

	isServerProject.value = projectV3.value?.minecraft_server != null
	serverStatusOnline.value = !!projectV3.value?.minecraft_java_server?.ping?.data

	fetchDeferredServerData(project)
}

function fetchDeferredServerData(project) {
	const serverAddress = projectV3.value?.minecraft_java_server?.address
	if (serverAddress) {
		const cachedStatus = getFreshCachedServerStatus(queryClient, serverAddress)
		if (cachedStatus) {
			serverPing.value = cachedStatus.ping
			serverStatusOnline.value = true
		} else {
			serverPing.value = undefined
		}

		fetchCachedServerStatus(queryClient, serverAddress)
			.then((status) => {
				if (projectV3.value?.minecraft_java_server?.address !== serverAddress) return
				serverPing.value = status.ping
				serverStatusOnline.value = true
			})
			.catch((error) => {
				console.error(`Failed to ping server ${serverAddress}:`, error)
			})
	}

	const content = projectV3.value?.minecraft_java_server?.content
	if (content?.kind === 'modpack' && content.version_id) {
		get_version(content.version_id, 'bypass')
			.catch(handleError)
			.then(async (modpackVersion) => {
				if (!modpackVersion) return
				serverRecommendedVersion.value = modpackVersion.game_versions?.[0] ?? null
				serverModpackLoaders.value = modpackVersion.mrpack_loaders ?? []
				if (modpackVersion.project_id) {
					const modpackProject = await get_project_v3(
						modpackVersion.project_id,
						'must_revalidate',
					).catch(handleError)
					if (modpackProject) {
						const primaryFile =
							modpackVersion.files?.find((f) => f.primary) ?? modpackVersion.files?.[0]

						serverRequiredContent.value = {
							name: modpackProject.name,
							versionNumber: modpackVersion.version_number ?? '',
							icon: modpackProject.icon_url,
							onclickName:
								modpackProject.id !== project.id
									? () => router.push(`/project/${modpackProject.id}`)
									: undefined,
							onclickVersion:
								modpackProject.id !== project.id
									? () => router.push(`/project/${modpackProject.id}/version/${modpackVersion.id}`)
									: undefined,
							onclickDownload: primaryFile?.url ? () => openUrl(primaryFile.url) : undefined,
							showCustomModpackTooltip: modpackProject.id === project.id,
						}
					}
				}
			})
	} else if (content?.kind === 'vanilla') {
		serverRecommendedVersion.value = content.recommended_game_version ?? null
		const supported = content.supported_game_versions ?? []
		serverSupportedVersions.value = supported.filter((v) => !!v)
	}

	updateServerPlayState()
}

async function loadProjectData() {
	try {
		await fetchProjectData()
	} catch (error) {
		console.error('Failed to load project page:', error)
	}
}

const retryingLoad = ref(false)
async function retryLoad() {
	retryingLoad.value = true
	try {
		await loadProjectData()
		refreshFollowState()
	} finally {
		retryingLoad.value = false
	}
}

await loadProjectData()
refreshFollowState()

useAppEvent('process', (e) => {
	if (
		e.event === 'finished' &&
		serverInstancePath.value &&
		e.instance_id === serverInstancePath.value
	) {
		serverPlaying.value = false
	}
})

watch(
	() => route.params.id,
	async () => {
		if (route.params.id && route.path.startsWith('/project')) {
			await loadProjectData()
			refreshFollowState()
		}
	},
)

/*
 * «Installed» is a button, not a dead end: clicking it slides a red
 * «Remove» out to the left, and one more click takes the project out of
 * the instance the page was opened from.
 */
const removeRevealed = ref(false)
const removingProject = ref(false)
watch(installed, (value) => {
	if (!value) removeRevealed.value = false
})

function handleInstallClick() {
	if (serverProjectInstallContext.value) {
		if (!installButtonDisabled.value) install(null)
		return
	}
	if (installButtonInstalled.value) {
		removeRevealed.value = !removeRevealed.value
		return
	}
	if (installButtonDisabled.value) return
	install(null)
}

async function removeFromInstance() {
	if (!instance.value?.id || !data.value?.id || removingProject.value) return
	removingProject.value = true
	try {
		const items = await get_content_items(instance.value.id)
		const target = items.find(
			(x) => x.id === data.value.id || (x.project && x.project.id === data.value.id),
		)
		const path = target?.file_path ?? target?.file_name
		if (!path) throw new Error('Installed file not found')
		await remove_project(instance.value.id, path)
		installed.value = false
		installedVersion.value = null
		removeRevealed.value = false
		addNotification({ title: formatMessage(messages.removedFromInstance), type: 'success' })
	} catch (err) {
		handleError(err)
	} finally {
		removingProject.value = false
	}
}

async function install(version) {
	if (serverProjectInstallContext.value && data.value) {
		if (serverProjectSelected.value) {
			serverInstallContent.removeQueuedServerInstall(data.value.id)
			return
		}
		if (installButtonDisabled.value) return

		installing.value = true
		try {
			const contentType = data.value.project_type
			await requestInstall({
				project: {
					...data.value,
					project_id: data.value.id,
					icon_url: data.value.icon_url,
				},
				contentType,
				mode: contentType === 'modpack' ? 'immediate' : 'queue',
				selectedFilters: [],
				providedFilters: [],
				overriddenProvidedFilterTypes: [],
				targetPreferences: getTargetInstallPreferences(
					{
						gameVersion: serverInstallContent.serverContextServerData.value?.mc_version,
						loader: serverInstallContent.serverContextServerData.value?.loader,
					},
					contentType,
				),
				getProjectVersions: async () => versions.value,
				queue: {
					get: serverInstallContent.getQueuedServerInstallPlans,
					set: serverInstallContent.setQueuedServerInstallPlans,
				},
				install: (plan) =>
					serverInstallContent.openServerModpackInstallFlow({
						projectId: plan.projectId,
						versionId: plan.versionId,
						name: plan.project.title ?? plan.project.name ?? data.value.title,
						iconUrl: plan.project.icon_url ?? undefined,
					}),
			})
		} catch (err) {
			handleError(err)
		} finally {
			installing.value = false
		}
		return
	}

	installing.value = true
	await installVersion(
		data.value.id,
		version,
		instance.value ? instance.value.id : null,
		'ProjectPage',
		(version, installedProjectIds) => {
			installing.value = false

			const installedIds = installedProjectIds ?? [data.value.id]
			if (instance.value && version && installedIds.includes(data.value.id)) {
				installed.value = true
				installedVersion.value = version
			}
		},
		(profile) => {
			router.push(`/instance/${profile}`)
		},
	).catch(handleError)
}

const options = ref(null)
const handleRightClick = (event) => {
	options.value.open(event, [
		{
			id: 'install',
			label: formatMessage(commonMessages.installButton),
			icon: DownloadIcon,
			action: () => install(null),
		},
		{ type: 'divider' },
		{
			id: 'open_link',
			label: formatMessage(commonMessages.openInModrinthButton),
			icon: GlobeIcon,
			action: () => openProjectInBrowser(),
		},
		{
			id: 'copy_link',
			label: formatMessage(commonMessages.copyLinkButton),
			icon: ClipboardCopyIcon,
			action: () => copyProjectLink(),
		},
	])
}
</script>

<style scoped lang="scss">
.project-load-failed {
	display: flex;
	align-items: center;
	justify-content: center;
	min-height: 60vh;
	padding: 1.5rem;
}

.project-load-failed__card {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 0.75rem;
	max-width: 26rem;
	padding: 1.5rem 2rem;
	text-align: center;
	border-radius: var(--radius-xl);
	border: 1px solid color-mix(in srgb, var(--surface-5) 80%, transparent);
	background-color: color-mix(in srgb, var(--surface-2, var(--color-bg)) 74%, transparent);
	backdrop-filter: blur(18px) saturate(1.15);
	box-shadow: var(--shadow-card, 0 8px 32px rgb(0 0 0 / 18%));

	h2 {
		margin: 0;
		font-size: 1.25rem;
		color: var(--color-contrast);
		overflow-wrap: anywhere;
	}

	p {
		margin: 0;
		color: var(--color-secondary);
		overflow-wrap: anywhere;
	}
}

.install-remove-slide-enter-active,
.install-remove-slide-leave-active {
	transition:
		opacity 0.18s var(--nm-ease-out),
		transform 0.18s var(--nm-ease-out);
}

.install-remove-slide-enter-from,
.install-remove-slide-leave-to {
	opacity: 0;
	transform: translateX(0.75rem);
}

/* «Установлено» тихое, пока курсор не нашёл его. */
.installed-quiet:not(:hover) {
	background: color-mix(in srgb, var(--color-brand) 12%, transparent) !important;
	box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-brand) 24%, transparent) !important;
	color: color-mix(in srgb, var(--color-brand) 62%, var(--color-secondary)) !important;
}

@media (prefers-reduced-motion: reduce) {
	.install-remove-slide-enter-active,
	.install-remove-slide-leave-active {
		transition: none;
	}
}
.root-container {
	display: flex;
	flex-direction: row;
	min-height: 100%;
}

.project-sidebar {
	position: fixed;
	width: calc(300px + 1.5rem);
	min-height: calc(100vh - 3.25rem);
	height: fit-content;
	max-height: calc(100vh - 3.25rem);
	padding: 1rem 0.5rem 1rem 1rem;
	overflow-y: auto;
	-ms-overflow-style: none;
	scrollbar-width: none;

	&::-webkit-scrollbar {
		width: 0;
		background: transparent;
	}
}

.sidebar-card {
	display: flex;
	flex-direction: column;
	gap: 1rem;
}

.content-container {
	display: flex;
	flex-direction: column;
	width: 100%;
	padding: 1rem;
	margin-left: calc(300px + 1rem);
}

.button-group {
	display: flex;
	flex-wrap: wrap;
	flex-direction: row;
	gap: 0.5rem;
}

.stats {
	display: flex;
	flex-direction: column;
	flex-wrap: wrap;
	gap: var(--gap-md);

	.stat {
		display: flex;
		flex-direction: row;
		align-items: center;
		width: fit-content;
		gap: var(--gap-xs);
		--stat-strong-size: 1.25rem;

		strong {
			font-size: var(--stat-strong-size);
		}

		p {
			margin: 0;
		}

		svg {
			min-height: var(--stat-strong-size);
			min-width: var(--stat-strong-size);
		}
	}

	.date {
		margin-top: auto;
	}
}

.tabs {
	display: flex;
	flex-direction: row;
	gap: 1rem;
	margin-bottom: var(--gap-md);
	justify-content: space-between;

	.tab {
		display: flex;
		flex-direction: row;
		align-items: center;
		border-radius: var(--border-radius);
		cursor: pointer;
		transition: background-color 0.2s ease-in-out;

		&:hover {
			background-color: var(--color-raised-bg);
		}

		&.router-view-active {
			background-color: var(--color-raised-bg);
		}
	}
}

.links {
	a {
		display: inline-flex;
		align-items: center;
		border-radius: 1rem;
		color: var(--color-text);

		svg,
		img {
			height: 1rem;
			width: 1rem;
		}

		span {
			margin-left: 0.25rem;
			text-decoration: underline;
			line-height: 2rem;
		}

		&:focus-visible,
		&:hover {
			svg,
			img,
			span {
				color: var(--color-heading);
			}
		}

		&:active {
			svg,
			img,
			span {
				color: var(--color-text-dark);
			}
		}

		&:not(:last-child)::after {
			content: '•';
			margin: 0 0.25rem;
		}
	}
}

.install-loading {
	scale: 0.2;
	height: 1rem;
	width: 1rem;
	margin-right: -1rem;

	:deep(svg) {
		color: var(--color-contrast);
	}
}

.project-sidebar-section {
	@apply p-4 flex flex-col gap-2 border-0 border-b-[1px] border-[--brand-gradient-border] border-solid;
}
</style>
