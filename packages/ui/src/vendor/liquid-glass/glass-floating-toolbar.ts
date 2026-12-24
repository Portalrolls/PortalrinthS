import {
	computed,
	defineComponent,
	h,
	nextTick,
	onMounted,
	onUpdated,
	ref,
	shallowRef,
	useId,
	watch,
	watchPostEffect,
	type ButtonHTMLAttributes,
	type PropType,
	type Slot,
	type SlotsType,
	type VNodeChild,
} from 'vue'
import { clamp } from './engine'
import { toolbarGesture } from './glass-floating-toolbar-gesture'
import { useToolbarMotion } from './glass-floating-toolbar-motion'
import { GlassLayer, type GlassOptics } from './glass-layer'

export type GlassFloatingToolbarItem = {
	value: string
	label: string
	icon?: VNodeChild
	disabled?: boolean
	pressed?: boolean
}

export type GlassFloatingToolbarContext =
	| { type: 'selection'; range: Range; text: string }
	| { type: 'object'; value: string; target: HTMLElement }

export type GlassFloatingToolbarProps = {
	items: readonly GlassFloatingToolbarItem[]
	'aria-label'?: string
	mode?: 'selection' | 'object'
	/** The button to start on in object mode. Does not move focus. */
	defaultTarget?: string
	closeOnAction?: boolean
	disabled?: boolean
	placement?: 'top' | 'bottom'
	offset?: number
	backdrop?: string
	live?: boolean
	className?: string
	onAction?: (value: string, context: GlassFloatingToolbarContext) => void
}

export type GlassFloatingToolbarSlot = {
	trigger: (value: string) => ButtonHTMLAttributes
	active: string | null
	close: () => void
}

const optics: GlassOptics = {
	bendMode: 'bezel',
	refraction: 1.9,
	bendDepth: 0.46,
	saturation: 1.55,
	rimShine: 0.95,
	shadowFlush: true,
	shadow: 1.65,
	borderColor: 'white',
	borderAlpha: 0.6,
	outlineAlpha: 0.08,
	dark: { tintColor: '#151522', tint: 0.7, borderAlpha: 0.32 },
}

const lensOptics: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.28,
	refraction: 1.7,
	rimShine: 1,
	zoom: 1.1,
	tintColor: '#56aaff',
	borderColor: 'white',
	borderAlpha: 0.5,
	shadowFlush: true,
	shadow: 0.75,
}

const rootSelector = '[data-glass-toolbar-scope]'

// The bar stays in the same stacking context as its selection, including inside
// dialogs. Intersect the visible viewport with every clipping ancestor.
function bounds(root: HTMLElement) {
	const viewport = window.visualViewport
	let left = viewport?.offsetLeft ?? 0,
		top = viewport?.offsetTop ?? 0
	let right = left + (viewport?.width ?? document.documentElement.clientWidth)
	let bottom = top + (viewport?.height ?? document.documentElement.clientHeight)
	for (let el: HTMLElement | null = root; el; el = el.parentElement) {
		const css = getComputedStyle(el)
		if (css.overflowX === 'visible' && css.overflowY === 'visible') continue
		const r = el.getBoundingClientRect()
		if (css.overflowX !== 'visible') {
			left = Math.max(left, r.left + el.clientLeft)
			right = Math.min(right, r.left + el.clientLeft + el.clientWidth)
		}
		if (css.overflowY !== 'visible') {
			top = Math.max(top, r.top + el.clientTop)
			bottom = Math.min(bottom, r.top + el.clientTop + el.clientHeight)
		}
	}
	return { left, right, top, bottom }
}

function place(
	root: HTMLElement,
	bar: HTMLElement,
	context: GlassFloatingToolbarContext,
	above: boolean,
	gap: number,
	backwards: boolean,
) {
	const { left, right, top, bottom } = bounds(root)
	const rects =
		context.type === 'object'
			? [context.target.getBoundingClientRect()]
			: [...context.range.getClientRects()]
	const visible = rects.filter(
		(r) =>
			r.width && r.height && r.right > left && r.left < right && r.bottom > top && r.top < bottom,
	)
	if (!visible.length || right <= left || bottom <= top) {
		bar.style.visibility = 'hidden'
		return
	}
	const origin = root.getBoundingClientRect()
	const sx = origin.width / root.offsetWidth || 1,
		sy = origin.height / root.offsetHeight || 1
	const pad = 8
	bar.style.maxWidth = Math.max(0, (right - left - 2 * pad) / sx) + 'px'
	const width = bar.offsetWidth * sx,
		height = bar.offsetHeight * sy
	const first = visible[0],
		last = visible[visible.length - 1]
	const before = first.top - top,
		after = bottom - last.bottom
	const need = height + gap + pad
	const up = above ? before >= need || before >= after : after < need && before > after
	const anchor = up ? first : last
	// For a multiline range, emerge from the moving end, including RTL text.
	let center = (Math.max(anchor.left, left) + Math.min(anchor.right, right)) / 2
	let tip = center
	if (context.type === 'selection') {
		const caret = context.range.cloneRange()
		caret.collapse(backwards)
		const edge = caret.getBoundingClientRect()
		const line = backwards ? first : last
		center = (line.left + line.right) / 2
		tip = edge.height ? edge.left : backwards ? line.left : line.right
	}
	const localX = (value: number) => (value - origin.left) / sx - root.clientLeft + root.scrollLeft
	const localY = (value: number) => (value - origin.top) / sy - root.clientTop + root.scrollTop
	const x = clamp(center - width / 2, left + pad, right - pad - width)
	const y = clamp(
		up ? anchor.top - gap - height : anchor.bottom + gap,
		top + pad,
		bottom - pad - height,
	)
	bar.dataset.side = up ? 'top' : 'bottom'
	bar.style.visibility = 'visible'
	return {
		x: localX(x),
		y: localY(y),
		minX: localX(left + pad),
		maxX: localX(right - pad - width),
		minY: localY(top + pad),
		maxY: localY(bottom - pad - height),
		up,
		originX: clamp((tip - x) / sx, 8, bar.offsetWidth - 8),
		lift: Math.min(22, gap + 5),
	}
}

export const GlassFloatingToolbar = defineComponent({
	name: 'GlassFloatingToolbar',
	props: {
		items: { type: Array as PropType<readonly GlassFloatingToolbarItem[]>, required: true },
		ariaLabel: { type: String, default: 'Actions' },
		mode: { type: String as PropType<GlassFloatingToolbarProps['mode']>, default: 'selection' },
		defaultTarget: String,
		closeOnAction: { type: Boolean, default: true },
		disabled: Boolean,
		placement: { type: String as PropType<GlassFloatingToolbarProps['placement']>, default: 'top' },
		offset: { type: Number, default: 10 },
		backdrop: String,
		live: Boolean,
		className: String,
	},
	slots: Object as SlotsType<{
		default: Slot<GlassFloatingToolbarSlot>
		icon?: Slot<{ item: GlassFloatingToolbarItem }>
	}>,
	emits: { action: (_value: string, _context: GlassFloatingToolbarContext) => true },
	setup(props, { slots, emit }) {
		const id = useId()
		const root = ref<HTMLElement>()
		const motion = useToolbarMotion()
		const { bar, row, lens, closing, reduced, lit } = motion
		const context = shallowRef<GlassFloatingToolbarContext>()
		const enabled = computed(() => props.items.filter((item) => !item.disabled))
		const available = computed(() => !props.disabled && enabled.value.length > 0)
		const current = ref<string>()
		const active = computed(() => (context.value?.type === 'object' ? context.value.value : null))
		const tabStop = computed(() =>
			enabled.value.some((item) => item.value === current.value)
				? current.value
				: enabled.value[0]?.value,
		)
		let owner: HTMLElement | undefined
		let dismissed: Range | undefined
		let backwards = false
		let measureAfterUpdate: (() => void) | undefined
		let activationFocus: Element | null = null

		// Keyed objects can change position without resizing (for example, sorting a list).
		onUpdated(() => measureAfterUpdate?.())

		const buttons = () => [
			...(bar.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
		]
		const focusBar = () =>
			bar.value
				?.querySelector<HTMLButtonElement>('button[tabindex="0"]')
				?.focus({ preventScroll: true })
		const close = (restore = false) => {
			const old = context.value
			if (!old) return
			gesture.cancel()
			context.value = undefined
			motion.dismiss()
			current.value = undefined
			if (restore && bar.value?.contains(document.activeElement)) {
				owner?.focus({ preventScroll: true })
				if (old.type === 'selection' && !old.range.collapsed) {
					const { startContainer: a, startOffset: i, endContainer: b, endOffset: j } = old.range
					const selection = document.getSelection()
					if (backwards) selection?.setBaseAndExtent(b, j, a, i)
					else selection?.setBaseAndExtent(a, i, b, j)
				}
			}
			if (old.type === 'selection') {
				// Ignore the selectionchange queued by focus restoration, but allow an
				// explicit new selection of the exact same words (even via keyboard).
				const selection = document.getSelection()
				dismissed = selection?.rangeCount === 1 ? selection.getRangeAt(0) : undefined
			}
			activationFocus = null
			owner = undefined
		}

		const choose = (value: string) => {
			const source = context.value
			if (!source || props.disabled || !enabled.value.some((item) => item.value === value)) return
			if (props.closeOnAction) close(true)
			emit('action', value, source)
		}
		const gesture = toolbarGesture(motion, choose)

		const openObject = (value: string, target: HTMLElement, keyboard: boolean) => {
			if (
				!available.value ||
				props.mode !== 'object' ||
				target.matches(':disabled,[aria-disabled=true]')
			)
				return
			if (target === owner) return keyboard ? focusBar() : close()
			gesture.cancel()
			owner = target
			current.value = undefined
			context.value = { type: 'object', value, target }
			if (keyboard) nextTick(focusBar)
		}
		const trigger = (value: string) =>
			({
				type: 'button',
				'data-glass-toolbar-target': value,
				'aria-expanded': active.value === value,
				'aria-controls': active.value === value ? id : undefined,
				onClick: (event: MouseEvent) => {
					if (event.defaultPrevented) return
					const target = event.currentTarget as HTMLElement
					// Safari may leave focus on a focusable ancestor when tapping a button.
					activationFocus = document.activeElement?.contains(target) ? document.activeElement : null
					openObject(value, target, event.detail === 0)
				},
			}) satisfies ButtonHTMLAttributes & { 'data-glass-toolbar-target': string }
		onMounted(() => {
			if (props.mode !== 'object' || props.defaultTarget === undefined) return
			const target = [
				...root.value!.querySelectorAll<HTMLElement>('[data-glass-toolbar-target]'),
			].find(
				(el) =>
					el.dataset.glassToolbarTarget === props.defaultTarget &&
					el.closest(rootSelector) === root.value,
			)
			if (target) openObject(props.defaultTarget, target, false)
		})
		watch([available, () => props.mode], () => close(true))
		watch(tabStop, () => {
			if (bar.value?.contains(document.activeElement)) nextTick(focusBar)
		})

		// Keep the live DOM range separate from the browser selection. WebKit can
		// clear the latter when focus moves from editable text to a button.
		watchPostEffect((cleanup) => {
			const host = root.value
			if (!host || !available.value || props.mode !== 'selection') return
			let selecting: number | undefined
			const read = () => {
				if (gesture.held() || bar.value?.contains(document.activeElement)) return
				if (selecting !== undefined && !context.value) return
				const selection = document.getSelection()
				const range = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null
				if (
					!range ||
					range.collapsed ||
					!host.contains(range.commonAncestorContainer) ||
					bar.value?.contains(range.commonAncestorContainer) ||
					!range.toString().trim()
				) {
					if (selecting !== undefined) return
					close()
					dismissed = undefined
					return
				}
				if (range === dismissed) return
				dismissed = undefined
				const focus = document.activeElement
				activationFocus = focus?.contains(host) ? focus : null
				owner = focus instanceof HTMLElement && host.contains(focus) ? focus : host
				backwards =
					selection!.focusNode === range.startContainer &&
					selection!.focusOffset === range.startOffset
				context.value = { type: 'selection', range: range.cloneRange(), text: range.toString() }
			}
			const down = (e: PointerEvent) => {
				if (e.button !== 0 || !e.isPrimary || bar.value?.contains(e.target as Node)) return
				selecting = e.pointerId
				dismissed = undefined
			}
			const up = (e: PointerEvent) => {
				if (e.pointerId !== selecting) return
				selecting = undefined
				if (e.type === 'pointerup') read()
				else close()
			}
			host.addEventListener('pointerdown', down)
			document.addEventListener('pointerup', up, true)
			document.addEventListener('pointercancel', up, true)
			document.addEventListener('selectionchange', read)
			cleanup(() => {
				host.removeEventListener('pointerdown', down)
				document.removeEventListener('pointerup', up, true)
				document.removeEventListener('pointercancel', up, true)
				document.removeEventListener('selectionchange', read)
			})
		})

		watchPostEffect((cleanup) => {
			const el = bar.value,
				host = root.value,
				anchor = context.value
			if (!el || !host || !anchor) return
			const above = props.placement === 'top',
				gap = Math.max(0, props.offset)
			const preference = matchMedia('(prefers-reduced-motion: reduce)')
			const sync = () => {
				reduced.value = preference.matches
			}
			sync()
			const measure = (scroll = false) => {
				if (anchor !== context.value) return
				if (anchor.type === 'object' ? !host.contains(anchor.target) : anchor.range.collapsed)
					return close()
				const point = place(host, el, anchor, above, gap, backwards)
				const strip = row.value
				if (strip)
					strip.style.touchAction =
						strip.scrollWidth > strip.clientWidth ? 'auto' : 'pan-y pinch-zoom'
				if (point) motion.position(point, scroll)
			}
			measureAfterUpdate = measure
			measure()
			const scrolled = (event: Event) => {
				if (
					event.target instanceof Element &&
					!event.target.contains(el) &&
					!el.contains(event.target)
				)
					return
				if (gesture.held()) gesture.cancel()
				measure(true)
				if (event.target === row.value)
					motion.light(row.value?.querySelector<HTMLElement>('button:focus-visible') ?? undefined)
			}
			const resize = new ResizeObserver(() => measure())
			resize.observe(host)
			resize.observe(el)
			if (anchor.type === 'object') resize.observe(anchor.target)
			const outside = (event: Event) => {
				const target = event.target as Node
				if (
					el.contains(target) ||
					target === owner ||
					(anchor.type === 'object' && owner?.contains(target))
				)
					return
				// Keep the existing glass alive when picking another target in the same scope.
				if (target instanceof Element && target.closest(rootSelector) === host) {
					if (anchor.type === 'object' && target.closest('[data-glass-toolbar-target]')) return
					if (anchor.type === 'selection' && event.type === 'pointerdown') return
				}
				close()
			}
			const shortcuts = (event: KeyboardEvent) => {
				if (event.defaultPrevented || event.isComposing || el.style.visibility === 'hidden') return
				if (
					!gesture.held() &&
					!host.contains(event.target as Node) &&
					event.target !== activationFocus
				)
					return
				if (event.key === 'Escape') {
					event.preventDefault()
					close(true)
				} else if (event.altKey && event.key === 'F10') {
					event.preventDefault()
					focusBar()
				}
			}
			preference.addEventListener('change', sync)
			window.addEventListener('blur', gesture.cancel)
			document.addEventListener('pointerdown', outside, true)
			document.addEventListener('focusin', outside, true)
			document.addEventListener('keydown', shortcuts)
			window.addEventListener('scroll', scrolled, true)
			window.addEventListener('resize', scrolled)
			window.visualViewport?.addEventListener('scroll', scrolled)
			window.visualViewport?.addEventListener('resize', scrolled)
			cleanup(() => {
				measureAfterUpdate = undefined
				resize.disconnect()
				preference.removeEventListener('change', sync)
				window.removeEventListener('blur', gesture.cancel)
				document.removeEventListener('pointerdown', outside, true)
				document.removeEventListener('focusin', outside, true)
				document.removeEventListener('keydown', shortcuts)
				window.removeEventListener('scroll', scrolled, true)
				window.removeEventListener('resize', scrolled)
				window.visualViewport?.removeEventListener('scroll', scrolled)
				window.visualViewport?.removeEventListener('resize', scrolled)
			})
		})

		const navigate = (event: KeyboardEvent) => {
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
			if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
			const list = buttons()
			const i = list.indexOf(event.target as HTMLButtonElement)
			if (i < 0) return
			event.preventDefault()
			const forward =
				(event.key === 'ArrowRight') !== (getComputedStyle(bar.value!).direction === 'rtl')
			const index =
				event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : i + (forward ? 1 : -1)
			list[(index + list.length) % list.length].focus()
		}

		return () =>
			h(
				'div',
				{
					ref: root,
					'data-glass-toolbar-scope': '',
					tabindex: props.mode === 'selection' ? -1 : undefined,
					class: 'relative min-w-0',
				},
				[
					slots.default?.({ trigger, active: active.value, close: () => close(true) }),
					(context.value || closing.value) &&
						h(
							'div',
							{
								id,
								ref: bar,
								role: context.value ? 'toolbar' : undefined,
								inert: !context.value,
								'aria-hidden': context.value ? undefined : true,
								'aria-label': props.ariaLabel,
								'data-glass-host': '',
								'data-glass-floating-toolbar': '',
								class: [
									'invisible absolute z-20 isolate flex w-max max-w-full rounded-full bg-white/80 p-1 text-neutral-950 shadow-lg ring-1 ring-black/10 backdrop-blur-md select-none dark:bg-[#151522]/80 dark:text-white dark:ring-white/20 data-[glass-tone=light]:text-neutral-950! data-[glass-tone=dark]:text-white!',
									props.className,
								],
								onKeydown: navigate,
								// Keep text selected. Cancelling pointerdown instead also cancels the
								// native click from a tap on mobile WebKit.
								onMousedown: (event: MouseEvent) => {
									if (event.button === 0) event.preventDefault()
								},
							},
							[
								h(GlassLayer, {
									optics,
									backdrop: props.backdrop,
									live: props.live && !reduced.value,
									swell: false,
									blur: 6,
									tint: 0.74,
								}),
								h(
									'div',
									{
										'aria-hidden': true,
										class: 'pointer-events-none absolute inset-1 overflow-hidden rounded-full',
									},
									[
										h(
											'span',
											{
												ref: lens,
												'data-glass-host': '',
												'data-glass-toolbar-lens': '',
												class:
													'pointer-events-none absolute inset-y-px rounded-full bg-[#50a3fa]/25 opacity-0 ring-1 ring-inset ring-white/50',
											},
											[
												lit.value &&
													h(GlassLayer, {
														backdrop: '[data-glass-floating-toolbar]',
														except: '[data-glass-toolbar-item]',
														swell: false,
														tint: 0.3,
														optics: lensOptics,
													}),
											],
										),
									],
								),
								h(
									'div',
									{
										ref: row,
										...gesture.events,
										class:
											'relative flex min-w-0 overflow-x-auto rounded-full [scrollbar-width:none]',
									},
									props.items.map((item) => {
										const icon = slots.icon?.({ item }) ?? item.icon
										return h(
											'button',
											{
												type: 'button',
												key: item.value,
												value: item.value,
												'data-glass-toolbar-item': '',
												disabled: item.disabled,
												'aria-label': item.label,
												'aria-pressed': item.pressed,
												title: icon ? item.label : undefined,
												tabindex: context.value && item.value === tabStop.value ? 0 : -1,
												class: [
													'flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#3489ff] disabled:cursor-not-allowed disabled:opacity-35 aria-pressed:bg-[#196cef] aria-pressed:text-white motion-safe:transition-transform motion-safe:focus-visible:active:scale-90 [&_svg]:size-5',
													icon ? 'w-11' : 'px-3',
												],
												onFocus: () => {
													current.value = item.value
												},
												onClick: () => choose(item.value),
											},
											[
												icon
													? h('span', { 'aria-hidden': true, class: 'flex' }, [icon])
													: item.label,
											],
										)
									}),
								),
							],
						),
				],
			)
	},
})

export default GlassFloatingToolbar
