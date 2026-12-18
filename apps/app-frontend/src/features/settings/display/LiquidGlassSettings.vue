<script setup lang="ts">
import { computed } from 'vue'
import { Toggle } from '@modrinth/ui'
import { GlassLayer } from '@modrinth/ui/src/vendor/liquid-glass/glass-layer'
import {
	liquidGlassEnabled,
	liquidGlassFilledIcons,
	liquidGlassShape,
	liquidGlassSupported,
	setLiquidGlass,
	setLiquidGlassFilledIcons,
	setLiquidGlassShape,
	type LiquidGlassShape,
} from '@modrinth/ui/src/vendor/liquid-glass/glass-mode'

const enabled = computed({ get: () => liquidGlassEnabled.value, set: setLiquidGlass })
const filledIcons = computed({
	get: () => liquidGlassFilledIcons.value,
	set: setLiquidGlassFilledIcons,
})
const shape = computed({ get: () => liquidGlassShape.value, set: setLiquidGlassShape })
const shapes: { id: LiquidGlassShape; label: string }[] = [
	{ id: 'squircle', label: 'Squircle' },
	{ id: 'circle', label: 'Circle' },
	{ id: 'rounded-square', label: 'Rounded square' },
	{ id: 'square', label: 'Square' },
	{ id: 'pill', label: 'Pill' },
	{ id: 'hexagon', label: 'Hexagon' },
	{ id: 'diamond', label: 'Diamond' },
	{ id: 'drop', label: 'Drop' },
	{ id: 'leaf', label: 'Leaf' },
	{ id: 'ticket', label: 'Ticket' },
]
</script>

<template>
	<section class="liquid-glass-settings mt-6 flex flex-col gap-3">
		<div class="flex items-center justify-between gap-4">
			<div class="min-w-0">
				<h2 class="m-0 text-lg font-semibold text-contrast">Liquid Glass</h2>
				<p class="m-0 mt-1 text-secondary">
					Backdrop refraction, soft frost and chromatic dispersion on interactive surfaces.
				</p>
			</div>
			<Toggle id="liquid-glass-mode" v-model="enabled" />
		</div>

		<div v-if="enabled" class="flex flex-col gap-3 rounded-2xl border border-solid border-surface-5 bg-surface-2 p-3">
			<div class="flex items-center justify-between gap-3">
				<h3 class="m-0 text-sm font-semibold text-contrast">Shape</h3>
				<span class="text-xs text-secondary">Live preview</span>
			</div>
			<div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
				<button
					v-for="item in shapes"
					:key="item.id"
					type="button"
					class="glass-shape-option flex items-center gap-2 rounded-xl border border-solid border-surface-5 bg-surface-3 p-2 text-left text-sm text-primary"
					:class="{ 'glass-shape-option--selected': shape === item.id }"
					:aria-pressed="shape === item.id"
					@click="shape = item.id"
				>
					<span
						data-glass-preview
						class="grid size-8 shrink-0 place-items-center border border-white/30 bg-brand/25 text-xs font-semibold text-contrast shadow-sm"
						:class="'shape-' + item.id"
					>Ag</span>
					{{ item.label }}
				</button>
			</div>

			<div class="glass-preview-stage flex flex-wrap items-center gap-3 rounded-xl p-4">
				<button data-glass-preview data-glass-host type="button" class="glass-preview-button">
					<GlassLayer material="clear" :tint="0.2" :blur="2" :optics="{ dispersion: 0.14, frostMix: 0.78, saturation: 1.5 }" pull />
					<span>Preview button</span>
				</button>
				<button data-glass-preview data-glass-host type="button" class="glass-preview-icon" aria-label="Preview icon">
					<GlassLayer material="clear" pull />
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 14.8 9.2 21 12l-6.2 2.8L12 21l-2.8-6.2L3 12l6.2-2.8L12 3Z" /></svg>
				</button>
				<button data-glass-preview data-glass-host type="button" class="glass-preview-button glass-preview-button--accent">
					<GlassLayer material="clear" :tint="0.22" :blur="2" :optics="{ dispersion: 0.14, frostMix: 0.78, saturation: 1.5 }" pull />
					Install
				</button>
			</div>

			<div class="flex items-center justify-between gap-4">
				<div class="min-w-0">
					<h3 class="m-0 text-sm font-semibold text-contrast">Filled icon glass</h3>
					<p class="m-0 mt-1 text-xs text-secondary">
						Adds a tinted glass surface behind icon-only controls.
					</p>
				</div>
				<Toggle id="liquid-glass-filled-icons" v-model="filledIcons" />
			</div>
			<p v-if="!liquidGlassSupported" class="m-0 text-xs text-secondary">
				WebGL2 is unavailable. The controls keep their CSS glass fallback.
			</p>
		</div>
	</section>
</template>

<style scoped>
.glass-shape-option { transition: border-color 140ms ease, background 140ms ease; }
.glass-shape-option--selected { border-color: var(--color-brand); background: color-mix(in srgb, var(--color-brand) 12%, transparent); }
.glass-preview-stage {
	background:
		radial-gradient(circle at 18% 25%, rgb(230 80 110 / .75), transparent 34%),
		radial-gradient(circle at 78% 70%, rgb(80 130 230 / .75), transparent 38%),
		linear-gradient(135deg, #242b3b, #10131d);
}
.glass-preview-button, .glass-preview-icon {
	position: relative; isolation: isolate; overflow: hidden;
	display: inline-flex; min-height: 38px; align-items: center; justify-content: center;
	gap: 8px; padding: 0 16px; color: white; font-weight: 600;
	border: 1px solid rgb(255 255 255 / .35);
	background: rgb(255 255 255 / .14);
	-webkit-backdrop-filter: blur(16px) saturate(1.6); backdrop-filter: blur(16px) saturate(1.6);
	box-shadow: inset 0 1px 0 rgb(255 255 255 / .3), 0 5px 16px rgb(0 0 0 / .2);
	transition: transform 160ms ease, background 160ms ease;
}
.glass-preview-button:active, .glass-preview-icon:active { transform: scale(.96); }
.glass-preview-icon { width: 40px; padding: 0; }
.glass-preview-icon svg { width: 18px; fill: currentColor; }
.glass-preview-button--accent { background: linear-gradient(120deg, color-mix(in srgb, var(--color-brand) 78%, white 8%), color-mix(in srgb, var(--color-brand) 52%, #241b42)); }
</style>
