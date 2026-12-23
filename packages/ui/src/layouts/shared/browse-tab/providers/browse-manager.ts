import type { Labrinth } from '@modrinth/api-client'
import type { Component, ComputedRef, MaybeRef, Ref, ShallowRef } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

import { createContext } from '#ui/providers/create-context'
import type { FilterType, FilterValue, SortType } from '#ui/utils/search'

import type {
	BrowseInstallContext,
	BrowseSearchResponse,
	CardAction,
	CardSources,
	ServerModpackContent,
} from '../types'

export interface BrowseManagerContext {
	tags: Ref<{
		gameVersions: Labrinth.Tags.v2.GameVersion[]
		loaders: Labrinth.Tags.v2.Loader[]
		categories: Labrinth.Tags.v2.Category[]
	}>
	projectType: Ref<string>

	query: Ref<string>
	filters: ComputedRef<FilterType[]>
	currentFilters: Ref<FilterValue[]>
	toggledGroups: Ref<string[]>
	overriddenProvidedFilterTypes: Ref<string[]>
	serverFilterTypes: ComputedRef<FilterType[]>
	serverCurrentFilters: Ref<FilterValue[]>
	serverToggledGroups: Ref<string[]>
	effectiveSortTypes: ComputedRef<readonly SortType[]>
	effectiveCurrentSortType: Ref<SortType>
	loading: Ref<boolean>
	refreshing: Ref<boolean>
	projectHits: ShallowRef<BrowseSearchResponse['projectHits']>
	serverHits: ShallowRef<BrowseSearchResponse['serverHits']>
	totalHits: Ref<number>
	pageCount: ComputedRef<number>
	maxResults: Ref<number>
	currentPage: Ref<number>
	isServerType: ComputedRef<boolean>
	effectiveLayout: ComputedRef<'list' | 'grid'>
	deprioritizedTags: ComputedRef<string[]>
	excludeLoaders: ComputedRef<boolean>
	refreshSearch: () => Promise<void>
	setPage: (page: number) => Promise<void>
	clearSearch: () => void
	onFilterChange: () => void
	linkOverridesAdvancedPrefs: Ref<boolean>
	applySavedAdvancedPrefs: () => void

	getProjectLink: (result: Labrinth.Search.v3.ResultSearchProject) => string | RouteLocationRaw
	getServerProjectLink: (
		result: Labrinth.Search.v3.ResultSearchProject,
	) => string | RouteLocationRaw

	selectableProjectTypes: ComputedRef<{ label: string; href: string; shown?: boolean }[]>
	showProjectTypeTabs: ComputedRef<boolean>

	variant: 'app' | 'web'

	/**
	 * Whether browse cards show a Minecraft-framed screenshot preview of the
	 * project. The launcher turns this on from its own settings; the website
	 * leaves it out, which keeps the preview off.
	 */
	previewScreenshots?: Ref<boolean>
	/**
	 * Full project bodies by id, for cards whose gallery is empty: the preview
	 * then falls back to the first picture found in the description. Absent,
	 * that fallback stays empty and such cards keep their icon colours.
	 */
	fetchProjectBodies?: (ids: string[]) => Promise<Record<string, string | null>>

	getCardActions?: (
		result: Labrinth.Search.v3.ResultSearchProject,
		projectType: string,
	) => CardAction[]
	/** The platform toggle or badge drawn before a card's actions. */
	getCardSources?: (result: Labrinth.Search.v3.ResultSearchProject) => CardSources | null

	installContext?: ComputedRef<BrowseInstallContext | null>
	providedFilters?: ComputedRef<FilterValue[]>
	hideInstalled?: Ref<boolean>
	showHideInstalled?: ComputedRef<boolean>
	hideInstalledLabel?: ComputedRef<string>
	hideSelected?: Ref<boolean>
	showHideSelected?: ComputedRef<boolean>
	hideSelectedLabel?: ComputedRef<string>
	serverOnly?: Ref<boolean>
	showServerOnly?: ComputedRef<boolean>
	serverOnlyLabel?: ComputedRef<string>
	hiddenFilterTypes?: ComputedRef<string[]>
	advancedFiltersCollapsed?: Ref<boolean>
	dismissedPhotosensitivityFilterWarning?: Ref<boolean>
	onInstalled?: (projectId: string) => void

	displayMode?: Ref<'list' | 'grid' | 'gallery'> | ComputedRef<'list' | 'grid' | 'gallery'>
	cycleDisplayMode?: () => void
	maxResultsOptions?: ComputedRef<number[]>

	serverPings?: Ref<Record<string, number | undefined>>
	getServerModpackContent?: (
		result: Labrinth.Search.v3.ResultSearchProject,
	) => ServerModpackContent | undefined

	/** The picture of whoever made a project, to draw beside their name. */
	getAuthorAvatar?: (result: Labrinth.Search.v3.ResultSearchProject) => string | null | undefined
	onProjectHover?: (result: Labrinth.Search.v3.ResultSearchProject) => void
	onServerProjectHover?: (result: Labrinth.Search.v3.ResultSearchProject) => void
	onProjectHoverEnd?: () => void
	onContextMenu?: (event: MouseEvent, result: Labrinth.Search.v3.ResultSearchProject) => void
	offline?: Ref<boolean>

	filtersMenuOpen?: Ref<boolean>

	lockedFilterMessages?: MaybeRef<{
		gameVersion?: string
		modLoader?: string
		environment?: string
		syncButton?: string
		providedBy?: string
		gameVersionShaderMessage?: string
	}>

	loadingComponent?: Component
}

import type {
	BrowseDisplayMode as BrowsePageDisplayMode,
	BrowseHit as BrowsePageHit,
	BrowseInstallCapability as BrowsePageInstallCapability,
	BrowseLockedFilterMessages as BrowsePageLockedFilterMessages,
	BrowseProjectTypeLink as BrowsePageProjectTypeLink,
	BrowseSelection as BrowsePageSelection,
	BrowseTags as BrowsePageTags,
	BrowseToggle as BrowsePageToggle,
} from '../types'
import type { BrowseViewState as BrowsePageViewState } from '../composables/use-browse-view-state'

export const [injectBrowseManager, provideBrowseManager] = createContext<BrowseManagerContext>(
	'BrowsePageLayout',
	'browseManagerContext',
)

/**
 * The redesigned browse page's context (its own layout, toolbar and result
 * renderers). Kept beside the launcher's long-standing browse manager so the
 * two generations can coexist: the website routes through this one, the
 * launcher through the one above.
 */
export interface BrowsePageManagerContext {
	view: BrowsePageViewState
	tags: Readonly<Ref<BrowsePageTags>>
	projectType: Readonly<Ref<string>>
	projectTypes?: Readonly<Ref<BrowsePageProjectTypeLink[]>>

	selection?: BrowsePageSelection
	install?: BrowsePageInstallCapability
	actions?: (hit: BrowsePageHit) => CardAction[]

	providedFilters?: Readonly<Ref<FilterValue[]>>
	hiddenFilterTypes?: Readonly<Ref<string[]>>
	lockedFilterMessages?: MaybeRef<BrowsePageLockedFilterMessages>
	toggles?: Readonly<Ref<BrowsePageToggle[]>>
	serverEnvironment?: {
		selected: Ref<ServerContentEnvironment | null>
		shown: Readonly<Ref<boolean>>
	}

	links: {
		project: (hit: BrowsePageHit) => string | RouteLocationRaw | undefined
		server: (hit: BrowsePageHit) => string | RouteLocationRaw
		organization: (organizationId: string) => string | RouteLocationRaw
	}

	serverPings?: Readonly<Ref<Record<string, number | undefined>>>
	serverModpackContent?: (hit: BrowsePageHit) => ServerModpackContent | undefined

	display?: {
		mode: Readonly<Ref<BrowsePageDisplayMode>>
		cycle: () => void
	}
	preferences?: {
		advancedFiltersCollapsed: Ref<boolean>
		dismissedPhotosensitivityWarning: Ref<boolean>
	}
	filtersMenuOpen?: Ref<boolean>
	offline?: Readonly<Ref<boolean>>
	loadingComponent?: Component

	onHover?: (hit: BrowsePageHit) => void
	onHoverEnd?: () => void
	onContextMenu?: (event: MouseEvent, hit: BrowsePageHit) => void
}

export const [injectBrowsePageManager, provideBrowsePageManager] =
	createContext<BrowsePageManagerContext>('BrowsePageLayoutV2', 'browsePageManagerContext')
