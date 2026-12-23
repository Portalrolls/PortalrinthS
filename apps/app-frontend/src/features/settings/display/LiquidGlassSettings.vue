<script setup lang="ts">
import { computed, ref } from 'vue'
import { Toggle } from '@modrinth/ui'
import { GlassLayer } from '@modrinth/ui/src/vendor/liquid-glass/glass-layer'
import {
	LIQUID_GLASS_QUALITY,
	liquidGlassAdvanced,
	liquidGlassEnabled,
	liquidGlassFilledIcons,
	liquidGlassQuality,
	liquidGlassShape,
	liquidGlassSupported,
	setLiquidGlass,
	setLiquidGlassAdvanced,
	setLiquidGlassFilledIcons,
	setLiquidGlassQuality,
	setLiquidGlassShape,
	type LiquidGlassAdvanced,
	type LiquidGlassQuality,
	type LiquidGlassShape,
} from '@modrinth/ui/src/vendor/liquid-glass/glass-mode'

const enabled = computed({ get: () => liquidGlassEnabled.value, set: setLiquidGlass })
const filledIcons = computed({
	get: () => liquidGlassFilledIcons.value,
	set: setLiquidGlassFilledIcons,
})
const shape = computed({ get: () => liquidGlassShape.value, set: setLiquidGlassShape })
const quality = computed({ get: () => liquidGlassQuality.value, set: setLiquidGlassQuality })
const expanded = ref(false)
const shapes: { id: LiquidGlassShape; label: string }[] = [
	{ id: 'squircle', label: 'Squircle' },
	{ id: 'circle', label: 'Круг' },
	{ id: 'rounded-square', label: 'Скруглённый квадрат' },
	{ id: 'square', label: 'Квадрат' },
	{ id: 'pill', label: 'Капсула' },
	{ id: 'hexagon', label: 'Шестиугольник' },
	{ id: 'diamond', label: 'Ромб' },
	{ id: 'drop', label: 'Капля' },
	{ id: 'leaf', label: 'Лист' },
	{ id: 'ticket', label: 'Билет' },
]
const qualityOptions = (Object.keys(LIQUID_GLASS_QUALITY) as LiquidGlassQuality[]).map((id) => ({
	id,
	...LIQUID_GLASS_QUALITY[id],
}))
const resolution = computed({
	get: () => Math.round(liquidGlassAdvanced.value.resolutionScale * 100),
	set: (value: number) => setLiquidGlassAdvanced({ resolutionScale: value / 100 }),
})
const controls: {
	key: keyof Pick<
		LiquidGlassAdvanced,
		| 'dispersion'
		| 'thickness'
		| 'refraction'
		| 'blur'
		| 'frost'
		| 'saturation'
		| 'tint'
		| 'rim'
		| 'reflection'
		| 'caustic'
		| 'shadow'
	>
	label: string
	hint: string
	step?: number
}[] = [
	{ key: 'dispersion', label: 'Дисперсия', hint: 'Разделение цветов на гранях стекла', step: 0.05 },
	{ key: 'thickness', label: 'Толщина', hint: 'Глубина и ширина стеклянной кромки', step: 0.05 },
	{
		key: 'refraction',
		label: 'Преломление',
		hint: 'Насколько сильно изгибается изображение под стеклом',
		step: 0.05,
	},
	{ key: 'blur', label: 'Размытие', hint: 'Сила размытия фона', step: 0.05 },
	{
		key: 'frost',
		label: 'Матовая поверхность',
		hint: 'Баланс матового и прозрачного стекла',
		step: 0.05,
	},
	{ key: 'saturation', label: 'Насыщенность', hint: 'Насыщенность цветов под стеклом', step: 0.05 },
	{ key: 'tint', label: 'Тонировка', hint: 'Плотность собственного оттенка стекла', step: 0.05 },
	{ key: 'rim', label: 'Свет кромки', hint: 'Блики и объём по краям', step: 0.05 },
	{
		key: 'reflection',
		label: 'Отражение',
		hint: 'Отражения окружения на поверхности; заметно увеличивают нагрузку на GPU',
		step: 0.05,
	},
	{ key: 'caustic', label: 'Каустика', hint: 'Мягкие световые переливы внутри стекла', step: 0.05 },
	{ key: 'shadow', label: 'Тень', hint: 'Мягкость и выраженность тени', step: 0.05 },
]
function updateControl(key: (typeof controls)[number]['key'], value: number): void {
	setLiquidGlassAdvanced({ [key]: value } as Partial<LiquidGlassAdvanced>)
}
const animation = computed({
	get: () => liquidGlassAdvanced.value.animation,
	set: (value: boolean) => setLiquidGlassAdvanced({ animation: value }),
})
const pointerLight = computed({
	get: () => liquidGlassAdvanced.value.pointerLight,
	set: (value: boolean) => setLiquidGlassAdvanced({ pointerLight: value }),
})
const lensEnabled = computed({
	get: () => liquidGlassAdvanced.value.lensEnabled,
	set: (value: boolean) => setLiquidGlassAdvanced({ lensEnabled: value }),
})
</script>

<template>
	<section class="liquid-glass-settings mt-6 flex flex-col gap-3">
		<div class="flex items-center justify-between gap-4">
			<div class="min-w-0">
				<h2 class="m-0 text-lg font-semibold text-contrast">Liquid Glass</h2>
				<p class="m-0 mt-1 text-secondary">
					Единый стеклянный стиль для карточек, панелей, меню и элементов управления.
				</p>
			</div>
			<Toggle id="liquid-glass-mode" v-model="enabled" />
		</div>

		<div
			v-if="enabled"
			class="liquid-glass-settings__panel flex flex-col gap-4 rounded-2xl border border-solid border-surface-5 p-3"
		>
			<div class="flex flex-col gap-2">
				<div class="flex items-center justify-between gap-3">
					<h3 class="m-0 text-sm font-semibold text-contrast">Качество Liquid Glass</h3>
					<span class="text-xs text-secondary"
						>{{ Math.round(liquidGlassAdvanced.resolutionScale * 100) }}%</span
					>
				</div>
				<div class="liquid-glass-quality-grid" role="group" aria-label="Качество Liquid Glass">
					<button
						v-for="item in qualityOptions"
						:key="item.id"
						type="button"
						class="liquid-glass-quality"
						:class="{ 'liquid-glass-quality--active': quality === item.id }"
						:aria-pressed="quality === item.id"
						@click="quality = item.id"
					>
						<span class="liquid-glass-quality__name">{{ item.label }}</span>
						<span class="liquid-glass-quality__scale">{{ Math.round(item.scale * 100) }}%</span>
					</button>
				</div>
				<p class="m-0 text-xs text-secondary">
					{{ LIQUID_GLASS_QUALITY[quality].description }}. Чем выше разрешение, тем чётче
					преломление и тем больше нагрузка на GPU.
				</p>
			</div>

			<div class="liquid-glass-preview">
				<div class="liquid-glass-preview__glow" />
				<button
					data-glass-preview
					data-glass-host
					type="button"
					class="liquid-glass-preview__button"
				>
					<GlassLayer
						material="clear"
						:tint="0.2"
						:blur="2"
						:optics="{
							dispersion: 0.16,
							frostMix: 0.72,
							saturation: 1.4,
							cursorLight: false,
							mirror: 0,
							reflection: 0,
						}"
						:pull="false"
					/>
					<span>Liquid Glass</span>
				</button>
				<button
					data-glass-preview
					data-glass-host
					type="button"
					class="liquid-glass-preview__button liquid-glass-preview__button--accent"
				>
					<GlassLayer
						material="clear"
						:tint="0.2"
						:blur="2"
						:optics="{
							dispersion: 0.16,
							frostMix: 0.72,
							saturation: 1.4,
							cursorLight: false,
							mirror: 0,
							reflection: 0,
						}"
						:pull="false"
					/>
					<span>Portalrinth</span>
				</button>
			</div>

			<div class="flex items-center justify-between gap-4">
				<div class="min-w-0">
					<h3 class="m-0 text-sm font-semibold text-contrast">Форма элементов</h3>
					<p class="m-0 mt-1 text-xs text-secondary">Скругления стеклянных кнопок и навигации.</p>
				</div>
				<select v-model="shape" class="liquid-glass-native-select" aria-label="Форма элементов">
					<option v-for="item in shapes" :key="item.id" :value="item.id">{{ item.label }}</option>
				</select>
			</div>

			<div class="flex items-center justify-between gap-4">
				<div class="min-w-0">
					<h3 class="m-0 text-sm font-semibold text-contrast">Стеклянная подложка иконок</h3>
					<p class="m-0 mt-1 text-xs text-secondary">
						Добавляет мягкий материал за одиночными иконками.
					</p>
				</div>
				<Toggle id="liquid-glass-filled-icons" v-model="filledIcons" />
			</div>

			<div class="liquid-glass-advanced">
				<button
					type="button"
					class="liquid-glass-advanced__toggle"
					:aria-expanded="expanded"
					@click="expanded = !expanded"
				>
					<span class="flex min-w-0 flex-col text-left">
						<span class="text-sm font-semibold text-contrast">Расширенные настройки</span>
						<span class="text-xs text-secondary">Оптика, разрешение, освещение и поведение</span>
					</span>
					<svg viewBox="0 0 24 24" aria-hidden="true" :class="{ 'is-open': expanded }">
						<path d="m6 9 6 6 6-6" />
					</svg>
				</button>
				<div v-if="expanded" class="liquid-glass-advanced__body">
					<div class="liquid-glass-range">
						<div class="flex items-center justify-between gap-3">
							<label for="glass-resolution" class="text-sm font-medium text-contrast"
								>Точная настройка разрешения</label
							>
							<output>{{ resolution }}%</output>
						</div>
						<input
							id="glass-resolution"
							v-model.number="resolution"
							type="range"
							min="35"
							max="150"
							step="5"
						/>
						<p class="m-0 text-xs text-secondary">
							35–150% от базового разрешения дисплея. Изменение применяется сразу.
						</p>
					</div>

					<div class="liquid-glass-lens">
						<div class="flex items-center justify-between gap-4">
							<div>
								<p class="m-0 text-sm font-semibold text-contrast">Линзовое искажение</p>
								<p class="m-0 mt-1 text-xs text-secondary">
									Фон преломляется и слегка увеличивается внутри стекла.
								</p>
							</div>
							<Toggle id="liquid-glass-lens" v-model="lensEnabled" />
						</div>
						<div v-if="lensEnabled" class="liquid-glass-lens__controls">
							<div class="liquid-glass-range">
								<div class="flex items-center justify-between gap-3">
									<label for="glass-lens-strength" class="text-sm font-medium text-contrast"
										>Сила линзы</label
									>
									<output>{{ liquidGlassAdvanced.lensStrength.toFixed(2) }}</output>
								</div>
								<input
									id="glass-lens-strength"
									:value="liquidGlassAdvanced.lensStrength"
									type="range"
									min="0"
									max="2"
									step="0.05"
									@input="
										setLiquidGlassAdvanced({
											lensStrength: Number(($event.target as HTMLInputElement).value),
										})
									"
								/>
								<p class="m-0 text-xs text-secondary">
									Насколько сильно изображение смещается у краёв.
								</p>
							</div>
							<div class="liquid-glass-range">
								<div class="flex items-center justify-between gap-3">
									<label for="glass-lens-depth" class="text-sm font-medium text-contrast"
										>Глубина линзы</label
									>
									<output>{{ Math.round(liquidGlassAdvanced.lensDepth * 100) }}%</output>
								</div>
								<input
									id="glass-lens-depth"
									:value="liquidGlassAdvanced.lensDepth"
									type="range"
									min="0.05"
									max="1"
									step="0.01"
									@input="
										setLiquidGlassAdvanced({
											lensDepth: Number(($event.target as HTMLInputElement).value),
										})
									"
								/>
								<p class="m-0 text-xs text-secondary">
									Ширина области, в которой работает преломление.
								</p>
							</div>
							<div class="liquid-glass-range">
								<div class="flex items-center justify-between gap-3">
									<label for="glass-lens-magnification" class="text-sm font-medium text-contrast"
										>Увеличение фона</label
									>
									<output>{{ liquidGlassAdvanced.lensMagnification.toFixed(2) }}×</output>
								</div>
								<input
									id="glass-lens-magnification"
									:value="liquidGlassAdvanced.lensMagnification"
									type="range"
									min="1"
									max="1.5"
									step="0.01"
									@input="
										setLiquidGlassAdvanced({
											lensMagnification: Number(($event.target as HTMLInputElement).value),
										})
									"
								/>
								<p class="m-0 text-xs text-secondary">
									1× — без увеличения; выше — эффект выпуклой линзы.
								</p>
							</div>
						</div>
					</div>

					<div v-for="control in controls" :key="control.key" class="liquid-glass-range">
						<div class="flex items-center justify-between gap-3">
							<label :for="'glass-' + control.key" class="text-sm font-medium text-contrast">{{
								control.label
							}}</label>
							<output>{{ liquidGlassAdvanced[control.key].toFixed(2) }}</output>
						</div>
						<input
							:id="'glass-' + control.key"
							:value="liquidGlassAdvanced[control.key]"
							type="range"
							min="0"
							max="2"
							:step="control.step ?? 0.05"
							@input="updateControl(control.key, Number(($event.target as HTMLInputElement).value))"
						/>
						<p class="m-0 text-xs text-secondary">{{ control.hint }}</p>
					</div>

					<div class="flex flex-col gap-3 border-t border-surface-5 pt-3">
						<div class="flex items-center justify-between gap-4">
							<div>
								<p class="m-0 text-sm font-medium text-contrast">Анимации стекла</p>
								<p class="m-0 mt-1 text-xs text-secondary">
									Плавное движение, реакции на нажатия и переходы.
								</p>
							</div>
							<Toggle id="liquid-glass-animation" v-model="animation" />
						</div>
						<div class="flex items-center justify-between gap-4">
							<div>
								<p class="m-0 text-sm font-medium text-contrast">Свет от курсора</p>
								<p class="m-0 mt-1 text-xs text-secondary">
									Дополнительные блики при наведении и взаимодействии.
								</p>
							</div>
							<Toggle id="liquid-glass-pointer-light" v-model="pointerLight" />
						</div>
					</div>
				</div>
			</div>

			<p v-if="!liquidGlassSupported" class="m-0 text-xs text-secondary">
				WebGL2 недоступен. Используется облегчённый CSS-режим; часть оптических параметров будет
				недоступна.
			</p>
		</div>
	</section>
</template>

<style scoped>
.liquid-glass-settings__panel {
	background: color-mix(in srgb, var(--color-surface-2, #20232b) 78%, transparent);
	box-shadow:
		inset 0 1px 0 rgb(255 255 255 / 0.08),
		0 12px 30px rgb(0 0 0 / 0.08);
}
.liquid-glass-quality-grid {
	display: grid;
	grid-template-columns: repeat(5, minmax(0, 1fr));
	gap: 6px;
}
.liquid-glass-quality {
	display: flex;
	min-width: 0;
	flex-direction: column;
	align-items: center;
	gap: 3px;
	padding: 9px 4px;
	border: 1px solid var(--color-surface-5);
	border-radius: 12px;
	color: var(--color-secondary);
	background: color-mix(in srgb, var(--color-surface-3) 68%, transparent);
	transition:
		background 160ms ease,
		border-color 160ms ease,
		color 160ms ease,
		transform 160ms ease;
}
.liquid-glass-quality:hover {
	transform: translateY(-1px);
	color: var(--color-contrast);
}
.liquid-glass-quality--active {
	color: var(--color-contrast);
	border-color: var(--color-brand);
	background: color-mix(in srgb, var(--color-brand) 16%, var(--color-surface-3));
	box-shadow:
		inset 0 1px 0 rgb(255 255 255 / 0.12),
		0 3px 12px color-mix(in srgb, var(--color-brand) 14%, transparent);
}
.liquid-glass-quality__name {
	font-size: 11px;
	font-weight: 650;
}
.liquid-glass-quality__scale {
	font-size: 10px;
	opacity: 0.72;
	font-variant-numeric: tabular-nums;
}
.liquid-glass-preview {
	position: relative;
	isolation: isolate;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 12px;
	min-height: 92px;
	overflow: hidden;
	padding: 18px;
	border-radius: 16px;
	background: linear-gradient(125deg, #151a28, #29243b 52%, #152c40);
}
.liquid-glass-preview__glow {
	position: absolute;
	z-index: -1;
	inset: -35%;
	background:
		radial-gradient(ellipse at 24% 32%, rgb(230 65 100 / 0.65), transparent 38%),
		radial-gradient(ellipse at 78% 70%, rgb(66 152 255 / 0.62), transparent 36%);
	filter: blur(18px);
}
.liquid-glass-preview__button {
	position: relative;
	isolation: isolate;
	display: inline-flex;
	min-height: 42px;
	align-items: center;
	justify-content: center;
	overflow: hidden;
	padding: 0 17px;
	border: 1px solid rgb(255 255 255 / 0.32);
	border-radius: 13px;
	color: white;
	font-size: 13px;
	font-weight: 650;
	background: rgb(255 255 255 / 0.1);
	box-shadow:
		inset 0 1px 0 rgb(255 255 255 / 0.28),
		0 6px 16px rgb(0 0 0 / 0.18);
	transition:
		transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1),
		background 180ms ease;
}
.liquid-glass-preview__button:active {
	transform: scale(0.97);
}
.liquid-glass-preview__button--accent {
	background: linear-gradient(125deg, rgb(193 18 31 / 0.75), rgb(88 56 142 / 0.55));
}
.liquid-glass-native-select {
	max-width: 58%;
	min-width: 0;
	padding: 7px 10px;
	border: 1px solid var(--color-surface-5);
	border-radius: 10px;
	color: var(--color-contrast);
	background: var(--color-surface-3);
	font-size: 12px;
}
.liquid-glass-advanced {
	overflow: hidden;
	border: 1px solid var(--color-surface-5);
	border-radius: 14px;
	background: color-mix(in srgb, var(--color-surface-3) 55%, transparent);
}
.liquid-glass-advanced__toggle {
	display: flex;
	width: 100%;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 13px;
	text-align: left;
}
.liquid-glass-advanced__toggle svg {
	width: 17px;
	height: 17px;
	flex: none;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.8;
	transition: transform 180ms ease;
}
.liquid-glass-advanced__toggle svg.is-open {
	transform: rotate(180deg);
}
.liquid-glass-advanced__body {
	display: flex;
	flex-direction: column;
	gap: 17px;
	padding: 2px 13px 14px;
}
.liquid-glass-range {
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.liquid-glass-lens {
	display: flex;
	flex-direction: column;
	gap: 13px;
	padding: 12px;
	border: 1px solid var(--color-surface-5);
	border-radius: 12px;
	background: color-mix(in srgb, var(--color-surface-2) 55%, transparent);
}
.liquid-glass-lens__controls {
	display: flex;
	flex-direction: column;
	gap: 14px;
	padding-top: 2px;
}
.liquid-glass-range output {
	color: var(--color-secondary);
	font-size: 12px;
	font-variant-numeric: tabular-nums;
}
.liquid-glass-range input[type='range'] {
	width: 100%;
	accent-color: var(--color-brand);
	cursor: pointer;
}
@media (max-width: 520px) {
	.liquid-glass-quality-grid {
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 4px;
	}
	.liquid-glass-quality {
		padding: 8px 2px;
	}
	.liquid-glass-quality__name {
		font-size: 10px;
	}
}
@media (prefers-reduced-motion: reduce) {
	.liquid-glass-quality,
	.liquid-glass-preview__button,
	.liquid-glass-advanced__toggle svg {
		transition: none;
	}
}
</style>
