import {
	Transition,
	computed,
	defineComponent,
	h,
	onBeforeUnmount,
	ref,
	useId,
	watch,
	watchPostEffect,
	type HTMLAttributes,
	type PropType,
	type Slot,
	type SlotsType,
} from 'vue'
import { GlassLayer, useGlassStyles, type GlassOptics } from './glass-layer'
import { useIslandShape } from './glass-dynamic-island-motion'

export type GlassDynamicIslandMode = 'idle' | 'notification' | 'music' | 'loading'

export type GlassDynamicIslandProps = {
	mode?: GlassDynamicIslandMode
	title?: string
	description?: string
	/** Each new activity starts compact unless controlled with v-model:expanded. */
	expanded?: boolean
	defaultExpanded?: boolean
	'onUpdate:expanded'?: (expanded: boolean) => void
	/** The player reports intent. Bind it to your own media source. */
	playing?: boolean
	defaultPlaying?: boolean
	'onUpdate:playing'?: (playing: boolean) => void
	/** Loading percentage. Null or omitted for an unknown total. */
	progress?: number | null
	labels?: Partial<Record<GlassDynamicIslandMode | 'play' | 'pause' | 'complete', string>>
	tint?: number
	blur?: number
	optics?: GlassOptics
	backdrop?: string
	live?: boolean
	className?: string
} & Omit<HTMLAttributes, 'className'>

export type GlassDynamicIslandState = {
	mode: GlassDynamicIslandMode
	expanded: boolean
	playing: boolean
	progress: number | null
	collapse: () => void
	togglePlayback: () => void
}

const words = {
	idle: 'Standby',
	notification: 'Notification',
	music: 'Now playing',
	loading: 'Loading',
	play: 'Play',
	pause: 'Pause',
	complete: 'Complete',
}
const surface: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.24,
	refraction: 1.75,
	dispersion: 0.12,
	rimShine: 0.09,
	tintColor: '#010103',
	saturation: 1.1,
	shadow: 0,
	mirror: 0.12,
	light: 0.12,
}
const CSS = `
@keyframes glass-island-wave{0%,100%{transform:scaleY(.2)}42%{transform:scaleY(1)}72%{transform:scaleY(.43)}}
@keyframes glass-island-spin{to{transform:rotate(360deg)}}
@keyframes glass-island-split{0%{opacity:0;transform:translateX(-58px) scale(.55)}45%{opacity:1}78%{transform:translateX(2px) scale(1.03)}100%{opacity:1;transform:none}}
[data-glass-island]{transform-origin:50% 0}
[data-island-exit]{position:absolute;inset:0;pointer-events:none!important}
[data-island-exit] *{pointer-events:none!important}
[data-island-activity]{transform-origin:50% 18px}
[data-island-layout]{
  transform-origin:50% 0;
  transform:scale(calc(.2 + var(--island-grow) * .8));
  filter:blur(calc(5px - 5px * var(--island-opacity)))
}
[data-island-layout][inert] *{pointer-events:none!important}
[data-island-wave] span{height:var(--level)}
[data-island-wave=paused] span{height:13%}
@media (prefers-reduced-motion:no-preference){
  [data-glass-island]{transition:scale .28s cubic-bezier(.22,1.45,.42,1)}
  [data-glass-island][data-held]{scale:1.05;transition:scale .26s ease-out}
  [data-glass-island][data-expanded=true][data-held]{scale:.985}
  [data-island-wave=playing] span{animation:glass-island-wave .75s ease-in-out infinite alternate}
  [data-island-spinner]{animation:glass-island-spin .9s linear infinite}
  [data-island-arc]{transition:stroke-dashoffset .16s linear}
  .glass-island-enter-active{transition:opacity .24s .135s ease-out,filter .3s .12s ease-out,transform .42s .09s cubic-bezier(.2,.8,.28,1.08)}
  .glass-island-leave-active{transition:opacity .15s ease-out,filter .18s ease-out,transform .22s cubic-bezier(.2,.6,.4,1)}
  .glass-island-enter-from,.glass-island-leave-to{opacity:0;filter:blur(6px);transform:scale(.46)}
  [data-island-companion]{animation:glass-island-split .4s .215s cubic-bezier(.25,.6,.38,1) both}
}
@media (forced-colors:active){
  [data-glass-island] canvas,[data-island-companion] canvas{visibility:hidden}
  [data-glass-island],[data-island-companion]{outline:1px solid CanvasText}
  [data-island-wave] span{background:CanvasText}
}
`

const grow = 'var(--island-grow)'
const morph = (a: number, b: number) => 'calc(' + a + 'px + ' + (b - a) + 'px * ' + grow + ')'
const icon = { viewBox: '0 0 24 24', 'aria-hidden': true, fill: 'currentColor', class: 'size-5' }
const controls =
	'cursor-pointer rounded-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current'

function wave(playing: boolean) {
	return h(
		'span',
		{
			'data-island-wave': playing ? 'playing' : 'paused',
			class: 'flex size-full items-center justify-between',
			style: { color: 'var(--island-wave-color,#ff8575)' },
		},
		[29, 47, 72, 55, 87, 70, 48, 63, 43, 24].map((level, i) =>
			h('span', {
				class: 'w-[7.5%] rounded-full bg-current',
				style: {
					'--level': level + '%',
					opacity: 0.62 + level / 250,
					animationDelay: -i * 0.23 + 's',
					animationDuration: 0.4 + (i % 4) * 0.09 + 's',
				},
			}),
		),
	)
}

function ring(progress: number | null) {
	return h(
		'svg',
		{
			viewBox: '0 0 44 44',
			fill: 'none',
			stroke: 'currentColor',
			'stroke-width': 3.5,
			class: 'size-full text-[#399eff]',
			'data-island-spinner': progress === null ? '' : undefined,
		},
		[
			h('circle', { cx: 22, cy: 22, r: 20, opacity: 0.27 }),
			h('circle', {
				cx: 22,
				cy: 22,
				r: 20,
				pathLength: 100,
				transform: 'rotate(-90 22 22)',
				'stroke-linecap': 'round',
				'stroke-dasharray': 100,
				'data-island-arc': '',
				style: {
					strokeDashoffset: 100 - (progress ?? 32),
					visibility: progress === 0 ? 'hidden' : 'visible',
				},
			}),
			progress === 100
				? h('path', {
						d: 'm14 22 6 6 11-12',
						'stroke-linejoin': 'round',
						'stroke-linecap': 'round',
					})
				: progress !== null &&
					h(
						'text',
						{
							x: 22,
							y: 26,
							'text-anchor': 'middle',
							stroke: 'none',
							fill: 'currentColor',
							'font-size': 12,
							'font-weight': 650,
							style: { opacity: 'var(--island-opacity)' },
						},
						Math.floor(progress) + '%',
					),
		],
	)
}

// A departing activity keeps its last rendered content for the short blur,
// but loses interaction, accessibility and layout ownership immediately.
function retire(element: Element) {
	element.setAttribute('inert', '')
	element.setAttribute('aria-hidden', 'true')
	element.setAttribute('data-island-exit', '')
}

export const GlassDynamicIsland = defineComponent({
	name: 'GlassDynamicIsland',
	props: {
		mode: { type: String as PropType<GlassDynamicIslandMode>, default: 'idle' },
		title: String,
		description: String,
		expanded: { type: Boolean, default: undefined },
		defaultExpanded: Boolean,
		playing: { type: Boolean, default: undefined },
		defaultPlaying: Boolean,
		progress: [Number, null] as PropType<number | null>,
		labels: Object as PropType<GlassDynamicIslandProps['labels']>,
		tint: { type: Number, default: 0.977 },
		blur: { type: Number, default: 5 },
		optics: Object as PropType<GlassOptics>,
		backdrop: String,
		live: Boolean,
		className: String,
	},
	slots: Object as SlotsType<
		Partial<
			Record<'icon' | 'default' | 'actions' | 'idle' | 'companion', Slot<GlassDynamicIslandState>>
		>
	>,
	emits: {
		'update:expanded': (_value: boolean) => true,
		'update:playing': (_value: boolean) => true,
	},
	setup(props, { emit, slots }) {
		useGlassStyles('glass-dynamic-island', CSS)
		const { host, body, hold } = useIslandShape()
		const trigger = ref<HTMLButtonElement>()
		const panelId = useId()
		const open = ref(props.defaultExpanded)
		const active = ref(props.defaultPlaying)
		const expanded = computed(() => props.mode !== 'idle' && (props.expanded ?? open.value))
		const playing = computed(() => props.playing ?? active.value)
		const optics = computed(() => ({ ...surface, ...props.optics }))
		const setExpanded = (value: boolean) => {
			if (value === expanded.value || props.mode === 'idle') return
			if (props.expanded === undefined) open.value = value
			emit('update:expanded', value)
		}
		const collapse = () => setExpanded(false)
		function togglePlayback() {
			const value = !playing.value
			if (props.playing === undefined) active.value = value
			emit('update:playing', value)
		}

		let press: { id: number; x: number; y: number } | undefined
		let timer: number | undefined
		let handled = false
		function release() {
			clearTimeout(timer)
			host.value?.removeAttribute('data-held')
			press = undefined
		}
		function down(event: PointerEvent) {
			if (!event.isPrimary || event.button !== 0) return
			handled = false
			press = { id: event.pointerId, x: event.clientX, y: event.clientY }
			trigger.value?.setPointerCapture(event.pointerId)
			host.value?.setAttribute('data-held', '')
			if (!expanded.value)
				timer = window.setTimeout(() => {
					if (!press || expanded.value) return
					handled = true
					hold()
					host.value?.removeAttribute('data-held')
					setExpanded(true)
				}, 285)
		}
		function move(event: PointerEvent) {
			if (press?.id !== event.pointerId || handled) return
			const drag = press.y - event.clientY
			const dx = Math.abs(event.clientX - press.x)
			if (Math.max(dx, Math.abs(drag)) < 9) return
			clearTimeout(timer)
			host.value?.removeAttribute('data-held')
			if (Math.abs(drag) > 20 && Math.abs(drag) > dx) {
				handled = true
				setExpanded(drag < 0)
			}
		}
		function up(event: PointerEvent) {
			if (press?.id !== event.pointerId) return
			if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 9) handled = true
			release()
		}
		function click(event: MouseEvent) {
			if (!handled || event.detail === 0) setExpanded(!expanded.value)
			handled = false
		}
		onBeforeUnmount(release)
		watch(
			() => props.mode,
			() => {
				release()
				open.value = props.defaultExpanded
			},
		)
		watch([() => props.mode, expanded], ([mode, now], [previous]) => {
			if ((mode !== previous || !now) && host.value?.contains(document.activeElement)) {
				const target = mode === 'idle' ? host.value : trigger.value
				target?.focus({ preventScroll: true })
			}
		})
		watchPostEffect((cleanup) => {
			const el = host.value
			if (!el || !expanded.value) return
			const outside = (e: PointerEvent) => {
				if (e.isPrimary && e.button === 0 && !e.composedPath().includes(el)) collapse()
			}
			document.addEventListener('pointerdown', outside)
			cleanup(() => document.removeEventListener('pointerdown', outside))
		})
		function keydown(event: KeyboardEvent) {
			if (event.key !== 'Escape' || !expanded.value || event.defaultPrevented || event.isComposing)
				return
			event.preventDefault()
			event.stopPropagation()
			collapse()
		}

		return () => {
			const { mode, description, tint, blur } = props
			const labels = { ...words, ...props.labels }
			const idle = mode === 'idle'
			const music = mode === 'music'
			const loading = mode === 'loading'
			const large = expanded.value
			const progress =
				loading && props.progress != null && Number.isFinite(props.progress)
					? Math.min(100, Math.max(0, props.progress))
					: null
			const done = progress === 100
			const title = props.title || labels[done ? 'complete' : mode]
			const scope = {
				mode,
				expanded: large,
				playing: playing.value,
				progress,
				collapse,
				togglePlayback,
			}
			const label = [title, description, done && title !== labels.complete && labels.complete]
				.filter(Boolean)
				.join(', ')
			const frost = 'blur(' + Math.max(0, blur) + 'px) saturate(120%)'
			const fallback = {
				background:
					'color-mix(in srgb, ' +
					optics.value.tintColor +
					' ' +
					Math.min(100, Math.max(0, tint * 100)) +
					'%, transparent)',
				backdropFilter: frost,
				WebkitBackdropFilter: frost,
			}
			const paired = !!slots.companion && !large && !idle
			const layer = {
				tint,
				blur,
				optics: optics.value,
				live: props.live,
				backdrop: props.backdrop,
				swell: false,
			}
			const art = music ? 58 : 44
			const footer =
				!idle &&
				(slots.default?.(scope) ??
					(music &&
						h(
							'button',
							{
								type: 'button',
								class: [controls, 'mx-auto grid size-12 place-items-center hover:bg-current/15'],
								'aria-label': playing.value ? labels.pause : labels.play,
								onClick: togglePlayback,
							},
							[
								h('svg', icon, [
									h('path', { d: playing.value ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3v18l15-9z' }),
								]),
							],
						)))
			const actions = !idle && slots.actions?.(scope)
			const activity = h(
				'div',
				{
					key: mode,
					'data-island-activity': '',
					class: 'flex w-full justify-center',
				},
				[
					h(
						'div',
						{
							'data-island-layout': '',
							inert: !large,
							'aria-hidden': !large,
							class: 'shrink-0',
							style: { width: 'min(100cqw, 374px)', opacity: 'var(--island-opacity)' },
						},
						!idle
							? [
									h(
										'div',
										{
											class: [
												'flex items-center gap-2.5 pe-5 @max-[290px]:pe-3 @max-[245px]:gap-1 @max-[245px]:pe-2',
												music
													? 'h-[90px] ps-[90px] @max-[290px]:ps-[69px]'
													: 'h-[84px] ps-[76px] @max-[290px]:ps-[58px] @max-[245px]:ps-[51px]',
											],
										},
										[
											h(
												'div',
												{
													'aria-hidden': true,
													class: [
														'flex min-w-0 flex-1 gap-0.5 text-start',
														music ? 'flex-col' : 'flex-col-reverse',
													],
												},
												[
													h(
														'span',
														{
															class:
																'truncate text-[16px] leading-5 font-semibold tracking-tight @max-[290px]:text-sm',
														},
														title,
													),
													description &&
														h(
															'span',
															{
																class:
																	'truncate text-[14px] leading-[18px] font-medium text-[#adadaf] @max-[290px]:text-xs @max-[245px]:text-[11px]',
															},
															description,
														),
												],
											),
											actions
												? h('div', { class: 'pointer-events-auto shrink-0' }, actions)
												: h('span', {
														class: ['shrink-0', music || loading ? 'w-11 @max-[290px]:w-8' : 'w-3'],
													}),
										],
									),
									footer &&
										h(
											'div',
											{ class: 'pointer-events-auto px-6 pb-3.5 @max-[290px]:px-3' },
											footer,
										),
								]
							: [],
					),
					idle
						? h('div', { class: 'absolute inset-0 grid place-items-center' }, slots.idle?.(scope))
						: h(
								'span',
								{
									'data-island-art': '',
									'aria-hidden': true,
									class: [
										'absolute grid aspect-square place-items-center overflow-hidden bg-white/15',
										mode === 'notification' ? 'rounded-full' : 'rounded-[22%]',
									],
									style: {
										width: 'min(' + morph(23, art) + ', 17cqw)',
										insetInlineStart: 'min(' + morph(7, 20) + ', 5.7cqw)',
										top: morph(compactCenter, music ? 45 : 42),
										translate: '0 -50%',
									},
								},
								slots.icon?.(scope) ?? [
									h('svg', icon, [
										h('path', {
											d: music
												? 'M9 3v12a4 4 0 1 0 2 3.46V8l9-2V1z'
												: loading
													? 'M11 19V8l-4 4-2-2 7-7 7 7-2 2-4-4v11z'
													: 'M4 3h16q2 0 2 2v12q0 2-2 2H9l-6 4v-4q-1 0-1-2V5q0-2 2-2',
										}),
									]),
								],
							),
					!idle &&
						h(
							'span',
							{
								'aria-hidden': true,
								class: 'absolute grid aspect-square place-items-center',
								style: {
									width: 'min(' + morph(music ? 24 : 21, music ? 37 : 44) + ', 16cqw)',
									insetInlineEnd: 'min(' + morph(9, music ? 26 : 20) + ', 6cqw)',
									top: morph(compactCenter, music ? 45 : 42),
									translate: '0 -50%',
									opacity: actions ? 'calc(1 - var(--island-opacity))' : 1,
								},
							},
							[
								music
									? wave(playing.value)
									: loading
										? ring(progress)
										: h('span', { class: 'size-2.5 rounded-full bg-[#41cd73]' }),
							],
						),
				],
			)
			return h(
				'div',
				{
					class: [
						'pointer-events-none relative flex w-full min-w-0 justify-center',
						props.className,
					],
					style: {
						containerType: 'inline-size',
						'--island-grow': large ? 1 : 0,
						'--island-opacity': large ? 1 : 0,
					},
				},
				[
					paired &&
						h(
							'div',
							{
								'data-glass-host': '',
								'data-island-companion': '',
								class:
									'pointer-events-auto absolute top-0 left-1/2 ml-[51px] grid h-[36.85px] w-[62px] place-items-center overflow-hidden rounded-full text-white @max-[226px]:hidden',
								style: fallback,
							},
							[h(GlassLayer, { ...layer, slack: 64 }), slots.companion?.(scope)],
						),
					h(
						'div',
						{
							ref: host,
							'data-glass-host': '',
							'data-glass-island': mode,
							'data-expanded': String(large),
							'data-companion': paired ? '' : undefined,
							tabindex: -1,
							onKeydown: keydown,
							class:
								'pointer-events-auto relative isolate max-w-full overflow-hidden text-white select-none data-[glass-tone=light]:text-neutral-950 @max-[226px]:left-0!',
							style: {
								...fallback,
								width:
									'var(--island-width,' +
									(large ? 'min(100%,374px)' : idle ? '94.85px' : '150.18px') +
									')',
								height: 'var(--island-height,' + (large ? 'auto' : '36.85px') + ')',
								borderRadius: 'var(--island-radius,' + (large ? '47.9px' : '18.425px') + ')',
								left: 'var(--island-offset,0px)',
								filter: 'drop-shadow(0 3px 7px #090a1426) drop-shadow(0 12px 16px #090a1414)',
							},
						},
						[
							h(GlassLayer, { ...layer, slack: { x: 176, y: 176 } }),
							!idle &&
								h('button', {
									ref: trigger,
									type: 'button',
									'aria-expanded': large,
									'aria-controls': panelId,
									'aria-label': label,
									style: { borderRadius: 'inherit', maxHeight: music ? '90px' : '84px' },
									class: [
										controls,
										'absolute inset-0 size-full [touch-action:pan-x_pinch-zoom] [-webkit-touch-callout:none]',
									],
									onPointerdown: down,
									onPointermove: move,
									onPointerup: up,
									onPointercancel: release,
									onLostpointercapture: release,
									onClick: click,
									onContextmenu: (e: Event) => e.preventDefault(),
								}),
							h('div', { ref: body, id: panelId, class: 'pointer-events-none relative w-full' }, [
								h(Transition, { name: 'glass-island', onBeforeLeave: retire }, () => activity),
							]),
						],
					),
					h('span', { role: 'status', class: 'sr-only' }, label),
					loading &&
						h('span', {
							role: 'progressbar',
							class: 'sr-only',
							'aria-label': title,
							'aria-valuemin': 0,
							'aria-valuemax': 100,
							'aria-valuenow': progress,
						}),
				],
			)
		}
	},
})

const compactCenter = 36.85 / 2
export default GlassDynamicIsland
