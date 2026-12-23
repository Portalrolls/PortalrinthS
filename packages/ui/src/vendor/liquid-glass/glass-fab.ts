import {
	computed,
	defineComponent,
	h,
	nextTick,
	ref,
	useId,
	watch,
	type PropType,
	type Slot,
	type SlotsType,
	type VNodeChild,
} from 'vue'
import { getGlassEngine, SPRINGS, stepSpring, type Spring } from './engine'
import { GlassLayer, type GlassMaterial, type GlassOptics } from './glass-layer'

export type GlassFABAction<T extends string = string> = {
	value: T
	label: string
	icon?: VNodeChild
	disabled?: boolean
}
export type GlassFABDirection = 'up' | 'down' | 'left' | 'right'
export type GlassFABProps<T extends string = string> = {
	actions: readonly GlassFABAction<T>[]
	'aria-label'?: string
	modelValue?: boolean
	defaultOpen?: boolean
	direction?: GlassFABDirection
	compact?: boolean
	disabled?: boolean
	material?: GlassMaterial
	tint?: number
	className?: string
	onSelect?: (value: T) => void
}

const optics: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.48,
	refraction: 1.7,
	rimShine: 1,
	saturation: 1.5,
	borderColor: '#fff',
	borderAlpha: 0.45,
	shadow: 1.6,
	shadowFlush: true,
	dark: { tintColor: '#161726', borderAlpha: 0.24 },
}
const button =
	'grid shrink-0 cursor-pointer touch-manipulation place-items-center rounded-full shadow-md outline-offset-4 select-none focus-visible:outline-2 focus-visible:outline-[#3291ff] disabled:cursor-not-allowed'
const clear =
	'border border-white/50 bg-white/70 text-zinc-950 backdrop-blur-md dark:border-white/25 dark:bg-zinc-950/70 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-zinc-950'
const directions = {
	up: [0, -1, 'ArrowUp', 'ArrowDown'],
	down: [0, 1, 'ArrowDown', 'ArrowUp'],
	left: [-1, 0, 'ArrowLeft', 'ArrowRight'],
	right: [1, 0, 'ArrowRight', 'ArrowLeft'],
} as const

// In WebGL the glass engine measures each moving button after this step, so their
// rims actually join. Without WebGL the CSS surfaces follow the same springs.
function drive(step: (dt: number) => boolean) {
	const engine = getGlassEngine()
	if (engine) return engine.drive(step)
	let last = performance.now()
	const tick = (now: number) => {
		if (step(Math.min(1 / 30, (now - last) / 1000))) frame = requestAnimationFrame(tick)
		last = now
	}
	let frame = requestAnimationFrame(tick)
	return () => cancelAnimationFrame(frame)
}

export const GlassFAB = defineComponent({
	name: 'GlassFAB',
	props: {
		actions: { type: Array as PropType<readonly GlassFABAction[]>, required: true },
		ariaLabel: { type: String, default: 'Actions' },
		modelValue: { type: Boolean, default: undefined },
		defaultOpen: Boolean,
		direction: { type: String as PropType<GlassFABDirection>, default: 'up' },
		compact: Boolean,
		disabled: Boolean,
		material: { type: String as PropType<GlassMaterial>, default: 'clear' },
		tint: { type: Number, default: 0.56 },
		className: String,
	},
	slots: Object as SlotsType<{
		trigger?: Slot<{ open: boolean }>
		icon?: Slot<{ action: GlassFABAction }>
	}>,
	emits: { 'update:modelValue': (_open: boolean) => true, select: (_value: string) => true },
	setup(props, { emit, slots }) {
		const id = 'glass-fab-' + useId()
		const root = ref<HTMLElement>()
		const trigger = ref<HTMLButtonElement>()
		const group = ref<HTMLElement>()
		const local = ref(props.defaultOpen)
		const disabled = computed(() => props.disabled || props.actions.length === 0)
		const open = computed(() => !disabled.value && (props.modelValue ?? local.value))
		const present = ref(open.value)
		const change = (value: boolean) => {
			if (value === (props.modelValue ?? local.value) || (value && disabled.value)) return
			if (props.modelValue === undefined) local.value = value
			emit('update:modelValue', value)
		}
		watch(disabled, (off) => {
			if (off) change(false)
		})

		// Keep the buttons mounted during the return trip, but immediately inert.
		// Reversing mid-flight keeps the current velocity of each bubble.
		let springs: Spring[] = []
		watch(open, (out, was, cleanup) => {
			if (!out && group.value?.contains(document.activeElement))
				trigger.value?.focus({ preventScroll: true })
			const motion = matchMedia('(prefers-reduced-motion: reduce)')
			springs = props.actions.map((_, i) => springs[i] ?? { x: Number(was), v: 0 })
			present.value = true
			let elapsed = 0
			const step = (dt: number) => {
				elapsed += dt
				let moving = false
				springs.forEach((s, i) => {
					// Send the farthest bubble first, so none pass through each other.
					const delay = out ? (springs.length - 1 - i) * 0.034 : i * 0.018
					if (motion.matches) {
						s.x = Number(out)
						s.v = 0
					} else if (
						elapsed < delay ||
						stepSpring(s, Number(out), out ? SPRINGS.slide : SPRINGS.budIn, dt)
					) {
						moving = true
					}
					const el = group.value?.children[i] as HTMLElement | undefined
					el?.style.setProperty('--fab-progress', String(s.x))
					el?.dispatchEvent(new Event('glass-measure'))
				})
				if (!moving) present.value = out
				return moving
			}
			if (motion.matches) step(0)
			else cleanup(drive(step))
		})
		watch([root, open], ([el, expanded], _, cleanup) => {
			if (!el || !expanded) return
			const outside = (e: Event) => {
				if (!e.composedPath().includes(el)) change(false)
			}
			document.addEventListener('pointerdown', outside, true)
			document.addEventListener('focusin', outside, true)
			cleanup(() => {
				document.removeEventListener('pointerdown', outside, true)
				document.removeEventListener('focusin', outside, true)
			})
		})

		function keydown(e: KeyboardEvent) {
			if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || disabled.value)
				return
			if (open.value && e.key === 'Escape') {
				e.preventDefault()
				e.stopPropagation()
				change(false)
				trigger.value?.focus({ preventScroll: true })
				return
			}
			const [, , away, back] = directions[props.direction]
			if (e.key !== away && !(open.value && [back, 'Home', 'End'].includes(e.key))) return
			e.preventDefault()
			if (!open.value) change(true)
			nextTick(() => {
				if (!open.value || !group.value) return
				const actions = [...group.value.querySelectorAll<HTMLButtonElement>('button:enabled')]
				const index = actions.indexOf(e.target as HTMLButtonElement)
				const next =
					e.key === 'Home'
						? 0
						: e.key === 'End'
							? actions.length - 1
							: index + (e.key === away ? 1 : -1)
				if (next < 0) trigger.value?.focus()
				else actions[next]?.focus()
			})
		}
		// WebKit can focus a surrounding tab panel on mouse down. Keep focus inside
		// until click, otherwise focusin would dismiss the group before selection.
		function focusButton(e: MouseEvent) {
			if (e.button !== 0) return
			e.preventDefault()
			const target = e.currentTarget as HTMLButtonElement
			target.focus({ preventScroll: true })
		}

		return () => {
			const { actions, ariaLabel, direction, compact, material, tint } = props
			const [dx, dy] = directions[direction]
			const expanded = open.value
			const surface =
				material === 'clear' ? clear : 'bg-[var(--glass-fab-color,#4f46e5)] text-white'
			const layer = () =>
				h(GlassLayer, { material, tint, blur: 3, optics, pull: false, except: '[data-glass-fab]' })
			return h(
				'span',
				{
					ref: root,
					'data-glass-fab': direction,
					'data-glass-control': '',
					class: ['inline-flex shrink-0', props.className],
					onKeydown: keydown,
				},
				[
					h('span', { class: 'relative isolate inline-flex' }, [
						h(
							'button',
							{
								ref: trigger,
								type: 'button',
								'data-glass-host': '',
								'data-fab-trigger': '',
								disabled: disabled.value,
								'aria-label': ariaLabel,
								'aria-expanded': expanded,
								'aria-controls': id,
								class: [
									button,
									surface,
									'relative z-10 size-[56px] disabled:opacity-45 [&_svg]:size-7',
								],
								onMousedown: focusButton,
								onClick: () => change(!expanded),
							},
							[
								layer(),
								h(
									'span',
									{ 'aria-hidden': true, class: 'flex' },
									slots.trigger?.({ open: expanded }) ?? [
										h(
											'svg',
											{
												viewBox: '0 0 24 24',
												fill: 'none',
												stroke: 'currentColor',
												'stroke-width': 2,
												'stroke-linecap': 'round',
												class:
													'motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[cubic-bezier(.18,.9,.25,1.3)]',
												style: { transform: expanded ? 'rotate(135deg)' : 'rotate(0deg)' },
											},
											[h('path', { d: 'M4 12h16M12 4v16' })],
										),
									],
								),
							],
						),
						h(
							'span',
							{
								ref: group,
								id,
								role: 'group',
								'aria-label': ariaLabel,
								'aria-hidden': !expanded,
								inert: !expanded,
								class: 'pointer-events-none absolute inset-0',
							},
							present.value
								? actions.map((action, i) => {
										const distance = 60 + i * 54
										const icon =
											slots.icon?.({ action }) ?? action.icon ?? Array.from(action.label)[0]
										return h(
											'button',
											{
												key: action.value,
												type: 'button',
												'aria-label': action.label,
												disabled: !!action.disabled,
												'data-fab-action': action.value,
												'data-glass-host': '',
												class: [
													button,
													surface,
													'pointer-events-auto absolute top-[6px] left-[6px] size-[44px] [&_svg]:size-5',
												],
												style: {
													'--fab-progress': String(springs[i]?.x ?? Number(expanded)),
													transform: `translate(calc(${dx * distance}px * var(--fab-progress)),calc(${dy * distance}px * var(--fab-progress))) scale(calc(.6 + .4 * var(--fab-progress)))`,
													opacity: `min(${action.disabled ? 0.45 : 1}, calc(var(--fab-progress) * 8))`,
												},
												onMousedown: focusButton,
												onClick: () => {
													if (!expanded || action.disabled) return
													change(false)
													emit('select', action.value)
												},
											},
											[
												layer(),
												h(
													'span',
													{
														'aria-hidden': true,
														class: 'flex font-semibold',
														style: { opacity: 'calc(var(--fab-progress) * 3 - 1)' },
													},
													[icon],
												),
												!compact &&
													h(
														'span',
														{
															'aria-hidden': true,
															class: [
																'absolute truncate rounded-full bg-zinc-950/80 px-2.5 py-1 text-xs font-medium text-white shadow-sm backdrop-blur-md',
																dy
																	? 'end-full me-2.5 max-w-40'
																	: 'bottom-full mb-2 max-w-[52px] px-1!',
															],
															style: { opacity: 'calc(var(--fab-progress) * 4 - 3)' },
														},
														action.label,
													),
											],
										)
									})
								: [],
						),
					]),
				],
			)
		}
	},
})

export default GlassFAB
