import { FieldError } from '@ui-sdk/vue/field'
import { Input, InputGroup, createInputController } from '@ui-sdk/vue/input'

import {
	computed,
	defineComponent,
	h,
	mergeProps,
	onMounted,
	onUnmounted,
	ref,
	Transition,
	watch,
	watchPostEffect,
	type ComponentPublicInstance,
	type PropType,
	type VNodeChild,
} from 'vue'
import type { PartProps } from './glass-parts'

import { GlassLayer, type GlassMaterial, type GlassOptics } from './glass-layer'

export type GlassInputSize = 'sm' | 'md' | 'lg'

export type GlassInputProps = {
	/** 32, 40 or 48 px tall. Default `md`. */
	size?: GlassInputSize
	/** Inside the glass, before the text: an icon, or text such as `https://`. Not part of the value. */
	start?: VNodeChild
	/** Inside the glass, after the text (before the droplet): an icon, or text such as `.com`. */
	end?: VNodeChild
	/** A clear button that pinches off the field's end as a droplet while there is text. Default `true`. */
	clearable?: boolean
	/** The clear button's accessible name. Write it in the page's language. Default `'Clear'`. */
	clearLabel?: string
	/** Shake from side to side when the value fails its check (a submit, or a Field's `invalid`); inside a Field the whole Field shakes, its label and message too. Default `true`. */
	shake?: boolean
	/** Glass look. Default `clear`: frosts and bends what is behind. `tinted` takes the field's own `bg-*` class. */
	material?: GlassMaterial
	/** Clear glass: how much tint covers the backdrop (0–1, default 0.74, as Search's). */
	tint?: number
	/** Clear glass: how much the backdrop is frosted, in px like CSS `blur()` (default 3.5, as Search's). */
	blur?: number
	/** Fine-tuning of the glass (see GlassOptics). */
	optics?: GlassOptics
	/** On the glass: its width (`w-80`, `w-full`; 18rem by default) and, for tinted glass, its `bg-*`. */
	className?: string
	/** On the native input inside. */
	inputClassName?: string
} & Omit<PartProps<typeof Input>, 'className' | 'size' | 'render'>

// Text is 16 px on a phone at every size, or iOS zooms the page in on focus.
const sizes: Record<GlassInputSize, { h: number; pad: number; text: string; icon: string }> = {
	sm: { h: 32, pad: 12, text: 'text-[16px] sm:text-[13px]', icon: '[&_svg]:size-3.5' },
	md: { h: 40, pad: 16, text: 'text-[16px] sm:text-sm', icon: '[&_svg]:size-4' },
	lg: { h: 48, pad: 18, text: 'text-[16px]', icon: '[&_svg]:size-[18px]' },
}

// Apart, the body ends this far from the host's end (× its height): the droplet, as tall as the
// field, and the engine's gap (DROPLET_GAP in glass-layer.ts, 0.25). The text's room closes by it.
const APART = 1.25

// Search's field glass: Button's glass with a frosted face that takes a quarter of the kit's
// light, a hairline of dark on its very edge, vivid colour through it and Card's shadow. The same
// values as OPTICS in glass-search.ts, so a field and a search field side by side are one material.
const OPTICS: GlassOptics = {
	outlineColor: '#000000',
	outlineAlpha: 0.13,
	outlineWidth: 0.85,
	inner: 0.25,
	reflection: 0.25,
	caustic: 0.25,
	rim: 0.75,
	mirror: 0.25,
	saturation: 2,
	shadow: 1.74,
	shadowSoftness: 4.17,
	shadowOffset: 1.82,
	shadowFlush: true,
}

// The look before the glass draws (first paint, and the permanent look without WebGL2).
const fallback: Record<GlassMaterial, string> = {
	// Text follows the glass's own tone once it draws, so it reads on any backdrop.
	clear:
		'border border-black/10 bg-white/70 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/70 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
	tinted: '',
}

const ease = 'ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none'

/**
 * The shake of a value that fails its check: these steps of `translateX` (px) in this long (ms),
 * each step on this curve (motion's easeIn). Lué Studio's numbers: do not tune them casually.
 */
export const INPUT_SHAKE = { x: [0, -2, 2, -2, 2, 0], ms: 200, ease: 'cubic-bezier(.42,0,1,1)' }

/**
 * GlassInputError's pill. It comes in from `from` on a spring (motion's `bounce` and
 * `visualDuration`), stays `hideAfter` ms, and goes to `leave` in `leave.ms` on `leave.ease`
 * (motion's easeOut). Lué Studio's numbers: do not tune them casually.
 */
export const INPUT_ERROR = {
	from: { y: 20, scale: 0.9, blur: 4 },
	spring: { bounce: 0.2, visualDuration: 0.2 },
	hideAfter: 2000,
	leave: { y: -20, scale: 1.4, blur: 12, ms: 300, ease: 'cubic-bezier(0,0,.58,1)' },
}

/**
 * motion's spring for `bounce` and `visualDuration`, as Web Animations take it: a `linear()` curve
 * and the time it takes to settle. Stiffness (2π / (1.2 × visualDuration))², damping
 * 2 × (1 − bounce) × √stiffness, mass 1: motion's own conversion. It overshoots (scale past 1, the
 * pill a little above its place), as motion's does.
 */
function springCurve({ bounce, visualDuration }: { bounce: number; visualDuration: number }) {
	const omega = (2 * Math.PI) / (visualDuration * 1.2)
	const zeta = Math.min(1, Math.max(0.05, 1 - bounce))
	const damped = omega * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta))
	const left = (t: number) =>
		Math.exp(-zeta * omega * t) *
		(Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t))
	// Settled once what is left of the way is under a thousandth, for good.
	const seconds = Math.log(1000 * Math.hypot(1, (zeta * omega) / damped)) / (zeta * omega)
	const steps = 48
	const points = Array.from({ length: steps + 1 }, (_, i) =>
		(i === steps ? 1 : 1 - left((seconds * i) / steps)).toFixed(4),
	)
	return { ms: Math.round(seconds * 1000), easing: `linear(${points.join(', ')})` }
}

const reduced = () =>
	typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Starts an animation on the frame it was asked for, as motion does (its time counts from that
 * frame's start), not on the next one, where Web Animations would begin it: a frame sooner.
 */
function now(animation: Animation) {
	const time = document.timeline.currentTime
	if (time !== null) animation.startTime = time
	return animation
}

export const GlassInput = defineComponent({
	name: 'GlassInput',
	inheritAttrs: false,
	props: {
		size: { type: String as PropType<GlassInputSize>, default: 'md' },
		start: null as unknown as PropType<VNodeChild>,
		end: null as unknown as PropType<VNodeChild>,
		clearable: { type: Boolean, default: true },
		clearLabel: { type: String, default: 'Clear' },
		shake: { type: Boolean, default: true },
		material: { type: String as PropType<GlassMaterial>, default: 'clear' },
		tint: { type: Number, default: 0.74 },
		blur: { type: Number, default: 3.5 },
		optics: Object as PropType<GlassOptics>,
		className: String,
		inputClassName: String,
		controller: Object as PropType<ReturnType<typeof createInputController>>,
		value: String,
		defaultValue: String,
		modelValue: String,
		disabled: Boolean,
		readOnly: { type: Boolean, default: undefined },
	},
	emits: ['valueChange', 'update:modelValue', 'update:value'],
	setup(props, { attrs, slots, emit, expose }) {
		const own = createInputController()
		const field = computed(() => props.controller ?? own)
		const typed = ref(!!props.defaultValue)
		const value = computed(() => props.modelValue ?? props.value)
		const glass = computed(() => ({
			...OPTICS,
			...props.optics,
			dark: { ...OPTICS.dark, ...props.optics?.dark },
		}))
		const clear = (event: MouseEvent) => {
			field.value.clear({ reason: 'clear-press', event })
			field.value.focus()
		}
		expose({ focus: () => field.value.focus(), controller: field })
		const host = ref<ComponentPublicInstance | null>(null)
		watchPostEffect((cleanup) => {
			const glass = host.value?.$el as HTMLElement | undefined
			const input = glass?.querySelector('input')
			const el = glass?.closest<HTMLElement>('[data-slot="field"]') ?? glass
			if (!el || !input || !props.shake) return
			let running: Animation | undefined
			const play = () => {
				if (reduced() || !el.animate) return
				if (running?.playState === 'running' && Number(running.currentTime ?? 0) < 60) return
				running?.cancel()
				running = now(
					el.animate(
						INPUT_SHAKE.x.map((x) => ({
							transform: `translateX(${x}px)`,
							easing: INPUT_SHAKE.ease,
						})),
						{ duration: INPUT_SHAKE.ms },
					),
				)
			}
			let was = input.getAttribute('aria-invalid') === 'true'
			const watch = new MutationObserver(() => {
				const now = input.getAttribute('aria-invalid') === 'true'
				if (now && !was) play()
				was = now
			})
			watch.observe(input, { attributes: true, attributeFilter: ['aria-invalid'] })
			input.addEventListener('invalid', play)
			cleanup(() => {
				watch.disconnect()
				input.removeEventListener('invalid', play)
				running?.cancel()
			})
		})

		return () => {
			const { clearable, clearLabel, material, tint, blur, disabled } = props
			const { class: classes, style, ...inputAttrs } = attrs
			const s = sizes[props.size]
			const width = /(^|\s)!?(w-|max-w-full)/.test([classes, props.className].join(' '))
				? ''
				: 'w-72 max-w-full'
			const readOnly = props.readOnly ?? (attrs.readonly != null && attrs.readonly !== false)
			const filled = value.value !== undefined ? value.value !== '' : typed.value
			const out = clearable && filled && !disabled && !readOnly
			const adorn = (value: VNodeChild) =>
				value &&
				h(
					'span',
					{ class: 'flex shrink-0 items-center whitespace-nowrap opacity-60 select-none' },
					[value],
				)
			return h(
				InputGroup,
				{
					ref: host,
					'data-glass-host': '',
					style: [
						{ height: s.h + 'px', paddingLeft: s.pad + 'px', paddingRight: s.pad + 'px' },
						style,
					],
					class: [
						'group/glass relative inline-flex shrink-0 cursor-text items-center gap-2 rounded-full has-[input:disabled]:cursor-not-allowed has-[input:disabled]:opacity-40',
						s.text,
						s.icon,
						width,
						fallback[material],
						classes,
						props.className,
					],
				},
				() => [
					h(GlassLayer, {
						material,
						tint,
						blur,
						swell: false,
						droplet: clearable ? (out ? 'apart' : 'merged') : 'none',
						optics: glass.value,
					}),
					adorn(slots.start?.() ?? props.start),
					h(
						Input,
						mergeProps(inputAttrs, {
							controller: field.value,
							value: value.value,
							defaultValue: props.defaultValue,
							disabled,
							readOnly,
							onValueChange: (next: string, details: unknown) => emit('valueChange', next, details),
							'onUpdate:modelValue': (next: string) => {
								typed.value = next !== ''
								emit('update:modelValue', next)
								emit('update:value', next)
							},
							class: [
								'h-full min-w-0 flex-1 bg-transparent font-medium outline-none placeholder:font-normal placeholder:text-current/50 disabled:cursor-not-allowed',
								props.inputClassName,
							],
						}),
					),
					adorn(slots.end?.() ?? props.end),
					clearable && [
						h('span', {
							'aria-hidden': true,
							class: ['-ml-2 shrink-0 transition-[width] duration-300', ease],
							style: { width: (out ? s.h * APART - s.pad / 2 : 0) + 'px' },
						}),
						h(
							'button',
							{
								type: 'button',
								'data-glass-drop': '',
								'aria-label': clearLabel,
								'aria-hidden': !out || undefined,
								tabindex: out ? 0 : -1,
								onClick: clear,
								disabled: !out,
								style: { width: s.h + 'px', height: s.h + 'px' },
								class: [
									'absolute top-1/2 -translate-y-1/2 grid cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]',
									material === 'clear' ? '-right-px' : 'right-0',
									!out && 'pointer-events-none',
								],
							},
							[
								h(
									'span',
									{
										'aria-hidden': true,
										class: [
											'grid place-items-center transition-[opacity,scale,filter]',
											ease,
											out
												? 'scale-100 opacity-70 blur-none delay-150 duration-300'
												: 'scale-[.4] opacity-0 blur-[6px] duration-150 motion-reduce:scale-100 motion-reduce:blur-none',
										],
									},
									[
										h(
											'svg',
											{
												viewBox: '0 0 24 24',
												fill: 'none',
												stroke: 'currentColor',
												'stroke-width': 2.25,
												'stroke-linecap': 'round',
											},
											[h('path', { d: 'M7 7l10 10M17 7 7 17' })],
										),
									],
								),
							],
						),
					],
				],
			)
		}
	},
})

export type GlassInputErrorProps = {
	/** When it shows, as UI SDK's FieldError takes it: a validity flag (`'valueMissing'`, `'typeMismatch'`…), `true` for an error of your own (with the Field's `invalid`), or left out for any problem. */
	match?: PartProps<typeof FieldError>['match']
	/** How long the pill stays before it goes up and out, in ms; `0` keeps it while the value is wrong. The message stays for screen readers either way. Default 2000. */
	hideAfter?: number
	/** Called with `true` as a pill comes in and `false` as the last one starts to go, on the same frame: the pill takes no room, so this is how what is below it makes room (a button under the field moves down). */
	onShownChange?: (shown: boolean) => void
	/** On the pill: its colours, say. */
	className?: string
}

const arrivals = new WeakMap<Element, Animation>()

// The visible pill may leave while the hidden error still describes the field.
function enter(node: Element) {
	if (!node.animate) return
	const { from, spring } = INPUT_ERROR
	const curve = springCurve(spring)
	const animation = reduced()
		? node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
		: now(
				node.animate(
					[
						{
							opacity: 0,
							transform: `translateY(${from.y}px) scale(${from.scale})`,
							filter: `blur(${from.blur}px)`,
						},
						{ opacity: 1, transform: 'translateY(0px) scale(1)', filter: 'blur(0px)' },
					],
					{ duration: curve.ms, easing: curve.easing },
				),
			)
	arrivals.set(node, animation)
}

function leave(node: Element, done: () => void) {
	if (!node.animate) return done()
	const { leave } = INPUT_ERROR
	const coming = arrivals.get(node)
	if (coming && coming.playState !== 'finished') coming.commitStyles?.()
	coming?.cancel()
	const out = reduced()
		? node.animate([{ opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' })
		: now(
				node.animate(
					[
						{
							opacity: 0,
							transform: `translateY(${leave.y}px) scale(${leave.scale})`,
							filter: `blur(${leave.blur}px)`,
						},
					],
					{ duration: leave.ms, easing: leave.ease, fill: 'forwards' },
				),
			)
	out.onfinish = done
	out.oncancel = done
}

export const GlassInputError = defineComponent({
	name: 'GlassInputError',
	inheritAttrs: false,
	props: {
		match: {
			type: [Boolean, String] as PropType<GlassInputErrorProps['match']>,
			default: undefined,
		},
		hideAfter: { type: Number, default: INPUT_ERROR.hideAfter },
		className: String,
	},
	emits: ['shownChange'],
	setup(props, { slots, attrs, emit }) {
		const carrier = ref<HTMLElement | null>(null)
		const anchor = ref<HTMLElement | null>(null)
		const shown = ref(false)
		const key = ref(0)
		let born = -Infinity
		const show = () => {
			born = performance.now()
			key.value++
			shown.value = true
		}
		watch(
			carrier,
			(next) => {
				if (!next) shown.value = false
				else if (performance.now() - born > 150) show()
			},
			{ flush: 'post' },
		)
		watch([key, () => props.hideAfter], (_, __, cleanup) => {
			if (!props.hideAfter) return
			const timer = setTimeout(() => {
				shown.value = false
			}, props.hideAfter)
			cleanup(() => clearTimeout(timer))
		})
		watch(shown, (next) => emit('shownChange', next))
		let stop: (() => void) | undefined
		onMounted(() => {
			const control = anchor.value
				?.closest('[data-slot="field"]')
				?.querySelector<HTMLInputElement>('input, textarea, select')
			if (!control) return
			const failed = () => {
				const m = props.match
				const mine =
					m === undefined ? !control.validity.valid : typeof m === 'string' && control.validity[m]
				if (mine && performance.now() - born > 100) show()
			}
			control.addEventListener('invalid', failed)
			stop = () => control.removeEventListener('invalid', failed)
		})
		onUnmounted(() => stop?.())
		return () =>
			h('div', { ref: anchor, class: 'relative h-0' }, [
				h(FieldError, { match: props.match, class: 'sr-only' }, () =>
					h('span', { ref: carrier }, slots.default?.()),
				),
				h(
					'div',
					{
						'aria-hidden': true,
						class: 'pointer-events-none absolute inset-x-0 top-1 z-10 grid justify-items-center',
					},
					[
						h(
							Transition,
							{ css: false, onEnter: enter, onLeave: leave },
							() =>
								shown.value &&
								h(
									'span',
									mergeProps(attrs, {
										key: key.value,
										class: [
											'[grid-area:1/1] rounded-full bg-[#CE2C3C1F] px-3.5 py-1.5 text-sm leading-5 tracking-[0.02em] whitespace-nowrap text-[#A12D39] backdrop-blur-[3px] dark:bg-[#FF5C6C29] dark:text-[#FFA3AC]',
											props.className,
										],
									}),
									slots.default?.(),
								),
						),
					],
				),
			])
	},
})

export default GlassInput
