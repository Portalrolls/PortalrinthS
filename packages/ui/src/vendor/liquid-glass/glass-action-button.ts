// Vue port of Liquid Glass UI by Bilal Abdullah Gürşen (MIT)
// https://github.com/bilalgursen/liquid-glass
import {
	Text,
	defineComponent,
	isVNode,
	h,
	nextTick,
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
	type ButtonHTMLAttributes,
	type CSSProperties,
	type PropType,
	type VNodeChild,
} from 'vue'
import { GlassLayer, type GlassMaterial } from './glass-layer'
import { sweepFrom, sweepPage, type SWEEP, type SweepFrom } from './glass-sweep'

export type GlassActionState = 'idle' | 'pending' | 'success'

/** The page's turn on a success: `sweepPage`'s own options, with the action as its work. */
export type GlassActionSweep = {
	/**
	 * Turns the page as the band leaves: a navigation, or a state update (flushed for you). It runs
	 * inside a view transition, so the new page has to be there when it returns or resolves.
	 * Left out, the band crosses the page as it is, and the button's success is what has changed.
	 */
	change?: () => unknown
	/** Where the band comes from: a side of the screen, or `center`, a ring out of the button. Default: `SWEEP.from`. */
	from?: SweepFrom
	/** Four colours of your own (hex), from the back of the band's wake to its front; `null` is the kit's palette. Default: `SWEEP.colors`. */
	colors?: readonly string[] | null
	/** Numbers of `SWEEP` for this button's turn alone (a palette of its own, say), as `sweepPage` takes them. `from` and `colors` win over it. */
	tune?: Partial<typeof SWEEP>
}

export type GlassActionButtonProps = {
	/** Runs on press. Return a promise to stay pending until it settles. */
	onAction: () => unknown
	/** Called when `onAction` throws or rejects; the button returns to idle. */
	onActionError?: (error: unknown) => void
	/** Label while `onAction` runs. Default: the idle label. */
	pendingLabel?: VNodeChild
	/** Label after `onAction` succeeds. Default: the idle label. */
	successLabel?: VNodeChild
	/** Replaces the idle label after a failure, until the next press: say what went wrong and that a press tries again. Default: the idle label. */
	errorLabel?: VNodeChild
	/** Milliseconds after a success before the droplet splits off again. 0 (default) stays merged. */
	resetAfter?: number
	/** Change it to return to idle: the droplet splits off again, and a running action's result is dropped. */
	resetKey?: unknown
	/** The droplet's idle icon. Default: an arrow. */
	icon?: VNodeChild
	/**
	 * Turn the page on a success: the page leans in towards the button while the action runs (a
	 * second and a half at the least, `SWEEP.gather`), then a band of colour crosses the screen and
	 * the success lands behind it, with whatever `change` did to the page. `true` is the band alone.
	 * Where no sweep can play (reduced motion, no WebGL, no view transitions) the button behaves as
	 * it does without it, and `change` is still called. One per app, not one per button.
	 */
	sweep?: boolean | GlassActionSweep
	material?: GlassMaterial
	size?: 'sm' | 'md' | 'lg'
	/** Clear glass: how much tint covers the backdrop (0–1). */
	tint?: number
	className?: string
} & Omit<ButtonHTMLAttributes, 'children' | 'className' | 'onClick'>

// The droplet is as tall as the button. Apart, the body keeps 1.625 × that free at its end
// (droplet + gap); merged, just the icon's slot (below). The difference is a spacer that springs
// closed (a child, so the glass re-reading the host's colours never cuts its transition).
const sizes = {
	sm: {
		host: 'h-8 pl-4 text-[13px]',
		drop: 'size-8 [&_svg]:size-3.5',
		apart: 52,
		merged: 30,
		cap: 32,
	},
	md: { host: 'h-10 pl-5 text-sm', drop: 'size-10 [&_svg]:size-4', apart: 65, merged: 36, cap: 40 },
	lg: {
		host: 'h-12 pl-6 text-[15px]',
		drop: 'size-12 [&_svg]:size-[18px]',
		apart: 78,
		merged: 42,
		cap: 48,
	},
}
// Merged, the icon is no longer a droplet of its own: it sits by the label as an icon in a
// button does. What is drawn of it ends 5/6 of the left padding from the edge (16 → 13,
// 20 → 17, 24 → 20: a round end needs less room beside an icon than beside text) and starts a
// third of the left padding after the label. `merged` is that slot, measured on the icon's box
// (what is drawn sits an eighth of it inside); the icon moves this far in from the droplet's centre.
const MERGED_SHIFT = 3

const fallback: Record<GlassMaterial, string> = {
	// Text follows the glass's own tone once it draws, so it reads on any backdrop.
	clear:
		'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
	tinted: '',
}

// Letter by letter: each letter takes 0.25s on a strong ease-out (Emil Kowalski's timing) and
// starts 0.01s after the one before it, whatever the page's tempo.
const LETTER = { duration: 0.25, gap: 0.01 }
// A label in one piece takes 0.25s (glass-in, at the quick tempo the host always has); the check has drawn itself 0.54s in (glass-draw).
const RISE = 0.25
const CHECK = 0.54
// On a success the glass stays swollen until the label and the check are in, and this much longer (seconds).
const SUCCESS_WAIT = 0.6
// The label's box fades out at its edges instead of cutting what is in it (a letter's blur).
const fade = (to: string) =>
	`linear-gradient(${to},transparent,#000 8px,#000 calc(100% - 8px),transparent)`
const LABEL_MASK: CSSProperties = {
	maskImage: `${fade('to right')},${fade('to bottom')}`,
	maskComposite: 'intersect',
	WebkitMaskImage: `${fade('to right')},${fade('to bottom')}`,
	WebkitMaskComposite: 'source-in',
}

// When the action succeeds the glass swells once (GlassLayer's `pulse`): the label and the icon stretch with it.
const BEND: CSSProperties = { scale: 'var(--glass-bend, 1)' }

const ease = 'duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none'

const svg = {
	viewBox: '0 0 24 24',
	fill: 'none',
	stroke: 'currentColor',
	'stroke-linecap': 'round',
	'stroke-linejoin': 'round',
	'aria-hidden': true,
} as const

function arrow() {
	return h('svg', { ...svg, 'stroke-width': 2 }, [
		h('path', { d: 'M4 12h14' }),
		h('path', { d: 'm11 5 7 7-7 7' }),
	])
}
function spinner() {
	return h('svg', { ...svg, 'stroke-width': 2.5, 'data-glass-spin': '' }, [
		h('path', { d: 'M21 12a9 9 0 1 1-6.22-8.56' }),
	])
}
function check() {
	return h('svg', { ...svg, 'stroke-width': 2.5 }, [
		h('path', { 'data-glass-draw': '', d: 'M4.5 12.75l6 6 9-13.5' }),
	])
}

const node = null as unknown as PropType<VNodeChild>

export const GlassActionButton = defineComponent({
	name: 'GlassActionButton',
	props: {
		onAction: { type: Function as PropType<() => unknown>, required: true },
		onActionError: Function as PropType<(error: unknown) => void>,
		pendingLabel: node,
		successLabel: node,
		errorLabel: node,
		resetAfter: { type: Number, default: 0 },
		resetKey: null,
		icon: node,
		sweep: [Boolean, Object] as PropType<boolean | GlassActionSweep>,
		material: { type: String as PropType<GlassMaterial>, default: 'clear' },
		size: { type: String as PropType<keyof typeof sizes>, default: 'md' },
		tint: Number,
		disabled: Boolean,
		className: { type: String, default: '' },
		type: { type: String as PropType<ButtonHTMLAttributes['type']>, default: 'button' },
	},
	setup(props, { slots }) {
		const state = ref<GlassActionState>('idle')
		const failed = ref(false)
		const touched = ref(false)
		const landed = ref(0)
		const labelWidth = ref<number>()
		const sizer = ref<HTMLSpanElement>()
		let observer: ResizeObserver | undefined
		let runId = 0
		onMounted(() => {
			const el = sizer.value
			if (!el || typeof ResizeObserver === 'undefined') return
			observer = new ResizeObserver(() => {
				labelWidth.value = el.offsetWidth
			})
			observer.observe(el)
		})
		onBeforeUnmount(() => {
			runId++
			observer?.disconnect()
		})
		watch([state, () => props.resetAfter], ([now, delay], _, cleanup) => {
			if (now !== 'success' || !delay) return
			const id = setTimeout(() => {
				state.value = 'idle'
			}, delay)
			cleanup(() => clearTimeout(id))
		})
		watch(
			() => props.resetKey,
			() => {
				runId++
				state.value = 'idle'
				failed.value = false
			},
		)

		const run = (event: MouseEvent) => {
			if (state.value !== 'idle' || props.disabled) {
				event.preventDefault()
				return
			}
			const host = event.currentTarget as HTMLButtonElement
			const id = ++runId
			touched.value = true
			failed.value = false
			state.value = 'pending'
			// Synchronous exceptions take the same path as a rejected promise.
			const work = new Promise<unknown>((resolve) => resolve(props.onAction()))
			const land = () => {
				if (id !== runId) return
				state.value = 'success'
				landed.value++
			}
			const fail = (error: unknown) => {
				if (id !== runId) return
				state.value = 'idle'
				failed.value = true
				props.onActionError?.(error)
			}
			const turn = props.sweep === true ? {} : props.sweep
			if (!turn) return void work.then(land, fail)
			// The page transition waits until Vue has written both the success and the new page.
			const change = async () => {
				if (id !== runId) return
				land()
				await turn.change?.()
				await nextTick()
			}
			const from = sweepFrom(host, turn.from)
			if (props.material === 'clear') from.under = null
			if (sweepPage({ ...from, colors: turn.colors, tune: turn.tune, work, change }))
				work.catch(fail)
			else work.then(change).catch(fail)
		}

		return () => {
			const { material, tint, size, type, disabled, className } = props
			const s = sizes[size]
			const now = state.value
			const idle = slots.default?.()
			const status =
				now === 'pending'
					? (slots.pending?.() ?? props.pendingLabel)
					: now === 'success'
						? (slots.success?.() ?? props.successLabel)
						: failed.value
							? (slots.error?.() ?? props.errorLabel)
							: undefined
			const content = status ?? idle
			const label =
				Array.isArray(content) &&
				content.length === 1 &&
				isVNode(content[0]) &&
				content[0].type === Text
					? String(content[0].children)
					: content
			const spelled = typeof label === 'string'
			const entrance = !touched.value
				? 0
				: spelled
					? LETTER.duration + LETTER.gap * Math.max(0, Array.from(label).length - 1)
					: RISE
			const swollen = Math.max(entrance, touched.value ? CHECK : 0) + SUCCESS_WAIT
			const swap = touched.value ? { 'data-glass-in': '' } : {}
			return h(
				'button',
				{
					type,
					disabled,
					'data-glass-host': '',
					'data-glass-tempo': 'quick',
					'data-state': now,
					'aria-busy': now === 'pending',
					'aria-disabled': now !== 'idle' || undefined,
					onClick: run,
					style: { paddingRight: `${s.merged}px` },
					class: `inline-flex shrink-0 cursor-pointer items-center rounded-full font-semibold whitespace-nowrap outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-default ${s.host} ${fallback[material]} ${className}`,
				},
				[
					h(GlassLayer, {
						material,
						tint,
						droplet: now === 'idle' ? 'apart' : 'merged',
						pulse: landed.value,
						pulseHold: swollen,
					}),
					h(
						'span',
						{
							'aria-hidden': true,
							class: `relative -m-4 box-content inline-flex overflow-hidden p-4 transition-[width] ${ease}`,
							style: {
								width: labelWidth.value === undefined ? undefined : `${labelWidth.value}px`,
								...LABEL_MASK,
								...BEND,
							},
						},
						[
							h('span', { ref: sizer, class: 'invisible absolute' }, [label]),
							spelled
								? h(
										'span',
										{ key: now },
										Array.from(label, (char, i) =>
											h(
												'span',
												{
													'data-glass-letter': touched.value ? '' : undefined,
													style: { '--glass-c': i },
												},
												char,
											),
										),
									)
								: h('span', { key: now, ...swap }, [label]),
						],
					),
					h('span', {
						'aria-hidden': true,
						class: `shrink-0 transition-[width] ${ease}`,
						style: { width: `${now === 'idle' ? s.apart - s.merged : 0}px` },
					}),
					now === 'idle' &&
						h('span', {
							'aria-hidden': true,
							'data-glass-fallback': '',
							class: 'pointer-events-none absolute inset-y-2 w-px bg-current opacity-20',
							style: { right: `${s.cap}px` },
						}),
					h(
						'span',
						{
							'aria-hidden': true,
							'data-glass-drop': '',
							class: `pointer-events-none absolute top-0 right-0 flex items-center justify-center transition-[translate] [&_svg]:shrink-0 ${ease} ${s.drop}`,
							style: { ...BEND, translate: now === 'idle' ? undefined : `${-MERGED_SHIFT}px` },
						},
						[
							h('span', { key: now, class: 'flex', ...swap }, [
								now === 'pending'
									? spinner()
									: now === 'success'
										? check()
										: (slots.icon?.() ?? props.icon ?? arrow()),
							]),
						],
					),
					h('span', { class: 'sr-only' }, idle),
					h('span', { role: 'status', class: 'sr-only' }, [status]),
				],
			)
		}
	},
})

export default GlassActionButton
