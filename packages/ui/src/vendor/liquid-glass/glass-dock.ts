import { Button } from '@ui-sdk/vue/button'
import {
	computed,
	defineComponent,
	h,
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
	type PropType,
	type VNodeChild,
} from 'vue'
import { clamp, getGlassEngine, SPRINGS, stepSpring } from './engine'
import { GlassLayer, type GlassOptics } from './glass-layer'

export type GlassDockItem<T extends string = string> = {
	value: T
	label: string
	icon?: VNodeChild
	/** A native link. Omit for an in-app destination handled by the parent. */
	href?: string
	disabled?: boolean
}

export type GlassDockProps<T extends string = string> = {
	items: readonly GlassDockItem<T>[]
	'aria-label': string
	modelValue?: T | null
	value?: T | null
	defaultValue?: T | null
	onValueChange?: (value: T) => void
	disabled?: boolean
	/** Hide captions under icons. Each item keeps its accessible name. */
	compact?: boolean
	/** Follow a moving backdrop while the dock is in view. */
	live?: boolean
	/** Limit the picture under the glass to this ancestor. */
	backdrop?: string
	className?: string
}

const band: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.4,
	refraction: 1.7,
	rimShine: 0.9,
	saturation: 1.45,
	borderColor: 'white',
	borderAlpha: 0.5,
	shadow: 1.6,
	shadowFlush: true,
	dark: { tintColor: '#12131b', tint: 0.65, borderAlpha: 0.3 },
}
const lens: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.27,
	refraction: 1.5,
	zoom: 1.15,
	dispersion: 0.4,
	clearBlur: 0,
	clearBlurEdge: 0.6,
	rimShine: 1,
	borderColor: 'white',
	borderAlpha: 0.7,
	shadowFlush: true,
}

const modified = (e: MouseEvent | KeyboardEvent) => e.ctrlKey || e.metaKey || e.shiftKey || e.altKey
const enabled = '[data-glass-dock-item]:not([aria-disabled=true])'

/** A navigation landmark. Moving keyboard focus or previewing a page by dragging never visits it. */
export const GlassDock = defineComponent({
	name: 'GlassDock',
	props: {
		items: { type: Array as PropType<readonly GlassDockItem[]>, required: true },
		modelValue: [String, null] as PropType<string | null>,
		value: [String, null] as PropType<string | null>,
		defaultValue: [String, null] as PropType<string | null>,
		disabled: Boolean,
		compact: Boolean,
		live: Boolean,
		backdrop: String,
		className: { type: String, default: '' },
	},
	emits: ['update:modelValue', 'update:value', 'valueChange'],
	setup(props, { emit, slots }) {
		const local = ref(props.defaultValue)
		const selected = computed(() => {
			const value =
				props.modelValue !== undefined
					? props.modelValue
					: props.value !== undefined
						? props.value
						: local.value
			return props.items.findIndex((item) =>
				value === undefined ? !item.disabled : item.value === value,
			)
		})
		const choose = (item: GlassDockItem, event: MouseEvent) => {
			if (props.disabled || item.disabled) {
				event.preventDefault()
				return
			}
			if (
				event.defaultPrevented ||
				(item.href != null && modified(event)) ||
				item === props.items[selected.value]
			)
				return
			if (props.modelValue === undefined && props.value === undefined) local.value = item.value
			emit('update:modelValue', item.value)
			emit('update:value', item.value)
			emit('valueChange', item.value)
		}
		const track = ref<HTMLElement>()
		const glass = ref<HTMLElement>()
		const reduced = ref(false)
		const moving = ref(false)
		const position = { x: selected.value, v: 0 }
		let goal = selected.value
		let stop: (() => void) | undefined
		let drag: { id: number; x: number; y: number; active: boolean } | undefined
		let suppressClick = false

		// Measure in item widths, so the lens stays centred even if the dock resizes mid-flight.
		// The glass reads the band canvas and the actual icons, never a second interactive copy.
		const place = () => {
			if (!glass.value || !props.items.length) return
			glass.value.style.insetInlineStart = (position.x * 100) / props.items.length + '%'
			glass.value.dispatchEvent(new Event('glass-measure'))
		}
		const move = (index: number) => {
			goal = index
			const engine = reduced.value || index < 0 || position.x < 0 ? null : getGlassEngine()
			if (!engine) {
				stop?.()
				stop = undefined
				moving.value = false
				position.x = index
				position.v = 0
				place()
				return
			}
			if (stop || (goal === position.x && !moving.value)) return
			moving.value = true
			stop = engine.drive((dt) => {
				const more = stepSpring(position, goal, drag?.active ? SPRINGS.drag : SPRINGS.slide, dt)
				place()
				if (!more) {
					stop = undefined
					moving.value = !!drag?.active
				}
				return more
			})
		}
		watch(selected, (index) => {
			if (!drag?.active) move(index)
		})
		let motion: MediaQueryList
		const syncMotion = () => {
			reduced.value = motion.matches
			if (reduced.value) move(selected.value)
		}
		onMounted(() => {
			motion = matchMedia('(prefers-reduced-motion: reduce)')
			syncMotion()
			motion.addEventListener('change', syncMotion)
		})
		onBeforeUnmount(() => {
			stop?.()
			motion.removeEventListener('change', syncMotion)
		})

		const onDown = (event: PointerEvent) => {
			if (drag || !event.isPrimary || event.button !== 0) return
			suppressClick = false
			if (modified(event) || props.disabled) return
			const item = (event.target as Element).closest<HTMLElement>(enabled)
			if (!item) return
			// Capture on the original link so a tap still fires its native click.
			item.setPointerCapture(event.pointerId)
			drag = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false }
		}
		const indexAt = (x: number) => {
			const row = track.value!
			const rect = row.getBoundingClientRect()
			const fraction = (x - rect.left) / rect.width
			return (
				(getComputedStyle(row).direction === 'rtl' ? 1 - fraction : fraction) * props.items.length -
				0.5
			)
		}
		const onMove = (event: PointerEvent) => {
			if (event.pointerId !== drag?.id || props.disabled) return
			if (!drag.active) {
				const dx = Math.abs(event.clientX - drag.x)
				const dy = Math.abs(event.clientY - drag.y)
				if (Math.max(dx, dy) < 6) return
				if (dy > dx) {
					suppressClick = true
					drag = undefined
					return
				}
			}
			drag.active = true
			move(clamp(indexAt(event.clientX), 0, props.items.length - 1))
		}
		const onUp = (event: PointerEvent) => {
			if (event.pointerId !== drag?.id) return
			const dragged = drag.active
			drag = undefined
			if (!dragged) {
				suppressClick = event.type !== 'pointerup'
				return
			}
			// A captured touch also clicks its original target after release. Only visit the
			// drop target, and cancel on a disabled destination or outside the band.
			suppressClick = true
			const row = track.value!
			const rect = row.getBoundingClientRect()
			if (
				event.type === 'pointerup' &&
				!props.disabled &&
				event.clientY >= rect.top &&
				event.clientY <= rect.bottom
			) {
				const item = row.children[Math.round(indexAt(event.clientX))]
				if (item instanceof HTMLElement && item.matches(enabled)) {
					item.focus({ preventScroll: true })
					item.click()
				}
			}
			move(selected.value)
		}
		const onKeydown = (event: KeyboardEvent) => {
			if (modified(event) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
			const row = track.value!
			const items = [...row.querySelectorAll<HTMLElement>(enabled)]
			const index = items.indexOf(event.target as HTMLElement)
			if (index < 0) return
			event.preventDefault()
			const forward = (event.key === 'ArrowRight') !== (getComputedStyle(row).direction === 'rtl')
			const next =
				event.key === 'Home'
					? 0
					: event.key === 'End'
						? items.length - 1
						: index + (forward ? 1 : -1)
			items[(next + items.length) % items.length].focus()
		}

		return () => {
			const { items, compact, disabled, live, backdrop, className } = props
			const count = items.length
			return h(
				'nav',
				{
					'data-glass-host': '',
					'data-glass-dock': '',
					'aria-disabled': disabled || undefined,
					class: `relative isolate inline-flex max-w-full touch-pan-y rounded-full bg-white/75 p-1.5 text-slate-900 shadow-lg backdrop-blur-md select-none dark:bg-[#12131b]/70 dark:text-white ${className}`,
				},
				[
					h(GlassLayer, {
						backdrop,
						live: live && !reduced.value,
						swell: false,
						tint: 0.72,
						blur: 6,
						optics: band,
					}),
					h(
						'div',
						{
							ref: track,
							class: 'relative flex min-w-0 flex-1',
							onPointerdown: onDown,
							onPointermove: onMove,
							onPointerup: onUp,
							onPointercancel: onUp,
							onLostpointercapture: onUp,
							onKeydown,
							onClickCapture(event: MouseEvent) {
								if (suppressClick && event.detail > 0) {
									event.preventDefault()
									event.stopPropagation()
								}
							},
						},
						[
							...items.map((item, index) => {
								const selectedItem = index === selected.value
								const inactive = disabled || !!item.disabled
								const attrs = {
									key: item.value,
									'data-glass-dock-item': '',
									'aria-label': item.label,
									'aria-current': selectedItem ? ('page' as const) : undefined,
									'aria-disabled': inactive || undefined,
									class: `relative flex min-w-0 shrink grow-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-full px-1 text-[11px] leading-none font-semibold no-underline outline-none focus-visible:ring-2 focus-visible:ring-[#3291ff] aria-disabled:cursor-not-allowed aria-disabled:opacity-40 [&_svg]:size-[22px] ${compact ? 'h-12 w-14' : 'h-14 w-[84px]'} ${selectedItem ? 'text-[#0047b8] dark:text-[#90caff]' : 'text-inherit hover:bg-white/20'}`,
									onClick: (event: MouseEvent) => choose(item, event),
								}
								const content = () => {
									const icon = slots.icon?.({ item, selected: selectedItem }) ?? item.icon
									return [
										icon && h('span', { 'aria-hidden': true, class: 'flex' }, [icon]),
										(!compact || !icon) && h('span', { class: 'max-w-full truncate' }, item.label),
									]
								}
								return item.href != null
									? h(
											'a',
											{
												...attrs,
												href: inactive ? undefined : item.href,
												role: inactive ? 'link' : undefined,
												draggable: false,
											},
											content(),
										)
									: h(
											Button,
											{ ...attrs, disabled: inactive, type: 'button' },
											{ default: content },
										)
							}),
							count > 0 &&
								position.x >= 0 &&
								h(
									'span',
									{
										ref: glass,
										'aria-hidden': true,
										'data-glass-host': '',
										'data-glass-dock-lens': '',
										class: `pointer-events-none absolute inset-y-0 rounded-full shadow-sm ring-1 ring-white/50 dark:ring-white/20 ${moving.value ? 'z-10 bg-white/20' : '-z-1 bg-white/60 dark:bg-white/15'}`,
										style: {
											width: 100 / count + '%',
											insetInlineStart: (position.x * 100) / count + '%',
										},
									},
									[
										moving.value &&
											h(GlassLayer, {
												backdrop: '[data-glass-dock]',
												live: true,
												swell: false,
												tint: 0.04,
												optics: lens,
											}),
									],
								),
						],
					),
				],
			)
		}
	},
})

export default GlassDock
