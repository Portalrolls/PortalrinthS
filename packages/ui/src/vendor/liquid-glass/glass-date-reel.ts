import {
	DateInput,
	DateInputSegment,
	createDateInputController,
	type DateInputSegmentData,
} from '@ui-sdk/vue/date-input'
import { TimeInput, TimeInputSegment, createTimeInputController } from '@ui-sdk/vue/time-input'
import {
	computed,
	defineComponent,
	h,
	onBeforeUnmount,
	onMounted,
	onUpdated,
	ref,
	type Component,
} from 'vue'
import type { PartProps } from './glass-parts'

import { rubberBand, stepSpring, type Spring } from './engine'

export type GlassDateReelMode = 'datetime' | 'date' | 'time'

type DateInputProps = PartProps<typeof DateInput>

export type GlassDateReelProps = {
	/** Which reels: date and time (default), the date alone, or the time alone. */
	mode?: GlassDateReelMode
	/** The value, as UI SDK's Date Input takes it: `"2026-12-10T09:00"`, `"2026-12-10"` or `"09:00"`. Pass it to control the picker. */
	modelValue?: string | null
	value?: string | null
	/** The value it starts with when uncontrolled. Left out, the reels start at now. */
	defaultValue?: string | null
	/** Runs once a reel has come to rest on a new entry, and on every change from the keyboard. */
	onValueChange?: DateInputProps['onValueChange']
	/** The earliest value (ISO). Also where the year reel begins (default: 100 years back). */
	min?: string
	/** The latest value (ISO). Also where the year reel ends (default: 20 years ahead). */
	max?: string
	/** A 12 or 24 hour clock. Defaults to the locale's. */
	hourCycle?: 12 | 24
	/** The language for the reels' order, month names and AM/PM. Defaults to the page's. */
	locale?: string
	/** Dates that can't be chosen (UI SDK's matchers). Date modes only. */
	unavailable?: DateInputProps['unavailable']
	/** Minutes between two entries of the minute reel: 1 (default), 5, 10, 15 or 30. */
	minuteStep?: 1 | 5 | 10 | 15 | 30
	/** The reels turn in, one after another, the first time the picker is seen. Default `true`. */
	intro?: boolean
	disabled?: boolean
	readOnly?: boolean
	required?: boolean
	/** Submits the ISO value under this name. */
	name?: string
	form?: string
	/** UI SDK's controller (`createDateInputController()`, or `createTimeInputController()` with `mode="time"`), to set the value from elsewhere: the reels turn to it. */
	controller?: { setValue: (value: string | null) => boolean; getValue: () => string | null }
	'aria-label'?: string
	'aria-labelledby'?: string
	/** On the picker: its width (it is as wide as its reels by default). */
	className?: string
}

/**
 * The reels' geometry and motion, in rows (one row = `row` px). Measured on Arc UI's Date reel:
 * do not tune casually.
 *   angle   — a row turns the drum this far (radians: 20°)
 *   radius  — the drum's radius, in rows
 *   depth   — how far the eye is, in radii (the perspective that narrows a row as it turns away)
 *   fade    — a row's opacity is cos(angle)^fade
 *   drag    — px the finger moves for one row (about a row of the drum's arc at the band)
 *   friction — a flick glides on with velocity × e^(−friction·t), and lands on the entry it reaches
 *   spring  — a reel let go or stepped by a key settles on this spring
 *   set     — a value set from outside (the controller, a reset) turns the reels on this softer one
 *   stretch — past its first or last entry a reel follows the finger through rubberBand(d, limit, resistance)
 *   wheel   — px of a wheel's deltaY for one row, followed on a stiffer spring (`wheelSpring`)
 *   stagger — seconds between two reels setting off together (the way in, a value set from outside)
 *   intro   — rows each reel turns on its way in (one more for each reel after the first)
 *   reveal  — the reels' fade on their way in: its length, its curve, and how long after its start the reel turns
 */
export const DATE_REEL = {
	row: 36,
	angle: (20 * Math.PI) / 180,
	radius: 3.36,
	depth: 4,
	fade: 1.5,
	drag: 42,
	friction: 3,
	spring: { omega: 17.5, zeta: 1.04 },
	set: { omega: 12.75, zeta: 1.04 },
	stretch: { limit: 3, resistance: 0.5 },
	wheel: 60,
	wheelSpring: { omega: 52.5, zeta: 1.18 },
	stagger: 0.07,
	intro: 6,
	reveal: { duration: 0.36, ease: 'cubic-bezier(.22,1,.36,1)', turn: 0.12 },
}

// Rows drawn on each side of the band: past 4, a row has turned away (its angle passes 90°).
const SIDE = 5
const NODES = SIDE * 2 + 1

/** Calls `change` whenever the page's language (`<html lang>`) changes: a site that switches language without a reload. */
const onPageLang = (change: () => void) => {
	const watch = new MutationObserver(change)
	watch.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
	return () => watch.disconnect()
}
/** The fade of a reel on its way in, after the reels before it. */
const fade = (order: number) =>
	`opacity ${DATE_REEL.reveal.duration}s ${DATE_REEL.reveal.ease} ${order * DATE_REEL.stagger}s`
const mod = (a: number, n: number) => ((a % n) + n) % n
const pad2 = (v: number) => String(v).padStart(2, '0')
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

type Type = DateInputSegmentData['type']

/** What a reel shows: its entries (min + i × step, i < count), whether it goes round, and their names. */
type Spec = {
	type: Type
	min: number
	count: number
	step: number
	cyclic: boolean
	label: (value: number) => string
}

type Reel = {
	spec: Spec
	/** Position in entries (fractional while it turns; a cyclic reel's may leave 0…count, its names go round). */
	pos: number
	/** The entry the reel was last sent to (an index), and the value UI SDK holds for it. */
	target: number
	value: number | null
	motion: 'rest' | 'drag' | 'glide' | 'spring' | 'wheel'
	spring: Spring
	/** The spring it settles on (DATE_REEL.spring, or DATE_REEL.set for a value set from outside). */
	pace: { omega: number; zeta: number }
	/** Glide: the rate the remaining distance falls at (per second). */
	rate: number
	/** Seconds before its motion starts (a stagger). */
	wait: number
	/** The motion is the user's: commit the entry it lands on. */
	commit: boolean
	wheelTarget: number
	wheelIdle: number
	drag: {
		y0: number
		pos0: number
		samples: { t: number; y: number }[]
		moved: number
		pointer: number
	} | null
	el: HTMLElement | null
	drum: HTMLElement[]
	lens: HTMLElement[]
	shown: string[]
}

const index = (spec: Spec, value: number) => Math.round((value - spec.min) / spec.step)
const valueAt = (spec: Spec, i: number) =>
	spec.min +
	(spec.cyclic ? mod(i, spec.count) : Math.max(0, Math.min(spec.count - 1, i))) * spec.step

/** The ISO value for these segments with one of them changed (empty ones take now). */
function compose(
	segments: DateInputSegmentData[],
	mode: GlassDateReelMode,
	change: Partial<Record<Type, number>>,
) {
	const now = new Date()
	const f: Partial<Record<Type, number>> = {}
	for (const s of segments) if (s.editable) f[s.type] = change[s.type] ?? s.value ?? undefined
	const has = (t: Type) => segments.some((s) => s.type === t)
	const twelve = has('dayPeriod')
	const hour24 = !has('hour')
		? 0
		: twelve
			? ((f.hour ?? (now.getHours() % 12 || 12)) % 12) +
				((f.dayPeriod ?? (now.getHours() >= 12 ? 1 : 0)) === 1 ? 12 : 0)
			: (f.hour ?? now.getHours())
	let time = `${pad2(hour24)}:${pad2(f.minute ?? 0)}`
	if (has('second')) time += `:${pad2(f.second ?? 0)}`
	if (mode === 'time') return time
	const year = f.year ?? now.getFullYear()
	const month = f.month ?? now.getMonth() + 1
	const day = Math.min(f.day ?? now.getDate(), daysIn(year, month))
	const date = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`
	return mode === 'date' ? date : `${date}T${time}`
}

/** Now, as the value of this mode, on the minute step. */
function nowValue(mode: GlassDateReelMode, step: number) {
	const d = new Date()
	d.setMinutes(Math.round(d.getMinutes() / step) * step, 0, 0)
	const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
	const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
	return mode === 'time' ? time : mode === 'date' ? date : `${date}T${time}`
}

/** All the reels of one picker, and the one loop that turns them. */
class Reels {
	reels = new Map<Type, Reel>()
	raf = 0
	last = 0
	reduced = false
	commit: (type: Type, value: number) => void = () => {}
	/** When a key last went down in a reel: a value that changes just after it is the key's. */
	keyAt = -Infinity

	wake() {
		if (this.raf || typeof window === 'undefined') return
		this.last = performance.now()
		this.raf = requestAnimationFrame(this.frame)
	}

	stop() {
		cancelAnimationFrame(this.raf)
		this.raf = 0
	}

	frame = (now: number) => {
		this.raf = 0
		const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000))
		this.last = now
		let moving = false
		for (const reel of this.reels.values()) {
			if (this.step(reel, dt)) moving = true
			this.draw(reel)
		}
		if (moving) this.wake()
	}

	/** Sends a reel to an entry on the spring, from where it is and as fast as it goes. */
	settle(reel: Reel, target: number, { commit = false, wait = 0, pace = DATE_REEL.spring } = {}) {
		reel.target = target
		reel.pace = pace
		reel.commit = commit
		reel.wait = wait
		reel.motion = 'spring'
		reel.spring.x = reel.pos
		if (this.reduced) reel.wait = 0
		this.wake()
	}

	/** The entry a reel would land on from where it is, going `delta` entries on (clamped when it ends). */
	land(reel: Reel, at: number) {
		const i = Math.round(at)
		return reel.spec.cyclic ? i : Math.max(0, Math.min(reel.spec.count - 1, i))
	}

	step(reel: Reel, dt: number): boolean {
		if (reel.motion === 'rest' || reel.motion === 'drag') return false
		if (reel.wait > 0) {
			reel.wait -= dt
			return true
		}
		if (this.reduced) {
			if (reel.motion === 'wheel') reel.target = this.land(reel, reel.wheelTarget)
			reel.pos = reel.target
			return this.rest(reel)
		}
		if (reel.motion === 'glide') {
			const left = (reel.target - reel.pos) * Math.exp(-reel.rate * dt)
			reel.pos = reel.target - left
			reel.spring.v = reel.rate * left
			if (Math.abs(left) < 0.002) {
				reel.pos = reel.target
				return this.rest(reel)
			}
			return true
		}
		if (reel.motion === 'wheel') {
			reel.wheelIdle += dt
			if (reel.wheelIdle > 0.15) reel.wheelTarget = this.land(reel, reel.wheelTarget)
			const moving = stepSpring(reel.spring, reel.wheelTarget, DATE_REEL.wheelSpring, dt)
			reel.pos = reel.spring.x
			if (!moving && reel.wheelIdle > 0.15) {
				reel.target = reel.wheelTarget
				return this.rest(reel)
			}
			return true
		}
		const moving = stepSpring(reel.spring, reel.target, reel.pace, dt)
		reel.pos = reel.spring.x
		return moving || !this.rest(reel)
	}

	/** The reel has landed: keep its position small, and hand UI SDK the entry if the user turned it there. */
	rest(reel: Reel) {
		const { spec } = reel
		reel.motion = 'rest'
		reel.spring.v = 0
		if (spec.cyclic) {
			const wrapped = mod(reel.target, spec.count)
			reel.pos += wrapped - reel.target
			reel.target = wrapped
		}
		reel.spring.x = reel.pos
		if (reel.commit) {
			reel.commit = false
			const value = valueAt(spec, reel.target)
			if (value !== reel.value) {
				reel.value = value
				this.commit(spec.type, value)
			}
		}
		return false
	}

	/** Lays the reel's rows on the drum: up and down a circle, narrowed by perspective, faded as they turn away. */
	draw(reel: Reel) {
		const { row, angle, radius, depth, fade } = DATE_REEL
		const R = radius * row
		const D = depth * R
		const base = Math.round(reel.pos)
		for (let k = -SIDE; k <= SIDE; k++) {
			const i = base + k
			const slot = mod(i, NODES)
			const off = i - reel.pos
			const theta = off * angle
			const inside = reel.spec.cyclic || (i >= 0 && i < reel.spec.count)
			const text = inside ? reel.spec.label(valueAt(reel.spec, i)) : ''
			const visible = Math.abs(theta) < Math.PI / 2 - 1e-3
			const cos = Math.cos(theta)
			const p = D / (D + R * (1 - cos))
			const transform = visible
				? `translate3d(0px, ${(R * Math.sin(theta)).toFixed(2)}px, 0px) scale(${p.toFixed(4)}, ${(p * cos).toFixed(4)})`
				: 'scale(0)'
			const opacity = visible ? Math.pow(cos, fade).toFixed(3) : '0'
			for (const [nodes, lens] of [
				[reel.drum, false],
				[reel.lens, true],
			] as const) {
				const node = nodes[slot]
				if (!node) continue
				if (reel.shown[slot + (lens ? NODES : 0)] !== text) {
					node.textContent = text
					reel.shown[slot + (lens ? NODES : 0)] = text
				}
				node.style.transform = transform
				node.style.opacity = lens ? (visible ? '1' : '0') : opacity
			}
		}
	}
}

/** The names of a type's entries in this locale. */
function specOf(
	segment: DateInputSegmentData,
	locale: string | undefined,
	step: number,
	years: [number, number],
): Spec {
	const { type } = segment
	if (type === 'month') {
		const fmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
		const names = Array.from({ length: 12 }, (_, m) => fmt.format(Date.UTC(2001, m, 1)))
		return { type, min: 1, count: 12, step: 1, cyclic: true, label: (v) => names[v - 1] ?? '' }
	}
	if (type === 'year')
		return {
			type,
			min: years[0],
			count: years[1] - years[0] + 1,
			step: 1,
			cyclic: false,
			label: String,
		}
	if (type === 'dayPeriod') {
		const fmt = new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true, timeZone: 'UTC' })
		const name = (h: number) =>
			fmt.formatToParts(Date.UTC(2001, 0, 1, h)).find((p) => p.type === 'dayPeriod')?.value ??
			(h < 12 ? 'AM' : 'PM')
		const names = [name(9), name(21)]
		return { type, min: 0, count: 2, step: 1, cyclic: false, label: (v) => names[v] ?? '' }
	}
	const s = type === 'minute' ? step : 1
	const twoDigits = type === 'minute' || type === 'second' || (type === 'hour' && segment.min === 0)
	return {
		type,
		min: segment.min,
		count: Math.floor((segment.max - segment.min) / s) + 1,
		step: s,
		cyclic: true,
		label: (v) => (twoDigits ? pad2(v) : String(v)),
	}
}

const height = 2 * DATE_REEL.radius * DATE_REEL.row
const band = { top: (height - DATE_REEL.row) / 2 + 'px', height: DATE_REEL.row + 'px' }
type Segments = { segments: DateInputSegmentData[]; disabled: boolean; readOnly: boolean }

export const GlassDateReel = defineComponent(
	(props: GlassDateReelProps, { attrs }) => {
		const reels = new Reels()
		const root = ref<HTMLElement | null>(null)
		const intro = ref<'wait' | 'play' | 'done'>(props.intro === false ? 'done' : 'wait')
		const mode = computed(() => props.mode ?? 'datetime')
		const step = computed(() => props.minuteStep ?? 1)
		const own = computed(() =>
			mode.value === 'time' ? createTimeInputController() : createDateInputController(),
		)
		const ctl = computed(() => props.controller ?? own.value)
		const lang = ref('en-US')
		const locale = computed(() => props.locale ?? lang.value)
		const start = ref(props.defaultValue)
		const useNow =
			props.defaultValue === undefined &&
			props.modelValue === undefined &&
			props.value === undefined
		const years = computed<[number, number]>(() => {
			const year = new Date().getFullYear()
			return [
				Number(props.min?.slice(0, 4)) || year - 100,
				Number(props.max?.slice(0, 4)) || year + 20,
			]
		})
		let segments: DateInputSegmentData[] = []
		reels.commit = (type, value) => {
			ctl.value.setValue(compose(segments, mode.value, { [type]: value }))
		}

		let stop: (() => void) | undefined
		onMounted(() => {
			// Defer the user's local clock and locale until after hydration.
			if (useNow) start.value = nowValue(mode.value, step.value)
			const readLang = () => {
				lang.value = document.documentElement.lang || navigator.language
			}
			readLang()
			const stopLang = onPageLang(readLang)
			const media = window.matchMedia('(prefers-reduced-motion: reduce)')
			const read = () => {
				reels.reduced = media.matches
			}
			read()
			media.addEventListener('change', read)
			let io: IntersectionObserver | undefined
			if (
				intro.value === 'wait' &&
				root.value &&
				!media.matches &&
				typeof IntersectionObserver !== 'undefined'
			) {
				io = new IntersectionObserver(
					(entries) => {
						if (!entries.some((e) => e.isIntersecting)) return
						io?.disconnect()
						let order = 0
						for (const reel of reels.reels.values()) {
							const { spec } = reel
							const to = reel.target
							let from = to - DATE_REEL.intro - order
							if (!spec.cyclic && from < 0)
								from =
									to + DATE_REEL.intro + order < spec.count
										? to + DATE_REEL.intro + order
										: to === 0
											? Math.min(spec.count - 1, 1)
											: 0
							reel.pos = from
							reel.motion = 'glide'
							reel.rate = DATE_REEL.friction
							reel.wait = order * DATE_REEL.stagger + DATE_REEL.reveal.turn
							reel.commit = false
							reels.draw(reel)
							order++
						}
						intro.value = 'play'
						reels.wake()
					},
					{ threshold: 0.5 },
				)
				io.observe(root.value)
			} else intro.value = 'done'
			stop = () => {
				io?.disconnect()
				stopLang()
				media.removeEventListener('change', read)
				reels.stop()
			}
		})
		onBeforeUnmount(() => stop?.())

		return () => {
			const { class: classes, style, ...rest } = attrs
			const time = mode.value === 'time'
			return h(
				'div',
				{
					ref: root,
					class: ['relative inline-flex select-none', classes, props.className],
					style,
					'data-glass-control': '',
					'data-reel-intro': intro.value === 'wait' ? '' : undefined,
				},
				[
					h(
						(time ? TimeInput : DateInput) as Component,
						{
							...rest,
							key: mode.value + (useNow && start.value ? '-clock' : ''),
							class: 'relative isolate flex',
							controller: ctl.value,
							min: props.min,
							max: props.max,
							locale: locale.value,
							value: props.modelValue === undefined ? props.value : props.modelValue,
							defaultValue: start.value,
							...(time
								? {}
								: {
										granularity: mode.value === 'date' ? 'day' : 'minute',
										unavailable: props.unavailable,
									}),
						},
						{
							default: ({ state }: { state: Segments }) => {
								segments = state.segments
								return h(ReelRow, {
									segments,
									reels,
									disabled: state.disabled,
									readOnly: state.readOnly,
									mode: mode.value,
									locale: locale.value,
									step: step.value,
									years: years.value,
									ctl: ctl.value,
									playing: intro.value === 'play',
								})
							},
						},
					),
				],
			)
		}
	},
	{
		name: 'GlassDateReel',
		inheritAttrs: false,
		props: [
			'mode',
			'minuteStep',
			'intro',
			'controller',
			'locale',
			'defaultValue',
			'modelValue',
			'value',
			'min',
			'max',
			'className',
			'unavailable',
		],
	},
)

type RowOptions = Segments & {
	reels: Reels
	locale: string
	step: number
	years: [number, number]
	mode: GlassDateReelMode
	ctl: { setValue: (value: string | null) => boolean }
	playing: boolean
}
const rowOptions = [
	'reels',
	'locale',
	'step',
	'years',
	'mode',
	'ctl',
	'playing',
	'disabled',
	'readOnly',
] as const

const ReelRow = defineComponent(
	(props: RowOptions) => {
		const reels = props.reels
		// External changes travel the shorter way round the reel, with the keyboard's faster spring.
		onUpdated(() => {
			const { segments } = props
			const pace = performance.now() - reels.keyAt < 250 ? DATE_REEL.spring : DATE_REEL.set
			let order = 0
			for (const s of segments) {
				const reel = reels.reels.get(s.type)
				if (!s.editable || !reel || s.value === null) continue
				// A value past a reel that ends (a year typed outside its wheel) holds the reel at its end.
				const want = reel.spec.cyclic
					? index(reel.spec, s.value)
					: Math.max(0, Math.min(reel.spec.count - 1, index(reel.spec, s.value)))
				const current = reel.spec.cyclic ? mod(reel.target, reel.spec.count) : reel.target
				reel.value = s.value
				if (want === current) continue
				if (reel.motion === 'drag') continue
				let to = want
				if (reel.spec.cyclic) {
					const n = reel.spec.count
					let d = mod(want - current, n)
					if (d > n / 2) d -= n
					to = reel.target + d
				}
				reels.settle(reel, to, { wait: order * DATE_REEL.stagger, pace })
				order++
			}
		})
		return () => {
			const { segments, ...shared } = props
			return [
				h('div', {
					'aria-hidden': true,
					class:
						'pointer-events-none absolute inset-x-0 z-[1] rounded-xl bg-black/[0.05] dark:bg-white/[0.1]',
					style: band,
				}),
				segments
					.filter((s) => s.editable)
					.map((segment, order) => h(ReelColumn, { ...shared, key: segment.type, segment, order })),
				segments
					.filter((s) => !s.editable)
					.map((segment) =>
						h(props.mode === 'time' ? TimeInputSegment : DateInputSegment, {
							key: segment.key,
							segment,
							class: 'hidden',
						}),
					),
			]
		}
	},
	{ name: 'ReelRow', props: ['segments', ...rowOptions] },
)

type ColumnOptions = Omit<RowOptions, 'segments'> & { segment: DateInputSegmentData; order: number }

const ReelColumn = defineComponent(
	(props: ColumnOptions) => {
		const reels = props.reels
		const el = ref<HTMLDivElement | null>(null)
		const drum = ref<HTMLElement | null>(null)
		const lens = ref<HTMLElement | null>(null)
		// Reuse the spec while the value changes, until the range changes too (e.g. a shorter month).
		const range = computed(() =>
			[
				props.segment.type,
				props.segment.min,
				props.segment.max,
				props.locale,
				props.step,
				...props.years,
			].join(':'),
		)
		let lastRange = ''
		let lastSpec: Spec
		const settings = computed(() => {
			if (range.value !== lastRange) {
				lastRange = range.value
				lastSpec = specOf(props.segment, props.locale, props.step, props.years)
			}
			return lastSpec
		})
		const sync = () => {
			const segment = props.segment
			const spec = settings.value
			if (reels.reels.get(segment.type)?.spec === spec) return
			let reel = reels.reels.get(segment.type)
			const raw = segment.value === null ? 0 : index(spec, segment.value)
			const at = spec.cyclic ? raw : Math.max(0, Math.min(spec.count - 1, raw))
			if (!reel) {
				reel = {
					spec,
					pos: at,
					target: at,
					value: segment.value,
					motion: 'rest',
					spring: { x: at, v: 0 },
					pace: DATE_REEL.spring,
					rate: DATE_REEL.friction,
					wait: 0,
					commit: false,
					wheelTarget: at,
					wheelIdle: 0,
					drag: null,
					el: null,
					drum: [],
					lens: [],
					shown: [],
				}
				reels.reels.set(segment.type, reel)
			} else if (reel.spec !== spec) {
				const resting = reel.motion === 'rest'
				reel.spec = spec
				if (resting) reel.pos = reel.target = reel.spring.x = at
			}
			reel.el = el.value
			reel.drum = Array.from(drum.value?.children ?? []) as HTMLElement[]
			reel.lens = Array.from(lens.value?.children ?? []) as HTMLElement[]
			reel.shown = []
			reels.draw(reel)
		}
		onMounted(sync)
		onUpdated(sync)
		onBeforeUnmount(() => reels.reels.delete(props.segment.type))

		const onWheel = (e: WheelEvent) => {
			const { segment, disabled, readOnly } = props
			const spec = settings.value
			const node = e.currentTarget as HTMLElement
			const reel = reels.reels.get(segment.type)
			if (!reel || disabled || readOnly) return
			e.preventDefault()
			const dy =
				e.deltaMode === 1
					? e.deltaY * 16
					: e.deltaMode === 2
						? e.deltaY * node.clientHeight
						: e.deltaY
			if (reel.motion !== 'wheel') {
				reel.wheelTarget = reel.motion === 'rest' ? reel.target : reel.pos
				reel.spring.x = reel.pos
			}
			reel.motion = 'wheel'
			reel.commit = true
			reel.wait = 0
			reel.wheelIdle = 0
			reel.wheelTarget += dy / DATE_REEL.wheel
			if (!spec.cyclic) reel.wheelTarget = Math.max(0, Math.min(spec.count - 1, reel.wheelTarget))
			reels.wake()
		}

		const rowPx = DATE_REEL.drag

		const onPointerDown = (e: PointerEvent) => {
			const reel = reels.reels.get(props.segment.type)
			if (!reel || props.disabled || e.button !== 0 || reel.drag) return
			const target = e.currentTarget as HTMLElement
			// The press focuses the reel's input (for the keyboard) without placing a caret or selecting,
			// and without the focus ring: an input shows it however it was focused, so a press marks it
			// (`data-pressed`) and the ring waits for a key.
			e.preventDefault()
			const input = target.querySelector('input') as HTMLInputElement | null
			if (input) {
				input.dataset.pressed = ''
				input.focus({ preventScroll: true })
			}
			if (props.readOnly) return
			target.setPointerCapture(e.pointerId)
			// A reel caught while it turns stops where it is.
			reel.motion = 'drag'
			reel.wait = 0
			reel.drag = {
				y0: e.clientY,
				pos0: reel.pos,
				samples: [{ t: performance.now(), y: e.clientY }],
				moved: 0,
				pointer: e.pointerId,
			}
			target.closest('[data-slot]')?.setAttribute('data-dragging', '')
		}

		const onPointerMove = (e: PointerEvent) => {
			const reel = reels.reels.get(props.segment.type)
			const drag = reel?.drag
			if (!reel || !drag || drag.pointer !== e.pointerId) return
			drag.moved = Math.max(drag.moved, Math.abs(e.clientY - drag.y0))
			drag.samples.push({ t: performance.now(), y: e.clientY })
			if (drag.samples.length > 8) drag.samples.shift()
			// One row per row of arc at the band: the drum's face moves with the finger.
			const raw = drag.pos0 - (e.clientY - drag.y0) / rowPx
			const { limit, resistance } = DATE_REEL.stretch
			const last = reel.spec.count - 1
			reel.pos = reel.spec.cyclic
				? raw
				: raw < 0
					? -rubberBand(-raw, limit, resistance)
					: raw > last
						? last + rubberBand(raw - last, limit, resistance)
						: raw
			reels.draw(reel)
		}

		const onPointerUp = (e: PointerEvent) => {
			const reel = reels.reels.get(props.segment.type)
			const drag = reel?.drag
			if (!reel || !drag || drag.pointer !== e.pointerId) return
			const target = e.currentTarget as HTMLElement
			reel.drag = null
			target.closest('[data-slot]')?.removeAttribute('data-dragging')
			const { spec } = reel
			// A tap off the band turns the entry that was tapped in.
			if (drag.moved < 4 && e.type === 'pointerup') {
				const box = target.getBoundingClientRect()
				const R = DATE_REEL.radius * DATE_REEL.row
				const y = Math.max(-1, Math.min(1, (e.clientY - (box.top + box.height / 2)) / R))
				const rows = Math.asin(y) / DATE_REEL.angle
				reels.settle(reel, reels.land(reel, reel.pos + rows), { commit: true })
				return
			}
			// The finger's speed over its last moves (60 ms), in entries a second: none if it had stopped.
			const now = performance.now()
			const recent = drag.samples.filter((s) => now - s.t < 60)
			const first = recent[0]
			const end = recent[recent.length - 1]
			const span = first && end ? (end.t - first.t) / 1000 : 0
			const v = span > 0.004 ? -((end.y - first.y) / rowPx) / span : 0
			reel.spring.v = v
			const past = !spec.cyclic && (reel.pos < 0 || reel.pos > spec.count - 1)
			if (!past && Math.abs(v) > 0.5) {
				// A flick glides on and slows by friction; it lands on the entry it reaches, and the glide is
				// reshaped a little so that it ends there exactly.
				const target = reels.land(reel, reel.pos + v / DATE_REEL.friction)
				const rate = v / (target - reel.pos)
				if (rate > 1 && rate < 8) {
					reel.target = target
					reel.rate = rate
					reel.motion = 'glide'
					reel.commit = true
					reel.wait = 0
					reels.wake()
					return
				}
				reels.settle(reel, target, { commit: true })
				reel.spring.v = v
				return
			}
			reels.settle(reel, reels.land(reel, reel.pos), { commit: true })
		}

		// Keys the reel takes over from UI SDK. With a minute step, the arrow keys go from entry to entry
		// (UI SDK steps by one minute), and a typed minute between two entries is taken to the nearer one
		// when the reel is left. The year reel ends where its wheel ends (UI SDK's year runs from 1 to
		// 9999 and goes round): Home and End go to its first and last year, and the arrows stop there.
		const onKeyDownCapture = (e: KeyboardEvent) => {
			const { readOnly, disabled, segment, ctl, mode } = props
			const spec = settings.value
			reels.keyAt = performance.now()
			if (e.key !== 'Shift' && e.target instanceof HTMLElement) delete e.target.dataset.pressed
			if (readOnly || disabled || segment.value === null) return
			const at = index(spec, segment.value)
			let to: number | null = null
			if (spec.type === 'year') {
				const by = { ArrowUp: 1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key]
				if (e.key === 'Home') to = 0
				else if (e.key === 'End') to = spec.count - 1
				else if (by) to = Math.max(0, Math.min(spec.count - 1, at + by))
			} else if (spec.step > 1) {
				const by = { ArrowUp: 1, ArrowDown: -1, PageUp: 3, PageDown: -3 }[e.key]
				if (by) to = at + by
			}
			if (to === null) return
			e.preventDefault()
			e.stopPropagation()
			ctl.setValue(compose(reelSegments(reels), mode, { [spec.type]: valueAt(spec, to) }))
		}
		const onBlur = (e: FocusEvent) => {
			const { segment, ctl, mode } = props
			const target = e.currentTarget as HTMLElement
			const spec = settings.value
			delete target.dataset.pressed
			if (spec.step === 1 || segment.value === null || segment.value % spec.step === 0) return
			ctl.setValue(
				compose(reelSegments(reels), mode, { minute: valueAt(spec, index(spec, segment.value)) }),
			)
		}

		const labels = computed(() => {
			const spec = settings.value
			return Array.from({ length: Math.min(spec.count, 400) }, (_, i) =>
				spec.label(spec.min + i * spec.step),
			)
		})
		const rows = (sharp: boolean) =>
			Array.from({ length: NODES }, (_, i) =>
				h('span', {
					key: i,
					'data-reel-item': '',
					class: 'absolute inset-x-0 top-1/2 text-center whitespace-nowrap will-change-transform',
					style: {
						height: band.height,
						marginTop: -DATE_REEL.row / 2 + 'px',
						lineHeight: band.height,
						top: sharp ? DATE_REEL.row / 2 + 'px' : undefined,
					},
				}),
			)
		return () => {
			const { segment, order, playing, mode } = props
			const transition = fade(playing ? order : 0)
			return h(
				'div',
				{
					ref: el,
					'data-reel': segment.type,
					onWheel,
					onPointerdown: onPointerDown,
					onPointermove: onPointerMove,
					onPointerup: onPointerUp,
					onPointercancel: onPointerUp,
					onKeydownCapture: onKeyDownCapture,
					class:
						'relative cursor-grab touch-none px-2 text-lg tabular-nums in-data-dragging:cursor-grabbing in-data-disabled:cursor-default in-data-disabled:opacity-50',
					style: { height: height + 'px', '--reel-i': order },
				},
				[
					h(
						'span',
						{
							'aria-hidden': true,
							class: 'invisible grid font-medium',
							style: { height: band.height, lineHeight: band.height, marginTop: band.top },
						},
						labels.value.map((text, key) =>
							h('span', { key, class: 'col-start-1 row-start-1 whitespace-nowrap' }, text),
						),
					),
					h(
						'span',
						{
							ref: drum,
							'aria-hidden': true,
							'data-reel-drum': '',
							class:
								'pointer-events-none absolute inset-x-2 inset-y-0 z-0 text-neutral-500 in-data-reel-intro:opacity-0 dark:text-neutral-400',
							style: { transition },
						},
						rows(false),
					),
					h(
						'span',
						{
							ref: lens,
							'aria-hidden': true,
							'data-reel-drum': '',
							'data-reel-window': '',
							class:
								'pointer-events-none absolute inset-x-2 z-[2] overflow-hidden font-medium text-neutral-900 in-data-reel-intro:opacity-0 in-data-invalid:text-[#FF3B30] dark:text-white dark:in-data-invalid:text-[#FF453A]',
							style: { ...band, transition },
						},
						rows(true),
					),
					h(mode === 'time' ? TimeInputSegment : DateInputSegment, {
						segment,
						inputmode: 'none',
						onBlur,
						class:
							'absolute inset-0 z-[3] size-full cursor-[inherit] appearance-none rounded-xl bg-transparent text-transparent caret-transparent outline-none! selection:bg-transparent data-pressed:opacity-0 focus-visible:not-data-pressed:ring-2 focus-visible:not-data-pressed:ring-[#3291FF]',
					}),
				],
			)
		}
	},
	{ name: 'ReelColumn', props: ['segment', 'order', ...rowOptions] },
)

/** The segments as the reels last saw them (for composing a value from a key the reel took over). */
function reelSegments(reels: Reels): DateInputSegmentData[] {
	return Array.from(reels.reels.values()).map(
		(r) =>
			({
				type: r.spec.type,
				value: r.value,
				editable: true,
				key: r.spec.type,
				text: '',
				min: r.spec.min,
				max: r.spec.min + (r.spec.count - 1) * r.spec.step,
				empty: r.value === null,
				label: '',
			}) as DateInputSegmentData,
	)
}

export default GlassDateReel
