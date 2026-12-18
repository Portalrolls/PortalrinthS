<template>
        <SmartClickable class="w-full project-card-container">
                <template v-if="link" #clickable>
                        <AutoLink
                                :to="link"
                                class="rounded-xl no-outline no-click-animation custom-focus-indicator"
                                @mouseenter="$emit('mouseenter')"
                                @mouseleave="$emit('mouseleave')"
                        ></AutoLink>
                </template>
                <div
                        v-if="layout === 'grid'"
                         :class="[baseCardStyle, 'flex flex-col', { 'card-haze': haze }]"
                        :style="[{ '--glass-tint': 'var(--color-surface-3)' }, hazeStyle]"
                        :data-glass-host="liquidGlassActive ? '' : undefined"
                        :data-glass-kind="liquidGlassActive ? 'card' : undefined"
                >
                        <GlassLayer v-if="liquidGlassActive" material="clear" :tint="0.18" :blur="3" :optics="{ dispersion: 0.1, frostMix: 0.76, saturation: 1.35, mirror: 0, reflection: 0, rim: 0, fresnel: 0, inner: 0, caustic: 0, borderAlpha: 0, outlineAlpha: 0, cursorLight: false }" :swell="false" :pull="false" />
                        <div
                                :style="{ '--_project-color': cssColor }"
                                class="relative bg-project-gradient overflow-clip aspect-[2/1] w-full border-0 border-b-[1px] border-solid border-surface-4"
                                :class="{ 'mc-frame-banner': framed }"
                        >
                                <img
                                        v-if="banner"
                                        :src="banner"
                                        alt=""
                                        class="absolute w-full h-full inset-0 object-cover object-center"
                                />
                                <img
                                        v-else-if="!bannerPureColor"
                                        src="https://cdn.modrinth.com/landing-new/landing.webp"
                                        alt=""
                                        class="absolute w-full h-full inset-0 object-cover object-center placeholder-banner scale-[200%]"
                                />
                        </div>
                        <div class="p-4 flex flex-col gap-3 grow">
                                <div class="flex gap-3">
                                        <Avatar :src="iconUrl" size="96px" class="project-card__icon ease-brightness" no-shadow />
                                        <div class="flex flex-col gap-2 w-full">
                                                <div class="grid grid-cols-[1fr_auto] gap-4">
                                                        <div class="flex flex-col gap-1">
                                                                <div class="flex gap-2 items-center">
                                                                        <ProjectCardTitle :title="title" compact />
                                                                        <ProjectCardAuthor v-if="author" :author="author" />
                                                                        <ProjectStatusBadge v-if="status" :status="status" class="text-sm" />
                                                                </div>
                                                                <div class="m-0 font-normal line-clamp-2">
                                                                        {{ summary }}
                                                                </div>
                                                        </div>
                                                </div>
                                        </div>
                                </div>
                                <div class="flex gap-2 shrink-0 empty:hidden smart-clickable:allow-pointer-events">
                                        <slot name="actions" />
                                </div>
                                <div class="mt-auto flex flex-col gap-3 flex-wrap overflow-hidden justify-between grow">
                                        <div class="flex items-center gap-1 flex-wrap overflow-hidden">
                                                <template v-if="isServerProject">
                                                        <ServerOnlinePlayers
                                                                v-if="serverOnlinePlayers !== undefined"
                                                                :online="serverOnlinePlayers"
                                                                :status-online="serverStatusOnline"
                                                                :hide-label="true"
                                                        />
                                                        <ServerRecentPlays
                                                                v-if="serverRecentPlays !== undefined"
                                                                :recent-plays="serverRecentPlays"
                                                                :hide-label="true"
                                                        />
                                                        <ServerPing v-if="serverPing && serverStatusOnline" :ping="serverPing" />
                                                        <ServerRegion
                                                                v-if="serverRegion"
                                                                :region="serverRegion"
                                                                class="smart-clickable:allow-pointer-events"
                                                        />
                                                </template>
                                                <ProjectCardEnvironment v-if="environment" :environment="environment" />
                                                <ProjectCardTags
                                                        v-if="tags"
                                                        :tags="tags"
                                                        :exclude-loaders="excludeLoaders"
                                                        :deprioritized-tags="deprioritizedTags"
                                                        :modpack="projectTypes?.includes('modpack')"
                                                        :max-tags="(maxTags || 6) + (!!environment ? 0 : 1)"
                                                />
                                                <ServerModpackContent
                                                        v-if="serverModpackContent"
                                                        :name="serverModpackContent.name"
                                                        :icon="serverModpackContent.icon"
                                                        :onclick="serverModpackContent.onclick"
                                                        :show-custom-modpack-tooltip="serverModpackContent.showCustomModpackTooltip"
                                                        class="text-primary"
                                                />
                                        </div>
                                        <div
                                                v-if="downloads !== undefined || followers !== undefined"
                                                class="flex items-center gap-3 justify-between flex-wrap"
                                        >
                                                <div class="flex items-center gap-3 no-wrap flex-wrap">
                                                        <ProjectCardStats :downloads="downloads" :followers="followers" />
                                                </div>
                                                <ProjectCardDate v-if="date && autoDisplayDate" :type="autoDisplayDate" :date="date" />
                                        </div>
                                </div>
                        </div>
                </div>
                <div
                        v-else
                        :class="[
                                baseCardStyle,
                                'p-4 grid grid-project-card-list gap-x-3 gap-y-2',
                                { 'has-actions': !!$slots.actions, 'card-haze': haze },
                        ]"
                        :style="[{ '--glass-tint': 'var(--color-surface-3)' }, hazeStyle]"
                        :data-glass-host="liquidGlassActive ? '' : undefined"
                        :data-glass-kind="liquidGlassActive ? 'card' : undefined"
                >
                        <GlassLayer v-if="liquidGlassActive" material="clear" :tint="0.16" :blur="2.5" :optics="{ dispersion: 0.1, frostMix: 0.78, saturation: 1.45 }" :swell="false" :pull="false" />
                        <Avatar
                                :src="iconUrl"
                                size="100px"
                                class="project-card__icon grid-project-card-list__icon ease-brightness"
                                no-shadow
                        />
                        <div class="flex flex-col gap-2 grid-project-card-list__info">
                                <div class="flex gap-2 items-center">
                                        <ProjectCardTitle :title="title" />
                                        <ProjectCardAuthor v-if="author" :author="author" />
                                        <ProjectStatusBadge v-if="status" :status="status" />
                                </div>
                                <div class="project-card-summary m-0 font-normal line-clamp-2">
                                        {{ summary }}
                                </div>
                        </div>

                        <!--
                                The screenshot preview, when the launcher asks for one: the first
                                gallery picture in a Minecraft-style frame, or the project's icon
                                colours in the same frame when there is no picture to show.
                        -->
                        <div
                                v-if="preview || previewFrameColor"
                                class="mc-frame grid-project-card-list__preview"
                                :style="previewFrameColor ? { '--_project-color': previewFrameColor } : undefined"
                        >
                                <div class="mc-frame__window" :class="{ 'bg-project-gradient': !preview }">
                                        <img v-if="preview" :src="preview" alt="" loading="lazy" class="mc-frame__image" />
                                </div>
                        </div>

                        <div
                                v-if="!!$slots.actions"
                                class="flex gap-1 shrink-0 ml-auto empty:hidden smart-clickable:allow-pointer-events grid-project-card-list__actions"
                        >
                                <slot name="actions" />
                        </div>
                        <div
                                class="flex flex-col gap-3 items-end shrink-0 ml-auto empty:hidden grid-project-card-list__stats"
                                :class="{ 'mt-3': !!$slots.actions }"
                        >
                                <div
                                        v-if="downloads !== undefined || followers !== undefined"
                                        class="flex items-center gap-3"
                                >
                                        <ProjectCardStats :downloads="downloads" :followers="followers" />
                                </div>
                                <ProjectCardDate v-if="date && autoDisplayDate" :type="autoDisplayDate" :date="date" />
                        </div>
                        <div class="mt-auto flex items-center gap-3 grid-project-card-list__tags">
                                <div class="flex items-center gap-2 w-full">
                                        <template v-if="isServerProject">
                                                <ServerOnlinePlayers
                                                        v-if="serverOnlinePlayers !== undefined"
                                                        :online="serverOnlinePlayers"
                                                        :status-online="serverStatusOnline"
                                                        :hide-label="true"
                                                />
                                                <ServerRecentPlays
                                                        v-if="serverRecentPlays !== undefined"
                                                        :recent-plays="serverRecentPlays"
                                                        :hide-label="true"
                                                />
                                        </template>
                                        <div class="flex items-center gap-1">
                                                <template v-if="isServerProject">
                                                        <ServerPing v-if="serverPing && serverStatusOnline" :ping="serverPing" />
                                                        <ServerRegion
                                                                v-if="serverRegion"
                                                                :region="serverRegion"
                                                                class="smart-clickable:allow-pointer-events"
                                                        />
                                                </template>
                                                <ProjectCardEnvironment v-if="environment" :environment="environment" />
                                                <ProjectCardTags
                                                        v-if="tags"
                                                        :tags="tags"
                                                        :extra-tags="extraTags"
                                                        :exclude-loaders="excludeLoaders"
                                                        :deprioritized-tags="deprioritizedTags"
                                                        :modpack="projectTypes?.includes('modpack')"
                                                        :max-tags="(maxTags || (!!$slots.actions ? 4 : 5)) + (!!environment ? 0 : 1)"
                                                />
                                        </div>
                                        <ServerModpackContent
                                                v-if="serverModpackContent"
                                                :name="serverModpackContent.name"
                                                :icon="serverModpackContent.icon"
                                                :onclick="serverModpackContent.onclick"
                                                :show-custom-modpack-tooltip="serverModpackContent.showCustomModpackTooltip"
                                                class="text-primary"
                                        />
                                </div>
                        </div>
                </div>
        </SmartClickable>
</template>

<script setup lang="ts">
import { GlassLayer } from '../../../vendor/liquid-glass/glass-layer'
import { liquidGlassActive } from '../../../vendor/liquid-glass/glass-mode'
import type { ProjectStatus } from '@modrinth/utils'
import dayjs from 'dayjs'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

import { AutoLink, Avatar } from '../../base'
import { SmartClickable } from '../../base/index.ts'
import ProjectStatusBadge from '../ProjectStatusBadge.vue'
import ServerModpackContent from '../server/ServerModpackContent.vue'
import ServerOnlinePlayers from '../server/ServerOnlinePlayers.vue'
import ServerPing from '../server/ServerPing.vue'
import ServerRecentPlays from '../server/ServerRecentPlays.vue'
import ServerRegion from '../server/ServerRegion.vue'
import ProjectCardAuthor from './ProjectCardAuthor.vue'
import ProjectCardDate from './ProjectCardDate.vue'
import ProjectCardEnvironment, {
        type ProjectCardEnvironmentValue,
} from './ProjectCardEnvironment.vue'
import ProjectCardStats from './ProjectCardStats.vue'
import ProjectCardTags from './ProjectCardTags.vue'
import ProjectCardTitle from './ProjectCardTitle.vue'

defineEmits<{
        mouseenter: []
        mouseleave: []
}>()

const props = defineProps<{
        layout: 'list' | 'grid'
        link?: string | RouteLocationRaw | (() => void)
        iconUrl?: string
        title: string
        author?: {
                name: string
                link?: string
                /** The author's picture. Absent, a placeholder is drawn in its place. */
                avatar?: string | null
                /** Whether the author is an organization, whose picture is square. */
                organization?: boolean
        }
        summary?: string
        /** The kinds the project is, for those that get a chip of their own. */
        projectTypes?: string[]
        tags?: string[]
        allTags?: string[]
        deprioritizedTags?: string[]
        excludeLoaders?: boolean
        downloads?: number
        followers?: number
        dateUpdated?: string
        datePublished?: string
        displayedDate?: 'updated' | 'published'
        serverRegion?: string
        serverOnlinePlayers?: number
        serverStatusOnline?: boolean
        serverRecentPlays?: number
        serverPing?: number
        serverModpackContent?: {
                name: string
                icon?: string
                onclick?: () => void
                showCustomModpackTooltip?: boolean
        }
        isServerProject?: boolean
        banner?: string
        /** Show only the project colour where the banner would be, without the placeholder picture. */
        bannerPureColor?: boolean
        /** Give the banner area the bevelled Minecraft-style frame. */
        framed?: boolean
        /** A screenshot preview drawn in a Minecraft-style frame beside the info (list layout). */
        preview?: string
        /** The project colour an empty preview frame keeps when there is no picture (icon colours). */
        previewColor?: string | number
        color?: string | number
        environment?: ProjectCardEnvironmentValue
        status?: ProjectStatus
        maxTags?: number
}>()

const baseCardStyle =
        'w-full h-full border-[1px] border-solid border-surface-4 overflow-hidden bg-surface-3 rounded-2xl transition-all smart-clickable:outline-on-focus smart-clickable:highlight-on-hover'

const updatedDate = computed(() =>
        props.dateUpdated ? dayjs(props.dateUpdated).toDate() : undefined,
)
const publishedDate = computed(() =>
        props.datePublished ? dayjs(props.datePublished).toDate() : undefined,
)

const autoDisplayDate = computed(() => {
        if (props.displayedDate) {
                return props.displayedDate
        } else if (props.dateUpdated) {
                return 'updated'
        } else if (props.datePublished) {
                return 'published'
        } else {
                return undefined
        }
})

const date = computed(() => {
        if (autoDisplayDate.value === 'updated') {
                return updatedDate.value
        } else if (autoDisplayDate.value === 'published') {
                return publishedDate.value
        }
        return undefined
})

const extraTags = computed(() => props.allTags?.filter((tag) => !props.tags?.includes(tag)))

/** A project colour, given as a string or a packed RGB number, as CSS. */
function toCssColor(value: string | number): string {
        if (typeof value === 'string') {
                return value
        }
        const color = value >>> 0
        const b = color & 0xff
        const g = (color & 0xff00) >>> 8
        const r = (color & 0xff0000) >>> 16
        return 'rgba(' + [r, g, b, 1].join(',') + ')'
}

const cssColor = computed(() => {
        if (props.color === undefined) {
                return props.color
        }
        return toCssColor(props.color)
})

const previewFrameColor = computed(() => {
        if (props.previewColor === undefined) {
                return undefined
        }
        return toCssColor(props.previewColor)
})

/**
 * The haze, when the preview frames are on: a soft wash of the project's
 * colour over the card surface, so the frame sits in coloured fog rather
 * than on bare grey.
 */
const haze = computed(() => !!props.framed && !!cssColor.value)
const hazeStyle = computed(() => (haze.value ? { '--_project-color': cssColor.value } : undefined))
</script>
<style scoped>
.no-outline {
        outline: none;
}

:deep(.project-card-container) {
        container-type: inline-size;
}

.grid-project-card-list {
        grid-template:
                'icon info preview stats'
                'icon info preview stats'
                'icon tags tags tags';
        grid-template-columns: auto 1fr auto auto;
}

.grid-project-card-list.has-actions {
        grid-template:
                'icon info preview actions'
                'icon info preview stats'
                'icon tags tags stats';
        grid-template-columns: auto 1fr auto auto;
}

.grid-project-card-list__icon {
        grid-area: icon;
}

.grid-project-card-list__preview {
        grid-area: preview;
        width: 160px;
        align-self: center;
        aspect-ratio: 16 / 9;
        overflow: hidden;
}

.grid-project-card-list__info {
        grid-area: info;
}

.grid-project-card-list__actions {
        grid-area: actions;
}

.grid-project-card-list__stats {
        grid-area: stats;
}

.grid-project-card-list__tags {
        grid-area: tags;
}

@container (width < 850px) {
        .project-card__icon {
                --_override-size: 64px;
        }

        /* The preview needs room the narrow cards do not have. */
        .grid-project-card-list__preview {
                display: none;
        }

        .grid-project-card-list {
                grid-template:
                        'icon info stats'
                        'icon info stats'
                        'tags tags tags';
                grid-template-columns: auto 1fr auto;
        }

        .grid-project-card-list.has-actions {
                grid-template:
                        'icon info actions'
                        'icon info stats'
                        'tags tags stats';
                grid-template-columns: auto 1fr auto;
        }
}

@container (width < 550px) {
        .project-card__icon {
                --_override-size: 64px;
        }

        .grid-project-card-list {
                grid-template:
                        'icon info'
                        'icon info'
                        'tags tags'
                        'stats stats';
                grid-template-columns: auto 1fr;
        }

        .grid-project-card-list.has-actions {
                grid-template:
                        'icon info'
                        'icon info'
                        'tags tags'
                        'stats stats'
                        'actions actions';
                grid-template-columns: auto 1fr;
        }

        .grid-project-card-list__stats,
        .grid-project-card-list__actions {
                @apply items-start w-full;
        }

        .grid-project-card-list__info {
                @apply gap-0.5;
        }

        .project-card-summary {
                @apply text-sm;
        }
}

/*noinspection CssUnresolvedCustomProperty*/
.bg-project-gradient {
        --_gradient-start: var(--_project-color, #000);
        --_gradient-end: var(--_project-color, #000);
        @supports (background-color: oklch(from var(--_project-color, #000) l c h)) {
                --_gradient-start: oklch(
                        from var(--_project-color, #000) calc(l * 0.8) calc(c * 0.8) calc(h + 15)
                );
                --_gradient-end: oklch(from var(--_project-color, #000) calc(l * 0.5) calc(c * 0.9) h);
        }
        background-color: var(--_gradient-start);
        background-image: linear-gradient(to bottom right, var(--_gradient-start), var(--_gradient-end));
}

.placeholder-banner {
        opacity: 0.7;
}

/*
 * A Minecraft-style frame: a heavy dark square outline with a light bevel
 * along the bottom-right of the window, squared corners, drawn around
 * whatever the frame holds — a screenshot or, empty, the project's icon
 * colours.
 */
.mc-frame {
        background-color: rgba(17, 12, 9, 0.92);
        padding: 4px;
        box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5);
}

.mc-frame__window {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
}

.mc-frame__window::after {
        content: '';
        position: absolute;
        inset: 0;
        pointer-events: none;
        box-shadow:
                inset -2px -2px 0 rgba(255, 255, 255, 0.4),
                inset 2px 2px 0 rgba(0, 0, 0, 0.3);
}

.mc-frame__image {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        image-rendering: pixelated;
}

/*
 * The haze: the card's own surface mixed with the project's colour, with a
 * soft glow of the same colour pooling in two corners — the frame sits in
 * coloured fog rather than on bare grey.
 */
.card-haze {
        background-color: color-mix(in oklab, var(--surface-3) 78%, var(--_project-color) 22%);
        background-image:
                radial-gradient(
                        70% 140% at 0% 100%,
                        color-mix(in oklab, var(--_project-color) 30%, transparent) 0%,
                        transparent 62%
                ),
                radial-gradient(
                        55% 110% at 100% 0%,
                        color-mix(in oklab, var(--_project-color) 18%, transparent) 0%,
                        transparent 60%
                );
}

/* The same dark outline and light bevel drawn over the grid card's banner. */
.mc-frame-banner::after {
        content: '';
        position: absolute;
        inset: 0;
        pointer-events: none;
        box-shadow:
                inset 0 0 0 3px rgba(17, 12, 9, 0.9),
                inset 3px 3px 0 rgba(0, 0, 0, 0.3),
                inset -3px -3px 0 rgba(255, 255, 255, 0.3);
}
</style>
