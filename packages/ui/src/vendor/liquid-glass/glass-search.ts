import {
	Command,
	CommandEmpty,
	CommandInput,
	CommandItem,
	CommandList,
	createCommandController,
} from '@ui-sdk/vue/command'
import {
	cloneVNode,
	computed,
	defineComponent,
	h,
	isVNode,
	ref,
	shallowRef,
	watch,
	watchPostEffect,
	type CSSProperties,
	type PropType,
	type VNodeChild,
} from 'vue'
import type { RenderPart } from './glass-parts'

import { getGlassEngine, stepSpring, type GlassTempo, type Spring } from './engine'
import {
	GlassLayer,
	useGlassStyles,
	useGlassTempo,
	type GlassMaterial,
	type GlassOptics,
} from './glass-layer'

// A layer icon can appear in the droplet, completion, filters and several results at once.
// Give each location a distinct VNode so that a later mount cannot move an existing SVG.
function copyIcon(icon: VNodeChild): VNodeChild {
	if (isVNode(icon)) return cloneVNode(icon)
	return Array.isArray(icon) ? icon.map(copyIcon) : icon
}

export type GlassSearchItem = {
	/** Identifies the result inside its layer. */
	value: string
	/** The text shown, and what typing is matched against. */
	label: string
	/** A second, quieter line under the label. */
	description?: string
	/** Default: its layer's icon. */
	icon?: VNodeChild
	/** More words typing matches. */
	keywords?: string[]
	disabled?: boolean
}

export type GlassSearchLayer = {
	value: string
	/** Names the layer: its droplet's and its chip's accessible name, and the chip's text. */
	label: string
	icon: VNodeChild
	/** Results known up front. Typing ranks them. */
	items?: GlassSearchItem[]
	/**
	 * Results that take a while: called with what was typed, and aborted when it changes. What it
	 * resolves with joins the list when it arrives (it is not filtered again, only ranked).
	 */
	search?: (query: string, signal: AbortSignal) => Promise<GlassSearchItem[]>
}

export type GlassSearchProps = {
	modelValue?: string
	query?: string
	layer?: string | null
	layers: GlassSearchLayer[]
	/** The field's accessible name. */
	label: string
	placeholder?: string
	/** Runs when a result is chosen: Enter on the highlighted one, or a press. Return a promise and the result stays pending until it settles; then the field empties. */
	onAction?: (item: GlassSearchItem, layer: GlassSearchLayer) => unknown
	onQueryChange?: (query: string) => void
	/** The layer the field looks in alone at first (its `value`). Default: every layer. */
	defaultLayer?: string | null
	onLayerChange?: (layer: string | null) => void
	/** How long the empty field waits, under focus or the pointer, before its layers bud off, in ms. Default 2000. */
	layersAfter?: number
	/** Play the field's arrival when it mounts: it comes in a little large, out of a blur. For a field that is summoned. Default `false`. */
	arrive?: boolean
	/** Shown when nothing matches. */
	empty?: VNodeChild
	/** The most results listed at once. Default 50. */
	limit?: number
	/** Glass look. Default `clear`: frosts and bends what is behind. `tinted` takes the field's own `bg-*` class. */
	material?: GlassMaterial
	/** Clear glass: how much tint covers the backdrop (0–1, default 0.74). */
	tint?: number
	/** Clear glass: how much the backdrop is frosted, in px like CSS `blur()` (default 3.5). */
	blur?: number
	/** Fine-tuning of the glass (see GlassOptics). */
	optics?: GlassOptics
	/** `quick`: the field grows into its results in 250 ms and shuts in 200 (Emil Kowalski's timings), not about 640 ms and 1.6 s. Default: the page's tempo (`setGlassTempo`), else `default`. */
	tempo?: GlassTempo
	/** Sizes the field: its width is yours (`w-96`, `w-full max-w-xl`). */
	className?: string
}

// The field is 48 px tall and so are its droplets. The engine draws four droplets at most.
const HEIGHT = 48
const DROPLETS = 4

/**
 * The field's own timing and measures, read on every render (the droplets' motion itself is the
 * engine's: BUD and SPRINGS.bud* in engine.ts). These values are the look: do not tune them casually.
 */
/**
 * The quick tempo (`tempo="quick"`, GlassTempo in engine.ts): Emil Kowalski's time for a list that
 * opens. Critically damped, the field is within 2% of its results by 250 ms and shut by 200 (about
 * 640 ms and 1.6 s by default); the text's room follows the droplets over 250 ms and 200.
 */
export const SEARCH_QUICK = {
	opening: { mass: 1, stiffness: 545, damping: 47 },
	closing: { mass: 1, stiffness: 841, damping: 58 },
	rowMs: 250,
	rowBackMs: 200,
}

export const SEARCH = {
	/** The gap between droplets, and between the field and the first one (px). */
	gap: 8,
	/** The field keeps at least this much of itself (px) when its droplets are out: fewer come out of a narrow one. */
	bodyMin: 120,
	/**
	 * The field growing into its results, and shutting over them: its height rides a spring with
	 * some weight. More `mass` makes it slower to start and to stop (and, past what `damping`
	 * holds, it swings past its place before it settles); more `stiffness` pulls it there harder;
	 * more `damping` calms it. Shutting is the softer of the two, so an emptied field never snaps.
	 */
	opening: { mass: 7, stiffness: 586, damping: 132 },
	closing: { mass: 4, stiffness: 307, damping: 132 },
	/** Typed in while its droplets are out, the field takes them back in first: it opens this much later (ms). */
	meltMs: 91,
	/** The text's own room follows the field's end: over this long as the droplets come out (ms), and this long as they go back in. */
	rowMs: 500,
	rowBackMs: 248,
	/**
	 * A droplet's icon rides with its droplet and comes in as it lands: it begins to show once the
	 * droplet is `iconFrom` of the way out (0–1) and is all there at `iconTo`. On the way it fades
	 * up, grows from its own centre (from `iconScale` × its size) and clears out of `iconBlur` px
	 * of blur. Each droplet has its own way out, so the icons come in order.
	 */
	iconFrom: 0.7,
	iconTo: 0.99,
	iconScale: 0.4,
	iconBlur: 7,
	/** A placeholder too long for the field flows through it at this speed (px a second), its two copies this far apart (px). */
	flowSpeed: 44,
	flowGap: 40,
	/** With `arrive`: the field comes in over this long (ms), from this much larger (×). */
	arriveMs: 149,
	arriveScale: 1.1,
}

// A flowing placeholder fades out at both ends of its room instead of being cut.
const FLOW_FADE =
	'linear-gradient(to right,transparent,#000 14px,#000 calc(100% - 14px),transparent)'
const FLOW_MASK: CSSProperties = { maskImage: FLOW_FADE, WebkitMaskImage: FLOW_FADE }

const ARRIVE_CSS = `
@keyframes glass-search-in{from{opacity:0;scale:var(--glass-search-from,1.1);filter:blur(4px)}}
[data-glass-arrive]{animation:glass-search-in var(--glass-search-ms,149ms) cubic-bezier(.2,.9,.3,1.12)}
@keyframes glass-search-fade{from{opacity:0}}
@media (prefers-reduced-motion:reduce){[data-glass-arrive]{animation:glass-search-fade .15s ease-out}}
`

// The field's own glass, under yours: Button's glass with a frosted face that takes only a
// quarter of the kit's light (inner shading, the reflection across the top, the caustic), a
// hairline of dark on its very edge, and vivid colour through it. Inside that hairline its rim is
// a button's: no line of its own, only the light. The rim
// keeps its light, which leans towards the pointer as it moves around the field: that is why
// `light` stays as it is and only the face's shares are turned down. Its shadow is Card's: as
// soft, as deep and as faint, whatever the field's own height (Card casts its in CSS; here the
// glass casts it, so it follows the droplets too), and it begins right at the field's edge.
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

// Letters compare without case or accents (ç = c, İ = i), so "sik" finds "Şikâyet".
const fold = (text: string) =>
	text.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').toLowerCase()

/** How well a result answers what was typed: 0 = not at all. The start of the label counts most, then the start of a word, then anywhere, then a keyword. */
function rank(item: GlassSearchItem, typed: string) {
	if (!typed) return 1
	const text = fold(item.label)
	if (text.startsWith(typed)) return 5
	if (text.split(/[\s\-_./]+/).some((word) => word.startsWith(typed))) return 4
	if (text.includes(typed)) return 3
	if (item.keywords?.some((word) => fold(word).includes(typed))) return 2
	return 0
}

type Row = { key: string; item: GlassSearchItem; layer: GlassSearchLayer; score: number }

const CHIP =
	'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-current/10 pr-2.5 pl-2 text-[13px] font-medium whitespace-nowrap outline-none select-none hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] [&_svg]:size-3.5 [&_svg]:shrink-0'
const rowClass =
	'flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-1.5 outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-current/10 data-[pending]:opacity-60'

export const GlassSearch = defineComponent({
	name: 'GlassSearch',
	props: {
		layers: { type: Array as PropType<GlassSearchLayer[]>, required: true },
		label: { type: String, required: true },
		placeholder: String,
		query: String,
		modelValue: String,
		layer: String as PropType<string | null>,
		defaultLayer: String as PropType<string | null>,
		onAction: Function as PropType<GlassSearchProps['onAction']>,
		layersAfter: { type: Number, default: 2000 },
		arrive: Boolean,
		empty: null as unknown as PropType<VNodeChild>,
		limit: { type: Number, default: 50 },
		material: { type: String as PropType<GlassMaterial>, default: 'clear' },
		tint: { type: Number, default: 0.74 },
		blur: { type: Number, default: 3.5 },
		optics: Object as PropType<GlassOptics>,
		tempo: String as PropType<GlassTempo>,
		className: String,
	},
	emits: ['queryChange', 'layerChange', 'update:modelValue', 'update:query', 'update:layer'],
	setup(props, { emit, slots, expose }) {
		useGlassStyles('liquid-glass-search', ARRIVE_CSS)
		const { gap: GAP, bodyMin: BODY_MIN, meltMs: MELT_MS } = SEARCH
		const tempo = useGlassTempo(() => props.tempo)
		const timing = computed(() => (tempo.value === 'quick' ? SEARCH_QUICK : SEARCH))
		const glass = computed(() => ({
			...OPTICS,
			...props.optics,
			dark: { ...OPTICS.dark, ...props.optics?.dark },
		}))
		const controller = createCommandController()
		expose({ focus: () => controller.focus(), controller })
		const text = ref(props.query ?? props.modelValue ?? '')
		const layer = ref<string | null>(
			props.layer === undefined ? (props.defaultLayer ?? null) : props.layer,
		)
		watch(
			() => props.query ?? props.modelValue,
			(next) => {
				if (next !== undefined) text.value = next
			},
		)
		watch(
			() => props.layer,
			(next) => {
				if (next !== undefined) layer.value = next
			},
		)
		const pick = (next: string | null) => {
			layer.value = next
			emit('update:layer', next)
			emit('layerChange', next)
			controller.focus()
		}
		const type = (next: string) => {
			text.value = next
			emit('update:query', next)
			emit('update:modelValue', next)
			emit('queryChange', next)
		}
		const chosenLayer = computed(() => props.layers.find((l) => l.value === layer.value) ?? null)
		const looking = computed(() => !!text.value || chosenLayer.value !== null)
		const remote = shallowRef<Record<string, GlassSearchItem[]>>({})
		const waiting = ref(0)
		// Keep the previous results until each new answer arrives. Discard results from obsolete requests.
		watchPostEffect((cleanup) => {
			const query = text.value
			if (!looking.value) {
				remote.value = {}
				return
			}
			const asked = props.layers.filter(
				(l) => l.search && (!layer.value || l.value === layer.value),
			)
			if (!asked.length) return
			const abort = new AbortController()
			waiting.value = asked.length
			for (const l of asked) {
				Promise.resolve()
					.then(() => l.search!(query, abort.signal))
					.then(
						(items) => {
							if (!abort.signal.aborted) remote.value = { ...remote.value, [l.value]: items }
						},
						() => {},
					)
					.finally(() => {
						if (!abort.signal.aborted) waiting.value--
					})
			}
			cleanup(() => {
				abort.abort()
				waiting.value = 0
			})
		})
		const matches = computed<{ rows: Row[]; answered: Set<GlassSearchLayer> }>(() => {
			const { layers, limit } = props
			const active = looking.value,
				query = text.value,
				chosen = chosenLayer.value
			if (!active) return { rows: [], answered: new Set() }
			const typed = fold(query.trim())
			const seen = new Set<string>()
			const found: Row[] = []
			for (const l of layers) {
				if (chosen && l !== chosen) continue
				const own = (l.items ?? []).map((item) => ({ item, score: rank(item, typed) }))
				// A layer that searched for itself has matched already: its results are only ranked.
				const sent = (remote.value[l.value] ?? []).map((item) => ({
					item,
					score: Math.max(1, rank(item, typed)),
				}))
				for (const { item, score } of [...own, ...sent]) {
					const key = `${l.value}:${item.value}`
					if (score <= 0 || seen.has(key)) continue
					seen.add(key)
					found.push({ key, item, layer: l, score })
				}
			}
			// The best first; equals keep the layers' order. Every layer that answered is named, also one whose results the limit left out.
			return {
				rows: found.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limit)),
				answered: new Set(found.map((row) => row.layer)),
			}
		})
		const results = computed(() => {
			const { rows, answered } = matches.value
			const chosen = chosenLayer.value,
				query = text.value
			const chips = chosen ? [] : props.layers.filter((l) => answered.has(l))
			const top = rows[0]
			// The best match completes what is typed, when it begins with it.
			const completion =
				top &&
				query &&
				query.length < 32 &&
				top.item.label.length > query.length &&
				fold(top.item.label.slice(0, query.length)) === fold(query)
					? top.item.label.slice(query.length)
					: ''

			return { rows, chips, chosen, query, top, completion, root: !chosen }
		})
		const opened = computed(
			() => looking.value && (matches.value.rows.length > 0 || !waiting.value),
		)
		const leaving = ref(false)
		let last = results.value
		watch(opened, (next) => {
			leaving.value = !next
		})
		const body = ref<HTMLElement | null>(null)
		const host = ref<HTMLElement | null>(null)
		const clip = ref<HTMLElement | null>(null)
		const bodyHeight = ref(0),
			width = ref(0)
		watchPostEffect((cleanup) => {
			const el = body.value,
				field = host.value
			if (!el || !field) return
			const measure = () => {
				bodyHeight.value = el.offsetHeight
				width.value = field.offsetWidth
			}
			measure()
			const ro = new ResizeObserver(measure)
			ro.observe(el)
			ro.observe(field)
			cleanup(() => ro.disconnect())
		})
		const focused = ref(false),
			hovered = ref(false),
			rested = ref(false),
			melting = ref(false)
		const drops = computed(() => {
			const fit = Math.min(DROPLETS, Math.floor((width.value - BODY_MIN) / (HEIGHT + GAP)))
			return props.layers.length > 1 && fit > 1 ? props.layers.slice(0, fit) : []
		})
		const waitable = computed(
			() => (focused.value || hovered.value) && !looking.value && drops.value.length > 0,
		)
		watch([waitable, () => props.layersAfter], ([canWait, ms], _, cleanup) => {
			rested.value = false
			if (!canWait) return
			const id = setTimeout(
				() => {
					rested.value = true
				},
				Math.max(0, ms),
			)
			cleanup(() => clearTimeout(id))
		})
		const separated = computed(() => waitable.value && rested.value)
		watch(separated, (apart, _, cleanup) => {
			melting.value = !apart
			if (apart) return
			const id = setTimeout(() => {
				melting.value = false
			}, MELT_MS)
			cleanup(() => clearTimeout(id))
		})
		// The field's height rides a spring (SEARCH.opening / SEARCH.closing): it grows into its
		// results once the droplets are back in, and shuts over them. Written straight to the host,
		// frame by frame, on the engine's frame (before the glass draws, so the glass has the host's
		// size of that same frame); the glass follows the host's size. Once shut, the results it kept
		// are let go. Open, a new count of results (typing) gives the field its new height at once: a
		// key is pressed many times, and the field would glide under every one of them.
		const spring: Spring = { x: HEIGHT, v: 0 }
		watchPostEffect((cleanup) => {
			const el = host.value,
				inside = clip.value
			if (!el || !inside) return
			const open = opened.value,
				time = timing.value
			const goal = HEIGHT + (open && !melting.value ? bodyHeight.value : 0)
			const land = () => {
				spring.x = goal
				spring.v = 0
				el.style.height = inside.style.height = `${goal}px`
				el.dispatchEvent(new Event('glass-measure'))
				if (!open) leaving.value = false
			}
			if (matchMedia('(prefers-reduced-motion: reduce)').matches) return land()
			// Already open and at rest, or open and the results are gone: the new height at once.
			const growing = Math.abs(spring.v) > 0.5
			if (open && !growing && spring.x > HEIGHT + 0.5) return land()
			const advance = (dt: number) => {
				const { mass, stiffness, damping } = open ? time.opening : time.closing
				const m = Math.max(0.05, mass)
				const k = Math.max(1, stiffness)
				const moving = stepSpring(
					spring,
					goal,
					{ omega: Math.sqrt(k / m), zeta: Math.max(0.05, damping) / (2 * Math.sqrt(k * m)) },
					Math.min(dt, 1 / 30),
				)
				// What cuts the results stays a frame behind the host, so they never show past the glass
				// on a frame the glass is late for.
				inside.style.height = el.style.height
				// A swing past the shut field is held just short of it: the field never thins to a line.
				el.style.height = `${Math.max(HEIGHT * 0.85, spring.x).toFixed(2)}px`
				el.dispatchEvent(new Event('glass-measure'))
				if (!moving) land()
				return moving
			}
			let done = false
			const engine = getGlassEngine()
			if (engine) {
				const release = engine.drive((dt) => !done && advance(dt))
				return cleanup(() => {
					done = true
					release()
				})
			}
			// Without the engine (no WebGL2: a plain field), on frames of its own.
			let raf = 0
			let last = 0
			const tick = (now: number) => {
				const dt = last ? (now - last) / 1000 : 1 / 60
				last = now
				if (advance(dt)) raf = requestAnimationFrame(tick)
			}
			raf = requestAnimationFrame(tick)
			cleanup(() => cancelAnimationFrame(raf))
		})

		const room2 = ref<HTMLElement | null>(null),
			sizer = ref<HTMLElement | null>(null)
		const flow = ref(0)
		watchPostEffect((cleanup) => {
			const box = room2.value,
				text = sizer.value
			if (!box || !text) return
			const measure = () => {
				flow.value = text.offsetWidth > box.clientWidth + 0.5 ? text.offsetWidth : 0
			}
			const ro = new ResizeObserver(measure)
			ro.observe(box)
			ro.observe(text)
			cleanup(() => ro.disconnect())
		})
		const onKeyDown = (e: KeyboardEvent) => {
			const { query, chosen, completion, top } = results.value
			const input = e.currentTarget as HTMLInputElement
			const atEnd = input.selectionStart === query.length && input.selectionEnd === query.length
			if (
				completion &&
				top &&
				((e.key === 'Tab' && !e.shiftKey) || (e.key === 'ArrowRight' && atEnd))
			) {
				e.preventDefault()
				type(top.item.label)
			} else if (e.key === 'Backspace' && !query && chosen) {
				e.preventDefault()
				pick(null)
			} else if (e.key === 'Escape' && (query || chosen)) {
				e.preventDefault()
				if (query) type('')
				else pick(null)
			}
		}

		// A press on the field's own glass (not on a button or a result) goes to the text.
		const onPointerDown = (e: PointerEvent) => {
			if (e.target instanceof Element && e.target.closest('button, input, [role="option"]')) return
			e.preventDefault()
			controller.focus()
		}

		const onAction = (value: string) => {
			const row = matches.value.rows.find((r) => r.key === value)
			if (!row) return
			const query = text.value
			const result = props.onAction?.(row.item, row.layer)
			Promise.resolve(result).then(
				() => {
					if (text.value === query) type('')
				},
				() => {},
			)
			return result
		}
		const line = (row: Row, root: boolean) =>
			slots.item?.(row) ?? [
				h(
					'span',
					{ 'aria-hidden': true, class: 'grid size-7 shrink-0 place-items-center [&_svg]:size-5' },
					[copyIcon(row.item.icon ?? row.layer.icon)],
				),
				h('span', { class: 'min-w-0 flex-1' }, [
					h('span', { class: 'block truncate text-[15px] leading-5 font-medium' }, row.item.label),
					row.item.description &&
						h(
							'span',
							{ class: 'block truncate text-xs leading-4 opacity-60' },
							row.item.description,
						),
				]),
				root && h('span', { class: 'shrink-0 pr-1 text-xs opacity-50' }, row.layer.label),
			]
		const searchField = () => {
			const { query, chosen, completion, top } = results.value
			const { placeholder, label } = props
			const apart = separated.value,
				time = timing.value
			const room = drops.value.length * (HEIGHT + GAP)
			return h(
				'div',
				{
					class:
						'flex h-12 items-center gap-2.5 pl-4 transition-[padding] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none',
					style: {
						paddingRight: (apart ? room + 8 : 14) + 'px',
						transitionDuration: (apart ? time.rowMs : time.rowBackMs) + 'ms',
					},
				},
				[
					h(
						'svg',
						{
							viewBox: '0 0 24 24',
							fill: 'none',
							stroke: 'currentColor',
							'stroke-width': 2,
							'stroke-linecap': 'round',
							'stroke-linejoin': 'round',
							'aria-hidden': true,
							class: 'size-[18px] shrink-0 opacity-60',
						},
						[h('circle', { cx: 11, cy: 11, r: 7 }), h('path', { d: 'm20 20-3.5-3.5' })],
					),
					chosen &&
						h(
							'button',
							{
								type: 'button',
								'aria-label': chosen.label,
								'aria-pressed': true,
								onClick: () => pick(null),
								class: CHIP,
							},
							[copyIcon(chosen.icon), chosen.label],
						),
					h('div', { ref: room2, class: 'relative h-full min-w-0 flex-1' }, [
						h(
							CommandInput,
							{
								'aria-label': label,
								placeholder,
								onKeydown: onKeyDown,
								autocomplete: 'off',
								autocorrect: 'off',
								spellcheck: false,
								enterkeyhint: 'search',
								class:
									'relative h-full w-full bg-transparent font-medium outline-none placeholder:text-transparent',
							},
							{
								render: ({ props }: RenderPart) =>
									h('input', { ...props, 'aria-expanded': opened.value }),
							},
						),
						placeholder &&
							h(
								'span',
								{
									'aria-hidden': true,
									class:
										'pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-current/50',
									style: flow.value && !query ? FLOW_MASK : undefined,
								},
								[
									h('span', { ref: sizer, class: 'invisible absolute' }, placeholder),
									!query &&
										(flow.value
											? h(
													'span',
													{
														'data-glass-marquee': '',
														class: 'flex w-max',
														style: {
															'--glass-marquee-duration':
																(
																	(flow.value + SEARCH.flowGap) /
																	Math.max(1, SEARCH.flowSpeed)
																).toFixed(2) + 's',
														},
													},
													[0, 1].map((key) =>
														h(
															'span',
															{ key, style: { paddingRight: SEARCH.flowGap + 'px' } },
															placeholder,
														),
													),
												)
											: placeholder),
								],
							),
						completion &&
							h(
								'span',
								{
									'aria-hidden': true,
									class:
										'pointer-events-none absolute inset-0 flex items-center overflow-hidden font-medium whitespace-pre',
								},
								[
									h('span', { class: 'invisible' }, query),
									h('span', { class: 'rounded-[5px] bg-current/15' }, completion),
									h('span', { class: 'truncate font-normal opacity-50' }, ' — ' + top.layer.label),
								],
							),
					]),
					opened.value &&
						top &&
						!melting.value &&
						h(
							'span',
							{
								key: top.key,
								'aria-hidden': true,
								class: 'grid size-6 shrink-0 place-items-center [&_svg]:size-5',
							},
							[copyIcon(top.item.icon ?? top.layer.icon)],
						),
				],
			)
		}
		const searchResults = () => {
			const open = opened.value
			if (open) last = results.value
			const shown = last
			const visible = open || leaving.value
			const rows = results.value.rows
			return h('div', { ref: body }, [
				visible && h('div', { 'aria-hidden': true, class: 'mx-4 h-px bg-current/10' }),
				visible &&
					shown.chips.length > 1 &&
					h(
						'div',
						{ class: 'flex gap-1.5 overflow-x-auto px-3 pt-2.5 [scrollbar-width:none]' },
						shown.chips.map((l) =>
							h(
								'button',
								{
									key: l.value,
									type: 'button',
									'data-glass-pick': '',
									'aria-pressed': false,
									tabindex: open ? 0 : -1,
									class: CHIP,
									onClick: () => pick(l.value),
								},
								[copyIcon(l.icon), l.label],
							),
						),
					),
				h(
					CommandList,
					{
						class: [
							'max-h-[min(20rem,60vh)] overflow-y-auto overscroll-contain outline-none',
							open && rows.length && 'p-1.5',
						],
					},
					() =>
						open &&
						rows.map((row) =>
							h(
								CommandItem,
								{
									key: row.key,
									value: row.key,
									label: row.item.label,
									disabled: row.item.disabled,
									'data-glass-item': '',
									class: rowClass,
								},
								() => line(row, shown.root),
							),
						),
				),
				leaving.value &&
					shown.rows.length > 0 &&
					h(
						'div',
						{ 'aria-hidden': true, class: 'max-h-[min(20rem,60vh)] overflow-hidden p-1.5' },
						shown.rows.map((row, i) =>
							h(
								'div',
								{ key: row.key, 'data-highlighted': i === 0 ? '' : undefined, class: rowClass },
								line(row, shown.root),
							),
						),
					),
				open &&
					!waiting.value &&
					rows.length === 0 &&
					h(
						CommandEmpty,
						{ class: 'px-4 py-6 text-center text-sm opacity-60' },
						() => slots.empty?.() ?? props.empty ?? 'No results',
					),
			])
		}
		const droplets = () => {
			const apart = separated.value
			const focus =
				'clamp(0, (var(--glass-drop-out, 1) - ' +
				SEARCH.iconFrom +
				') / ' +
				Math.max(0.01, SEARCH.iconTo - SEARCH.iconFrom) +
				', 1)'
			return drops.value.map((l, i) =>
				h(
					'button',
					{
						key: l.value,
						type: 'button',
						'data-glass-drop': '',
						'aria-label': l.label,
						title: l.label,
						'aria-pressed': false,
						'aria-hidden': !apart || undefined,
						tabindex: apart ? 0 : -1,
						onClick: () => pick(l.value),
						style: {
							right: (drops.value.length - 1 - i) * (HEIGHT + GAP) + 'px',
							translate: 'var(--glass-drop-x, 0px) 0',
							scale: 'var(--glass-drop-size, 1)',
						},
						class: [
							'absolute top-0 grid size-12 cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] [&_svg]:size-5',
							!apart &&
								'pointer-events-none [[data-glass-host]:not([data-glass-ready])_&]:opacity-0',
						],
					},
					[
						h('span', {
							'aria-hidden': true,
							'data-glass-fallback': '',
							class:
								'absolute inset-0 -z-10 rounded-full border border-black/10 bg-white/70 backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/70',
						}),
						h(
							'span',
							{
								'aria-hidden': true,
								class: 'grid place-items-center',
								style: {
									opacity: focus,
									scale:
										'calc(' +
										SEARCH.iconScale +
										' + ' +
										(1 - SEARCH.iconScale) +
										' * ' +
										focus +
										')',
									filter: 'blur(calc((1 - ' + focus + ') * ' + SEARCH.iconBlur + 'px))',
								},
							},
							[slots.layerIcon?.({ layer: l }) ?? copyIcon(l.icon)],
						),
					],
				),
			)
		}

		return () =>
			h(
				Command,
				{
					controller,
					query: text.value,
					onQueryChange: type,
					filter: false,
					status: waiting.value ? 'loading' : 'idle',
					onAction,
					onFocusin: () => {
						focused.value = true
					},
					onFocusout: (e: FocusEvent) => {
						if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null))
							focused.value = false
					},
					onPointerenter: (e: PointerEvent) => {
						if (e.pointerType === 'mouse') hovered.value = true
					},
					onPointerleave: () => {
						hovered.value = false
					},
					'data-glass-arrive': props.arrive ? '' : undefined,
					style: props.arrive
						? {
								'--glass-search-from': SEARCH.arriveScale,
								'--glass-search-ms': SEARCH.arriveMs + 'ms',
							}
						: undefined,
					class: [
						'relative h-12 w-80 max-w-full',
						(opened.value || leaving.value) && 'z-20',
						props.className,
					],
				},
				() =>
					h(
						'div',
						{
							ref: host,
							'data-glass-host': '',
							'data-state': opened.value ? 'open' : 'closed',
							onPointerdown: onPointerDown,
							class: [
								'group/glass absolute inset-x-0 top-0 h-12 cursor-text rounded-[24px] text-[16px]',
								fallback[props.material],
							],
						},
						[
							h(GlassLayer, {
								material: props.material,
								tint: props.tint,
								blur: props.blur,
								swell: false,
								droplet: separated.value ? 'apart' : 'merged',
								restHeight: HEIGHT,
								optics: glass.value,
							}),
							h(
								'div',
								{
									ref: clip,
									class: 'absolute inset-x-0 top-0 h-12 overflow-hidden rounded-[inherit]',
								},
								[searchField(), searchResults()],
							),
							droplets(),
						],
					),
			)
	},
})

export default GlassSearch
