import {
	computed,
	defineComponent,
	h,
	nextTick,
	ref,
	useId,
	watch,
	watchPostEffect,
	type HTMLAttributes,
	type PropType,
	type Slot,
	type SlotsType,
} from 'vue'
import { GlassLayer, type GlassOptics } from './glass-layer'

export type GlassNavbarProps = {
	/** Defaults to the nearest vertical scrolling ancestor, then the window. */
	scrollTarget?: HTMLElement | string | null
	/** Expanded and compact heights in px. The bar reserves its expanded height throughout. */
	height?: number
	compactHeight?: number
	/** Scroll distance in px over which to go from expanded to compact. */
	collapseDistance?: number
	/** Sticky inset in px. */
	top?: number
	/** Let the page start under the bar instead of reserving space for it. */
	overlay?: boolean
	/** Show a disclosure below this bar width in px. Zero keeps the links inline. */
	mobileAt?: number
	menuLabel?: string
	tint?: number
	blur?: number
	live?: boolean
	backdrop?: string
	optics?: GlassOptics
	className?: string
} & Omit<HTMLAttributes, 'className'>

export type GlassNavbarState = {
	progress: number
	compact: boolean
	mobile: boolean
	close: () => void
}

function scrollRoot(bar: HTMLElement, target: GlassNavbarProps['scrollTarget']) {
	if (target === 'window') return window
	if (target) {
		const element =
			typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target
		if (element) return element === document.scrollingElement ? window : element
	}
	for (let el = bar.parentElement; el && el !== document.body; el = el.parentElement) {
		if (/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)) return el
	}
	return window
}

const fallback =
	'border border-white/35 bg-white/75 text-neutral-950 shadow-md backdrop-blur-md dark:bg-neutral-950/75 dark:text-white data-[glass-tone=light]:text-neutral-950 data-[glass-tone=dark]:text-white'
const links =
	'flex gap-1 text-[13px] font-medium [&>:is(a,button)]:inline-flex [&>:is(a,button)]:min-h-9 [&>:is(a,button)]:cursor-pointer [&>:is(a,button)]:items-center [&>:is(a,button)]:gap-2 [&>:is(a,button)]:rounded-full [&>:is(a,button)]:px-3 [&>:is(a,button)]:text-inherit [&>:is(a,button)]:no-underline [&>:is(a,button):hover]:bg-current/10 [&>[aria-current]:not([aria-current=false])]:bg-current/15'

export const GlassNavbar = defineComponent({
	name: 'GlassNavbar',
	props: {
		scrollTarget: [String, Object] as PropType<GlassNavbarProps['scrollTarget']>,
		height: { type: Number, default: 76 },
		compactHeight: { type: Number, default: 52 },
		collapseDistance: { type: Number, default: 128 },
		top: { type: Number, default: 12 },
		overlay: Boolean,
		mobileAt: { type: Number, default: 520 },
		menuLabel: { type: String, default: 'Navigation menu' },
		tint: Number,
		blur: { type: Number, default: 3 },
		live: Boolean,
		backdrop: String,
		optics: Object as PropType<GlassOptics>,
		className: String,
	},
	slots: Object as SlotsType<
		Partial<Record<'brand' | 'default' | 'actions', Slot<GlassNavbarState>>>
	>,
	emits: { compactChange: (_compact: boolean) => true },
	setup(props, { attrs, slots, emit }) {
		const bar = ref<HTMLElement>()
		const toggle = ref<HTMLButtonElement>()
		const panel = ref<HTMLElement>()
		const panelId = useId()
		const progress = ref(0)
		const compact = computed(() => progress.value === 1)
		const mobile = ref(false)
		const open = ref(false)
		const available = ref(0)
		const optics = computed<GlassOptics>(() => ({
			bendMode: 'bezel',
			refraction: 2.1,
			rimShine: 0.85,
			dispersion: 0.35,
			saturation: 1.35,
			shadow: 0.55,
			...props.optics,
		}))
		watch(compact, (value) => emit('compactChange', value))

		watchPostEffect((cleanup) => {
			const el = bar.value
			if (!el) return
			const root = scrollRoot(el, props.scrollTarget)
			const distance = Math.max(1, props.collapseDistance)
			const motion = matchMedia('(prefers-reduced-motion: reduce)')
			const update = () => {
				const y = root instanceof HTMLElement ? root.scrollTop : root.scrollY
				const t = Math.min(1, Math.max(0, y / distance))
				// Follow the scroll directly, including reversals and restored positions.
				progress.value = motion.matches ? Number(t === 1) : t
			}
			update()
			root.addEventListener('scroll', update, { passive: true })
			motion.addEventListener('change', update)
			const measure = () => {
				if (el.offsetWidth) mobile.value = el.offsetWidth < props.mobileAt
				available.value = root instanceof HTMLElement ? root.clientHeight : window.innerHeight
			}
			measure()
			const observer = new ResizeObserver(measure)
			observer.observe(el)
			if (root instanceof HTMLElement) observer.observe(root)
			else window.addEventListener('resize', measure)
			cleanup(() => {
				root.removeEventListener('scroll', update)
				motion.removeEventListener('change', update)
				observer.disconnect()
				window.removeEventListener('resize', measure)
			})
		})

		function close() {
			if (!open.value) return
			open.value = false
			if (panel.value?.contains(document.activeElement))
				toggle.value?.focus({ preventScroll: true })
		}
		watch(mobile, (narrow) => {
			open.value = false
			// When the layout changes, move focus off the control that is about to disappear.
			if (narrow && panel.value?.contains(document.activeElement)) {
				nextTick(() => toggle.value?.focus({ preventScroll: true }))
			} else if (!narrow && document.activeElement === toggle.value) {
				nextTick(() =>
					panel.value?.querySelector<HTMLElement>('a[href],button')?.focus({ preventScroll: true }),
				)
			}
		})
		watch(open, (expanded, _, cleanup) => {
			if (!expanded) return
			const outside = (event: Event) => {
				if (!bar.value?.contains(event.target as Node)) close()
			}
			document.addEventListener('pointerdown', outside, true)
			document.addEventListener('focusin', outside, true)
			cleanup(() => {
				document.removeEventListener('pointerdown', outside, true)
				document.removeEventListener('focusin', outside, true)
			})
		})

		return () => {
			const expanded = Math.max(44, props.height)
			const small = Math.min(expanded, Math.max(44, props.compactHeight))
			const height = expanded - progress.value * (expanded - small)
			const state = {
				progress: progress.value,
				compact: compact.value,
				mobile: mobile.value,
				close,
			}
			const corners = /(^|\s)!?rounded-/.test(`${attrs.class ?? ''} ${props.className ?? ''}`)
				? ''
				: 'rounded-full'
			const { blur, live, backdrop, top } = props
			return h(
				'nav',
				{
					ref: bar,
					'aria-label': 'Main',
					'data-glass-navbar': '',
					'data-glass-host': '',
					'data-compact': compact.value || undefined,
					'data-mobile': mobile.value || undefined,
					class: [
						'sticky z-20 mx-auto flex w-[calc(100%-24px)] shrink-0 isolate items-center gap-2 px-3 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2',
						corners,
						fallback,
						props.className,
					],
					style: {
						top: `${top}px`,
						height: `${height}px`,
						// Keep the next section still while the glass shrinks, even in a short scroll container.
						marginBottom: `${(props.overlay ? 0 : expanded) - height}px`,
					},
					onKeydown: (event: KeyboardEvent) => {
						if (open.value && event.key === 'Escape') {
							event.preventDefault()
							event.stopPropagation()
							close()
							toggle.value?.focus({ preventScroll: true })
						}
					},
				},
				[
					h(GlassLayer, {
						blur,
						live,
						backdrop,
						swell: false,
						optics: optics.value,
						tint: props.tint ?? 0.52 + 0.12 * progress.value,
					}),
					slots.brand &&
						h('div', { class: 'flex min-w-0 items-center ps-1 font-semibold' }, slots.brand(state)),
					slots.default &&
						mobile.value &&
						h(
							'button',
							{
								ref: toggle,
								type: 'button',
								'aria-controls': panelId,
								'aria-expanded': open.value,
								'aria-label': props.menuLabel,
								class:
									'ms-auto grid size-10 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-current/10 aria-expanded:bg-current/15',
								onClick: () => {
									open.value = !open.value
								},
							},
							[
								h(
									'svg',
									{
										'aria-hidden': true,
										width: 20,
										height: 20,
										viewBox: '0 0 20 20',
										fill: 'none',
										stroke: 'currentColor',
										'stroke-width': 1.7,
										'stroke-linecap': 'round',
									},
									[h('path', { d: open.value ? 'M4 4l12 12M16 4L4 16' : 'M2 6.5h16M2 13.5h16' })],
								),
							],
						),
					slots.default &&
						h(
							'div',
							{
								id: panelId,
								ref: panel,
								'data-glass-navbar-links': '',
								class: mobile.value
									? [
											links,
											fallback,
											'absolute inset-x-0 top-[calc(100%+8px)] flex-col overflow-y-auto rounded-3xl p-2',
										]
									: [links, 'mx-auto min-w-0 items-center overflow-x-auto whitespace-nowrap p-1'],
								style: mobile.value
									? {
											display: open.value ? undefined : 'none',
											maxHeight: `${Math.max(56, available.value - top - height - 20)}px`,
										}
									: undefined,
								onClick: (event: MouseEvent) => {
									if ((event.target as Element).closest('a[href],button')) close()
								},
							},
							slots.default(state),
						),
					slots.actions &&
						h(
							'div',
							{ class: ['flex shrink-0 items-center gap-1', !slots.default && 'ms-auto'] },
							slots.actions(state),
						),
				],
			)
		}
	},
})

export default GlassNavbar
