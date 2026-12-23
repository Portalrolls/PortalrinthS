<script setup lang="ts">
import { DropdownIcon } from '@modrinth/assets'
import { reactive } from 'vue'

import { IconButton } from '#ui/components/base/buttons'

import { GlassLayer } from '../../vendor/liquid-glass/glass-layer'
import { liquidGlassActive } from '../../vendor/liquid-glass/glass-mode'

const props = defineProps({
	collapsible: {
		type: Boolean,
		default: false,
	},
	defaultCollapsed: {
		type: Boolean,
		default: false,
	},
	noAutoBody: {
		type: Boolean,
		default: false,
	},
})

const state = reactive({
	collapsed: props.defaultCollapsed,
})

function toggleCollapsed() {
	state.collapsed = !state.collapsed
}
</script>

<template>
	<div
		class="card"
		:data-glass-host="liquidGlassActive ? '' : undefined"
		:data-glass-kind="liquidGlassActive ? 'card' : undefined"
		style="--glass-tint: var(--color-surface-3)"
	>
		<!-- A card's glass keeps still under the pointer (no swell, no pull): the content stays readable. -->
		<GlassLayer
			v-if="liquidGlassActive"
			material="clear"
			:tint="0.18"
			:blur="3"
			:optics="{
				dispersion: 0.1,
				frostMix: 0.76,
				saturation: 1.35,
				mirror: 0,
				reflection: 0,
				rim: 0,
				fresnel: 0,
				inner: 0,
				caustic: 0,
				borderAlpha: 0,
				outlineAlpha: 0,
				cursorLight: false,
			}"
			:swell="false"
			:pull="false"
		/>
		<div v-if="!!$slots.header || collapsible" class="header">
			<slot name="header"></slot>
			<div v-if="collapsible" class="ml-auto flex flex-wrap gap-2">
				<IconButton label="Toggle details" @click="toggleCollapsed">
					<DropdownIcon :style="{ transform: `rotate(${state.collapsed ? 0 : 180}deg)` }" />
				</IconButton>
			</div>
		</div>
		<slot v-if="!state.collapsed" />
	</div>
</template>

<style scoped>
.header {
	display: flex;

	& :deep(h1, h2, h3, h4) {
		margin-block: 0;
	}

	&:not(:last-child) {
		margin-bottom: var(--gap-lg);
	}
}
</style>
