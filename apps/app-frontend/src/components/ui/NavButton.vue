<template>
	<component
		:is="isLink ? RouterLink : 'button'"
		:to="isLink ? to : undefined"
		v-bind="$attrs"
		:disabled="isLink ? undefined : disabled"
		:active-class="isLink && isSubpage ? '' : undefined"
		:class="{
			'router-link-active': isPrimary && isPrimary(route),
			'subpage-active': isSubpage && isSubpage(route),
			disabled: disabled,
		}"
		class="nav-button border-none text-primary cursor-pointer w-12 rounded-full h-12 flex items-center justify-center text-2xl transition-[transform,opacity,background-color,color] bg-transparent hover:bg-button-bg hover:text-contrast active:scale-95 disabled:active:scale-100"
		@click="onClick"
		:data-glass-host="liquidGlassActive ? '' : undefined"
		:data-glass-kind="liquidGlassActive ? 'icon' : undefined"
		:data-glass-filled-icon="liquidGlassActive && liquidGlassFilledIcons ? '' : undefined"
	>
		<GlassLayer
			v-if="liquidGlassActive"
			material="clear"
			:tint="0.18"
			:blur="2"
			:optics="{ dispersion: 0.2, frostMix: 0.74, saturation: 1.5 }"
			pull
		/>
		<slot />
	</component>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { GlassLayer } from '@modrinth/ui/src/vendor/liquid-glass/glass-layer'
import {
	liquidGlassActive,
	liquidGlassFilledIcons,
} from '@modrinth/ui/src/vendor/liquid-glass/glass-mode'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()

type RouteFunction = (route: RouteLocationNormalizedLoaded) => boolean

const props = withDefaults(
	defineProps<{
		to: (() => void) | string
		isPrimary?: RouteFunction
		isSubpage?: RouteFunction
		highlightOverride?: boolean
		disabled?: boolean
	}>(),
	{
		disabled: false,
	},
)

const isLink = computed(() => typeof props.to === 'string')

function onClick() {
	if (typeof props.to === 'function') {
		props.to()
	}
}

defineOptions({
	inheritAttrs: false,
})
</script>

<style scoped>
.nav-button {
	position: relative;
	isolation: isolate;

	&::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border: 1px solid transparent;
		border-radius: 50%;
		background: var(--color-button-bg-selected);
		opacity: 0;
		scale: 0.72;
		transition:
			opacity 0.22s var(--ease-out-expo),
			scale 0.22s var(--ease-out-expo),
			border-color 0.22s ease;
	}

	&:hover,
	&:focus-visible {
		background-color: color-mix(in srgb, var(--color-brand) 20%, transparent);
	}

	&:hover::before,
	&:focus-visible::before {
		background: var(--brand-gradient-button, var(--surface-4));
		border-color: var(--brand-gradient-border, var(--surface-5));
		opacity: 1;
		scale: 1;
	}

	&:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-brand) 65%, transparent);
		outline-offset: 2px;
	}
}

.router-link-active,
.subpage-active {
	color: var(--color-button-text-selected);
	background-color: color-mix(in srgb, var(--color-brand) 22%, transparent);

	&::before {
		background: var(--brand-gradient-button, var(--color-button-bg-selected));
		border-color: var(
			--brand-gradient-border,
			color-mix(in srgb, var(--color-brand) 42%, transparent)
		);
		opacity: 1;
		scale: 1;
		box-shadow:
			inset 0 1px 0 rgb(255 255 255 / 0.22),
			0 2px 10px color-mix(in srgb, var(--color-brand) 16%, transparent);
		-webkit-backdrop-filter: blur(12px) saturate(1.35);
		backdrop-filter: blur(12px) saturate(1.35);
	}
}

.subpage-active {
	background: transparent;
}
</style>
