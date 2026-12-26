<script setup lang="ts">
import type { Labrinth } from '@modrinth/api-client'
import { FilterIcon, RotateCounterClockwiseIcon, SearchIcon } from '@modrinth/assets'
import { computed, nextTick, ref, toValue, useSlots, useTemplateRef, watch, watchEffect } from 'vue'

import { Button, IconButton } from '#ui/components/base/buttons'
import Combobox, { type ComboboxOption } from '#ui/components/base/Combobox.vue'
import Input from '#ui/components/base/inputs/Input.vue'
import LoadingIndicator from '#ui/components/base/LoadingIndicator.vue'
import NavTabs from '#ui/components/base/NavTabs.vue'
import Pagination from '#ui/components/base/Pagination.vue'
import PhotosensitivityWarningModal from '#ui/components/modal/PhotosensitivityWarningModal.vue'
import ProjectCard from '#ui/components/project/card/ProjectCard.vue'
import ProjectCardList from '#ui/components/project/ProjectCardList.vue'
import SearchFilterControl from '#ui/components/search/SearchFilterControl.vue'
import { defineMessages, useVIntl } from '#ui/composables/i18n'
import { useStickyObserver } from '#ui/composables/sticky-observer'
import { commonMessages, formatProjectTypeSentence } from '#ui/utils/common-messages'
import type { SortType } from '#ui/utils/search'

import CardSourcePicker from './components/CardSourcePicker.vue'
import SelectedProjectsFloatingBar from './components/SelectedProjectsFloatingBar.vue'
import { useScreenshotPreviews } from './composables/use-screenshot-previews'
import BrowseInstallHeader from './header.vue'
import { injectBrowseManager } from './providers/browse-manager'

const PHOTOSENSITIVITY_FILTER_OPTION = 'epilepsy_triggers'

const props = withDefaults(
	defineProps<{
		dense?: boolean
		stacked?: boolean
		sidebarSide?: 'left' | 'right'
		sidebarTo?: string
	}>(),
	{
		sidebarSide: 'left',
		sidebarTo: undefined,
	},
)

defineOptions({ inheritAttrs: false })

const ctx = injectBrowseManager()
const { formatMessage } = useVIntl()

const slots = useSlots()

function hasInlineSidebar() {
	return !!slots.sidebar && !props.sidebarTo
}

const photosensitivityWarningModal = useTemplateRef('photosensitivityWarningModal')

watch(
	() =>
		ctx.view?.filters.value.some(
			(filter) => filter.type === 'advanced' && filter.option === PHOTOSENSITIVITY_FILTER_OPTION,
		) ?? false,
	(selected, previous) => {
		if (!previous) return
		const dismissed = ctx.preferences?.dismissedPhotosensitivityWarning.value
		if (selected && !previous && !dismissed) {
			void nextTick(() => photosensitivityWarningModal.value?.show())
		}
	},
)

function onPhotosensitivityWarningDismiss(dontShowAgain: boolean) {
	if (dontShowAgain && ctx.preferences) {
		ctx.preferences.dismissedPhotosensitivityWarning.value = true
	}
}

/**
 * The screenshot preview cards can show, when the launcher turns the feature
 * on: the first gallery picture in a Minecraft-style frame, falling back to
 * the first picture of the description, and then to the icon colours.
 */
const previewsOn = computed(() => ctx.previewScreenshots?.value ?? false)
const { previewImageFor } = useScreenshotPreviews({
	enabled: previewsOn,
	hits: ctx.projectHits,
	fetchProjectBodies: ctx.fetchProjectBodies,
})

function previewBannerFor(result: Labrinth.Search.v3.ResultSearchProject): string | undefined {
	return previewsOn.value
		? (previewImageFor(result) ?? undefined)
		: (result.featured_gallery ?? undefined)
}

function previewColorsOnlyFor(result: Labrinth.Search.v3.ResultSearchProject): boolean {
	return previewsOn.value && !previewImageFor(result) && result.color != null
}

function previewColorFor(
	result: Labrinth.Search.v3.ResultSearchProject,
): string | number | undefined {
	return previewsOn.value && !previewImageFor(result) ? (result.color ?? undefined) : undefined
}

/**
 * The end of the list, watched.
 *
 * When the results are one long scroll, the next page is fetched as this
 * comes into view: the person is already at the bottom, which is where they
 * said they wanted more.
 */
const scrollEndRef = ref<HTMLElement | null>(null)
let scrollObserver: IntersectionObserver | undefined

watchEffect((onCleanup) => {
	if (!ctx.infiniteScroll?.value) return
	const element = scrollEndRef.value
	if (!element || typeof IntersectionObserver === 'undefined') return
	scrollObserver = new IntersectionObserver(
		(entries) => {
			if (entries.some((entry) => entry.isIntersecting)) {
				void ctx.loadMore?.()
			}
		},
		{ rootMargin: '400px 0px' },
	)
	scrollObserver.observe(element)
	onCleanup(() => {
		scrollObserver?.disconnect()
		scrollObserver = undefined
	})
})
const lockedMessages = computed(() => toValue(ctx.lockedFilterMessages))
const stickyInstallHeaderRef = ref<HTMLElement | null>(null)
const { isStuck: isInstallHeaderStuck } = useStickyObserver(
	stickyInstallHeaderRef,
	'BrowseInstallHeader',
)

const sortOptions = computed<ComboboxOption<SortType>[]>(() =>
	ctx.effectiveSortTypes.value.map((st) => ({
		value: st,
		label: st.display,
	})),
)

const maxResultsOptions = computed<ComboboxOption<number>[]>(() =>
	(ctx.maxResultsOptions?.value ?? [5, 10, 15, 20, 50, 100]).map((n) => ({
		value: n,
		label: String(n),
	})),
)

const messages = defineMessages({
	searchPlaceholder: {
		id: 'browse.search.placeholder',
		defaultMessage: 'Search {projectType}...',
	},
	viewPrefix: {
		id: 'browse.view-prefix',
		defaultMessage: 'View:',
	},
	filterResults: {
		id: 'browse.filter-results',
		defaultMessage: 'Filter results...',
	},
	offline: {
		id: 'browse.offline',
		defaultMessage: 'You are currently offline. Connect to the internet to browse Modrinth!',
	},
	noResults: {
		id: 'browse.no-results',
		defaultMessage: 'No results found for your query!',
	},
	linkOverridingPreferences: {
		id: 'browse.advanced-filters.link-overriding-preferences',
		defaultMessage: "This link's filters differ from your saved advanced exclusions",
	},
	applySavedPreferences: {
		id: 'browse.advanced-filters.apply-saved-preferences',
		defaultMessage: 'Apply saved preferences',
	},
})

/**
 * The install progress a card should draw under its button, if any: a
 * number (0-1) when an install job reports one, null while the card is
 * installing but no percent is known yet, undefined when nothing runs.
 */
function cardInstallProgress(result: Labrinth.Search.v3.ResultSearchProject) {
	const actions = ctx.getCardActions?.(result, ctx.projectType.value)
	if (!actions) return undefined
	const action = actions.find((candidate) => candidate.installProgress !== undefined)
	return action ? (action.installProgress ?? null) : undefined
}

/**
 * A card's buttons in drawing order. The «Remove» an installed card reveals
 * sits on the side the card has room on: before «Installed» in a list row,
 * after it on a grid tile, so it slides out to the right there.
 */
function cardActionsFor(result: Labrinth.Search.v3.ResultSearchProject) {
	const actions = ctx.getCardActions?.(result, ctx.projectType.value) ?? []
	if (ctx.effectiveLayout.value !== 'grid') return actions
	return [
		...actions.filter((action) => action.key !== 'remove'),
		...actions.filter((action) => action.key === 'remove'),
	]
}

function cardRevealClass(action: CardAction) {
	if (action.key !== 'remove') return undefined
	return ctx.effectiveLayout.value === 'grid'
		? 'browse-card-reveal browse-card-reveal--right'
		: 'browse-card-reveal browse-card-reveal--left'
}

function cardActionType(action: CardAction) {
	if (action.type === 'transparent') return 'quiet'
	if (action.type === 'outlined') return 'outlined'
	return action.color && action.color !== 'standard' ? 'colored' : 'base'
}

function cardActionColor(action: CardAction) {
	const type = cardActionType(action)
	return type === 'colored' || type === 'quiet' ? action.color : undefined
}

function cardActionClass(action: CardAction) {
	if (action.type !== 'outlined' || !action.color || action.color === 'standard') return undefined

	return {
		brand: '!text-brand [&>svg]:!text-brand !shadow-[inset_0_0_0_1px_var(--color-brand)]',
		red: '!text-red [&>svg]:!text-red !shadow-[inset_0_0_0_1px_var(--color-red)]',
		green: '!text-green [&>svg]:!text-green !shadow-[inset_0_0_0_1px_var(--color-green)]',
	}[action.color]
}

/**
 * A CurseForge author is not a Modrinth user, so their name leads to their
 * CurseForge member page in the launcher rather than to `/user/<name>`.
 */
function curseforgeMemberLink(result: Labrinth.Search.v3.ResultSearchProject) {
	const memberId = (result as { curseforge_author_id?: string | null }).curseforge_author_id
	const query = new URLSearchParams({ name: result.author })
	const avatar = ctx.getAuthorAvatar?.(result)
	if (avatar) query.set('avatar', avatar)
	return `/curseforge/member/${encodeURIComponent(memberId ?? result.author)}?${query}`
}

function getLoaderFieldValues(
	result: Labrinth.Search.v3.ResultSearchProject,
	field: string,
): string[] {
	return (result.project_loader_fields?.[field] ?? []).filter(
		(value): value is string => typeof value === 'string',
	)
}

function getProjectCardTags(result: Labrinth.Search.v3.ResultSearchProject, displayOnly: boolean) {
	const tags = new Set(displayOnly ? result.display_categories : result.categories)

	for (const loader of result.loaders) {
		if (loader !== 'mrpack') {
			tags.add(loader)
		}
	}

	if (result.loaders.includes('mrpack')) {
		for (const loader of getLoaderFieldValues(result, 'mrpack_loaders')) {
			tags.add(loader)
		}
	}

	return Array.from(tags)
}
</script>

<template>
	<template v-if="ctx.installContext?.value && ctx.variant !== 'web'">
		<div
			ref="stickyInstallHeaderRef"
			class="browse-install-header sticky top-0 z-20 -mx-6 -mt-6 mb-4 rounded-tl-[--radius-xl] border-0 border-b border-solid bg-surface-1 pl-6 pr-[3rem] py-4 border-surface-5"
			:class="[isInstallHeaderStuck ? 'border-t' : '']"
		>
			<BrowseInstallHeader />
		</div>
	</template>
	<SelectedProjectsFloatingBar v-if="ctx.installContext?.value && ctx.variant !== 'web'" />

	<!-- Noctrinth's own: a place beside the type tabs for the app to choose
             where results come from. Renders exactly as before when unused. -->
	<div v-if="$slots['tabs-end']" class="flex flex-wrap items-center justify-between gap-2">
		<NavTabs
			v-if="ctx.showProjectTypeTabs.value"
			:links="ctx.selectableProjectTypes.value"
			:replace="ctx.variant === 'app'"
		/>
		<slot name="tabs-end" />
	</div>
	<NavTabs
		v-else-if="ctx.showProjectTypeTabs.value"
		:links="ctx.selectableProjectTypes.value"
		:replace="ctx.variant === 'app'"
	/>

	<Input
		v-model="ctx.query.value"
		:icon="SearchIcon"
		type="text"
		autocomplete="off"
		:placeholder="
			formatMessage(messages.searchPlaceholder, {
				projectType: formatProjectTypeSentence(formatMessage, ctx.projectType.value, 2),
			})
		"
	>
		<template #actions>
			<Button type="colored" color="blue" @click="ctx.applySavedAdvancedPrefs()">
				<RotateCounterClockwiseIcon />
				{{ formatMessage(messages.applySavedPreferences) }}
			</Button>
		</template>
	</Input>

	<div class="flex flex-wrap items-center gap-2">
		<Combobox
			:model-value="ctx.effectiveCurrentSortType.value"
			:options="sortOptions"
			trigger-type="base"
			:class="
				ctx.variant === 'web'
					? '!w-[16rem] min-w-max max-w-full flex-grow md:flex-grow-0'
					: '!w-[16rem] min-w-max max-w-full'
			"
			@update:model-value="(val: SortType) => (ctx.effectiveCurrentSortType.value = val)"
		>
			<template #prefix>
				<span class="font-semibold text-primary">{{
					formatMessage(commonMessages.sortByLabel)
				}}</span>
			</template>
		</Combobox>

		<Combobox
			:model-value="ctx.maxResults.value"
			:options="maxResultsOptions"
			trigger-type="base"
			:class="
				ctx.variant === 'web'
					? '!w-[9rem] min-w-max max-w-full flex-grow md:flex-grow-0'
					: '!w-[9rem] min-w-max max-w-full'
			"
			:placeholder="formatMessage(commonMessages.viewLabel)"
			@update:model-value="(val: number) => (ctx.maxResults.value = val)"
		>
			<template #prefix>
				<span class="font-semibold text-primary">{{ formatMessage(messages.viewPrefix) }}</span>
			</template>
		</Combobox>

		<!--
                        The filters are an icon in the bar rather than a word: the word took
                        more room than the thing it opened, and the thing it opens is a
                        panel, not a page.
                -->
		<div v-if="ctx.filtersMenuOpen && !ctx.filtersMenuOpen.value">
			<IconButton
				:label="formatMessage(messages.filterResults)"
				:title="formatMessage(messages.filterResults)"
				@click="ctx.filtersMenuOpen.value = true"
			>
				<FilterIcon />
			</IconButton>
		</div>

		<IconButton
			v-if="ctx.cycleDisplayMode"
			label="Change display mode"
			@click="ctx.cycleDisplayMode!()"
		>
			<slot name="display-mode-icon" />
		</IconButton>

		<Pagination
			v-if="!ctx.infiniteScroll?.value"
			:page="ctx.currentPage.value"
			:count="ctx.pageCount.value"
			:class="ctx.variant === 'web' ? 'mx-auto sm:ml-auto sm:mr-0' : 'ml-auto'"
			@switch-page="ctx.setPage"
		/>
	</div>

	<SearchFilterControl
		v-if="ctx.isServerType.value"
		v-model:selected-filters="ctx.serverCurrentFilters.value"
		:filters="ctx.serverFilterTypes.value"
		:project-type="ctx.projectType.value"
		:provided-filters="[]"
		:overridden-provided-filter-types="[]"
	/>
	<SearchFilterControl
		v-else
		v-model:selected-filters="ctx.currentFilters.value"
		:filters="
			ctx.filters.value.filter(
				(f) => f.display !== 'none' && !(ctx.hiddenFilterTypes?.value ?? []).includes(f.id),
			)
		"
		:project-type="ctx.projectType.value"
		:provided-filters="ctx.providedFilters?.value ?? []"
		:overridden-provided-filter-types="ctx.overriddenProvidedFilterTypes.value"
		:provided-message="lockedMessages?.providedBy"
	/>

	<!-- Portalrinth's own: lets the app say why there is nothing to show instead of the results. -->
	<slot name="results-replacement" />
	<div v-if="!$slots['results-replacement']" class="search mt-1 [overflow-anchor:none]">
		<section v-if="ctx.loading.value" class="offline">
			<component :is="ctx.loadingComponent ?? LoadingIndicator" />
		</section>
		<section v-else-if="ctx.offline?.value && ctx.totalHits.value === 0" class="offline">
			{{ formatMessage(messages.offline) }}
		</section>
		<section
			v-else
			class="flex min-w-0 flex-col gap-2"
			:class="hasInlineSidebar() && (sidebarSide === 'right' ? 'lg:order-1' : 'lg:order-2')"
		>
			<SelectedProjectsFloatingBar v-if="ctx.selection" :selection="ctx.selection" />
			<slot name="after" />

			<ProjectCardList :layout="ctx.effectiveLayout.value">
				<template v-if="ctx.isServerType.value">
					<ProjectCard
						v-for="result in ctx.serverHits.value"
						:key="`server-card-${result.project_id}`"
						:title="result.name"
						:icon-url="result.icon_url || undefined"
						:summary="result.summary"
						:tags="result.categories"
						:link="ctx.getServerProjectLink(result)"
						:server-online-players="result.minecraft_java_server?.ping?.data?.players_online ?? 0"
						:server-region="result.minecraft_server?.region"
						:server-recent-plays="result.minecraft_java_server?.verified_plays_2w ?? 0"
						:server-modpack-content="ctx.getServerModpackContent?.(result)"
						:server-ping="ctx.serverPings?.value?.[result.project_id]"
						:server-status-online="!!result.minecraft_java_server?.ping?.data"
						:hide-online-players-label="ctx.variant === 'app'"
						:hide-recent-plays-label="ctx.variant === 'app'"
						:layout="ctx.effectiveLayout.value"
						:max-tags="2"
						is-server-project
						exclude-loaders
						:color="result.color ?? undefined"
						:banner="previewBannerFor(result)"
						:banner-pure-color="previewColorsOnlyFor(result)"
						:preview="previewsOn ? previewImageFor(result) : undefined"
						:preview-color="previewColorFor(result)"
						:framed="previewsOn"
						@contextmenu.prevent.stop="(event: MouseEvent) => ctx.onContextMenu?.(event, result)"
						@mouseenter="ctx.onServerProjectHover?.(result)"
						@mouseleave="ctx.onProjectHoverEnd?.()"
					>
						<template v-if="ctx.getCardActions?.(result, ctx.projectType.value)?.length" #actions>
							<div class="flex flex-col gap-1">
								<div class="flex gap-2">
									<template v-for="action in cardActionsFor(result)" :key="action.key">
										<IconButton
											v-if="action.circular"
											v-tooltip="action.tooltip"
											:type="cardActionType(action)"
											:color="cardActionColor(action)"
											:class="[cardActionClass(action), cardRevealClass(action)]"
											:label="action.label || action.tooltip || action.key"
											:disabled="action.disabled"
											@click.stop="action.onClick"
										>
											<component :is="action.icon" :class="action.iconClass" />
										</IconButton>
										<Button
											v-else
											v-tooltip="action.tooltip"
											:type="cardActionType(action)"
											:color="cardActionColor(action)"
											:class="[cardActionClass(action), cardRevealClass(action)]"
											:disabled="action.disabled"
											@click.stop="action.onClick"
										>
											<component :is="action.icon" :class="action.iconClass" />
											{{ action.label }}
										</Button>
									</template>
								</div>
								<div
									v-if="cardInstallProgress(result) !== undefined"
									class="browse-card-progress"
									role="progressbar"
								>
									<div
										class="browse-card-progress-fill"
										:class="{
											'browse-card-progress-fill--wait': cardInstallProgress(result) === null,
										}"
										:style="
											cardInstallProgress(result) == null
												? undefined
												: { width: `${Math.round(cardInstallProgress(result)! * 100)}%` }
										"
									/>
								</div>
							</div>
						</template>
					</ProjectCard>
				</template>
				<template v-else>
					<ProjectCard
						v-for="result in ctx.projectHits.value"
						:key="result.project_id"
						:link="ctx.getProjectLink(result)"
						:title="result.name"
						:icon-url="result.icon_url ?? undefined"
						:author="{
							name: result.organization == null ? result.author : result.organization,
							link: result.project_id.startsWith('cf-')
								? curseforgeMemberLink(result)
								: result.organization_id == null
									? `/user/${encodeURIComponent(result.author_id ?? result.author)}`
									: `/organization/${result.organization_id}`,
							avatar: ctx.getAuthorAvatar?.(result),
							organization: result.organization_id != null,
						}"
						:date-updated="result.date_modified"
						:date-published="result.date_created"
						:displayed-date="
							ctx.effectiveCurrentSortType.value.name === 'newest' ? 'published' : 'updated'
						"
						:downloads="result.downloads"
						:summary="result.summary"
						:project-types="result.project_types"
						:tags="getProjectCardTags(result, true)"
						:all-tags="getProjectCardTags(result, false)"
						:deprioritized-tags="ctx.deprioritizedTags.value"
						:exclude-loaders="ctx.excludeLoaders.value"
						:followers="result.follows"
						:banner="previewBannerFor(result)"
						:banner-pure-color="previewColorsOnlyFor(result)"
						:preview="previewsOn ? previewImageFor(result) : undefined"
						:preview-color="previewColorFor(result)"
						:framed="previewsOn"
						:color="result.color ?? undefined"
						:environment="
							['mod', 'modpack'].includes(ctx.projectType.value)
								? result.project_loader_fields?.environment?.[0]
								: undefined
						"
						:layout="ctx.effectiveLayout.value"
						@contextmenu.prevent.stop="(event: MouseEvent) => ctx.onContextMenu?.(event, result)"
						@mouseenter="ctx.onProjectHover?.(result)"
						@mouseleave="ctx.onProjectHoverEnd?.()"
					>
						<template v-if="ctx.getCardActions?.(result, ctx.projectType.value)?.length" #actions>
							<div class="flex flex-col gap-1">
								<div class="flex gap-2">
									<CardSourcePicker
										v-if="ctx.getCardSources?.(result)"
										:sources="ctx.getCardSources(result)!"
									/>
									<template v-for="action in cardActionsFor(result)" :key="action.key">
										<IconButton
											v-if="action.circular"
											v-tooltip="action.tooltip"
											:type="cardActionType(action)"
											:color="cardActionColor(action)"
											:class="[cardActionClass(action), cardRevealClass(action)]"
											:label="action.label || action.tooltip || action.key"
											:disabled="action.disabled"
											@click.stop="action.onClick"
										>
											<component :is="action.icon" :class="action.iconClass" />
										</IconButton>
										<Button
											v-else
											v-tooltip="action.tooltip"
											:type="cardActionType(action)"
											:color="cardActionColor(action)"
											:class="[cardActionClass(action), cardRevealClass(action)]"
											:disabled="action.disabled"
											@click.stop="action.onClick"
										>
											<component :is="action.icon" :class="action.iconClass" />
											{{ action.label }}
										</Button>
									</template>
								</div>
								<div
									v-if="cardInstallProgress(result) !== undefined"
									class="browse-card-progress"
									role="progressbar"
								>
									<div
										class="browse-card-progress-fill"
										:class="{
											'browse-card-progress-fill--wait': cardInstallProgress(result) === null,
										}"
										:style="
											cardInstallProgress(result) == null
												? undefined
												: { width: `${Math.round(cardInstallProgress(result)! * 100)}%` }
										"
									/>
								</div>
							</div>
						</template>
					</ProjectCard>
				</template>
			</ProjectCardList>

			<div
				v-if="!ctx.infiniteScroll?.value"
				:class="ctx.variant === 'web' ? 'pagination-after mt-3' : 'flex justify-end mt-3'"
			>
				<Pagination
					:page="ctx.currentPage.value"
					:count="ctx.pageCount.value"
					:class="ctx.variant === 'web' ? 'justify-end' : 'pagination-after'"
					@switch-page="ctx.setPage"
				/>
			</div>

			<!--
                        One long scroll: the end of the list is where the next page is
                        asked for, and a spinner is there while it comes.
                -->
			<div v-else ref="scrollEndRef" class="flex justify-center py-6">
				<LoadingIndicator v-if="ctx.loadingMore?.value" />
			</div>
		</section>
	</div>
	<PhotosensitivityWarningModal
		ref="photosensitivityWarningModal"
		@dismiss="onPhotosensitivityWarningDismiss"
	/>
</template>
<style scoped>
.browse-card-reveal {
	animation: browse-card-reveal 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.browse-card-reveal--left {
	--browse-card-reveal-from: 0.5rem;
}

.browse-card-reveal--right {
	--browse-card-reveal-from: -0.5rem;
}

@keyframes browse-card-reveal {
	from {
		opacity: 0;
		transform: translateX(var(--browse-card-reveal-from, 0));
	}
}

@media (prefers-reduced-motion: reduce) {
	.browse-card-reveal {
		animation: none;
	}
}

.browse-card-progress {
	flex: none;
	height: 0.25rem;
	border-radius: 999px;
	overflow: hidden;
	background: var(--color-button-bg);
}

.browse-card-progress-fill {
	height: 100%;
	border-radius: inherit;
	background: var(--portalrinth-accent-gradient, var(--color-brand));
	transition: width 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.browse-card-progress-fill--wait {
	width: 35%;
	animation: browse-card-progress-slide 1.3s ease-in-out infinite;
}

@keyframes browse-card-progress-slide {
	from {
		margin-left: -35%;
	}
	to {
		margin-left: 100%;
	}
}

@media (prefers-reduced-motion: reduce) {
	.browse-card-progress-fill {
		animation: none;
		transition: none;
	}
}
</style>
