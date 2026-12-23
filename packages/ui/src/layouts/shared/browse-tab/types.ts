import type { Labrinth } from '@modrinth/api-client'
import type { Component, Ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

export type BrowseHit = Labrinth.Search.v3.ResultSearchProject

export interface BrowseTags {
	gameVersions: Labrinth.Tags.v2.GameVersion[]
	loaders: Labrinth.Tags.v2.Loader[]
	categories: Labrinth.Tags.v2.Category[]
}

export type BrowseSearchResults = Pick<Labrinth.Search.v3.SearchResults, 'hits' | 'total_hits'>

export interface BrowseSearchQueryOptions {
	queryKey: readonly unknown[]
	queryFn: () => Promise<BrowseSearchResults>
	staleTime?: number
	networkMode?: 'online' | 'always' | 'offlineFirst'
}

export type BrowseDisplayMode = 'list' | 'grid' | 'gallery'

export interface BrowseProjectTypeLink {
	label: string
	href: string
	shown?: boolean
}

export interface BrowseTarget {
	name: string
	iconSrc?: string | null
	tintBy?: string | null
	isMedal?: boolean
	serverId?: string | null
	gameVersion?: string | null
	loader?: string | null
	heading?: string
	warning?: string
	back: {
		to: string | RouteLocationRaw
		label: string
	}
}

export interface BrowseSelectedProject {
	id: string
	name: string
	iconUrl?: string | null
}

export interface BrowseSelection {
	projects: Readonly<Ref<BrowseSelectedProject[]>>
	installing: Readonly<Ref<boolean>>
	clear: () => void
	installAndBack: () => Promise<boolean>
	discardAndBack: () => Promise<void>
}

export type BrowseInstallState =
	| 'idle'
	| 'selected'
	| 'selected-dependency'
	| 'validating'
	| 'installing'
	| 'installed'

export interface BrowseInstallCapability {
	state: (hit: BrowseHit) => BrowseInstallState | null
	run: (hit: BrowseHit) => void | Promise<void>
	removable?: (hit: BrowseHit) => boolean
	remove?: (hit: BrowseHit) => void | Promise<void>
	removeLabel?: string
	idleLabel?: (hit: BrowseHit) => string
	idleIcon?: Component
	chooseVersion?: {
		available: (hit: BrowseHit) => boolean
		run: (hit: BrowseHit) => void | Promise<void>
		prefetch?: (hit: BrowseHit) => void
	}
}

export interface BrowseToggle {
	id: string
	label: string
	model: Ref<boolean>
}

export interface BrowseLockedFilterMessages {
	gameVersion?: string
	modLoader?: string
	environment?: string
	syncButton?: string
	providedBy?: string
	gameVersionShaderMessage?: string
}

export interface CardAction {
	key: string
	label: string
	icon: Component
	iconClass?: string
	hoverLabel?: string
	hoverIcon?: Component
	hoverColor?: 'brand' | 'red' | 'green'
	disabled?: boolean
	color?: 'brand' | 'red' | 'green'
	type?: 'standard' | 'outlined' | 'transparent'
	circular?: boolean
	tooltip?: string
	/**
	 * Install progress for the card's own bar: a number (0-1) once an install
	 * job reports one, null while installing with no percent known yet,
	 * undefined when the card has nothing to show. Only the install action
	 * ever sets it.
	 */
	installProgress?: number | null
	onClick: () => void | Promise<void>
	dropdown?: {
		label: string
		hidden?: boolean
		onClick: () => void | Promise<void>
		onHover?: () => void
	}
}

/**
 * Where a card's project can be installed from, when Discover lists two
 * platforms at once. Two options draw a small toggle before the install
 * button (pick the one to install from); a single option draws a badge
 * naming the only platform the project is on.
 */
export interface CardSourceOption {
	key: string
	label: string
	icon: Component
	/** Icon colour, so each platform keeps its own. */
	iconClass?: string
	active: boolean
	onSelect: () => void
}

export interface CardSources {
	label: string
	options: CardSourceOption[]
}

export interface ServerModpackContent {
	name: string
	icon?: string
	onclick?: () => void
	showCustomModpackTooltip: boolean
}
