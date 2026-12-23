import {
	computed,
	defineComponent,
	h,
	onBeforeUnmount,
	ref,
	watch,
	type PropType,
	type Slot,
	type SlotsType,
} from 'vue'
import { GlassLayer, type GlassOptics } from './glass-layer'

export type GlassNumberPadMode = 'pin' | 'integer' | 'decimal'

export type GlassNumberPadProps = {
	modelValue?: string
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
	onSubmit?: (value: string) => void
	mode?: GlassNumberPadMode
	/** Digit count, excluding the separator. Exact in PIN mode. */
	maxLength?: number
	precision?: number
	/** Display only. A decimal model always uses a point. */
	decimalSeparator?: '.' | ','
	disabled?: boolean
	'aria-label'?: string
	submitLabel?: string
	backspaceLabel?: string
	decimalLabel?: string
	backdrop?: string
	className?: string
}

export type GlassNumberPadDisplay = {
	/** Masked in PIN mode. */
	text: string
	length: number
	canSubmit: boolean
}

const optics: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.38,
	refraction: 1.85,
	rimShine: 1,
	saturation: 1.5,
	borderColor: '#fff',
	borderAlpha: 0.54,
	shadowFlush: true,
	shadow: 1.25,
	dark: { tintColor: '#101428', tint: 0.41, borderAlpha: 0.27 },
}
const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const icon = (path: string) =>
	h(
		'svg',
		{
			'aria-hidden': true,
			width: 23,
			height: 23,
			viewBox: '0 0 24 24',
			fill: 'none',
			stroke: 'currentColor',
			'stroke-width': 1.9,
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
		},
		[h('path', { d: path })],
	)

/** A string keypad. No editable input or document-wide typing shortcuts. */
export const GlassNumberPad = defineComponent({
	name: 'GlassNumberPad',
	props: {
		modelValue: String,
		value: String,
		defaultValue: { type: String, default: '' },
		mode: { type: String as PropType<GlassNumberPadMode>, default: 'pin' },
		maxLength: Number,
		precision: { type: Number, default: 2 },
		decimalSeparator: { type: String as PropType<'.' | ','>, default: '.' },
		disabled: Boolean,
		submitLabel: { type: String, default: 'Done' },
		backspaceLabel: { type: String, default: 'Backspace' },
		decimalLabel: { type: String, default: 'Decimal separator' },
		backdrop: String,
		className: String,
	},
	slots: Object as SlotsType<{ display?: Slot<GlassNumberPadDisplay> }>,
	emits: ['update:modelValue', 'update:value', 'valueChange', 'submit'],
	setup(props, { emit, slots, attrs }) {
		const local = ref(props.defaultValue)
		const value = computed(() => props.modelValue ?? props.value ?? local.value)
		const pin = computed(() => props.mode === 'pin')
		const limit = computed(() =>
			props.maxLength != null && Number.isFinite(props.maxLength)
				? Math.max(0, Math.floor(props.maxLength))
				: pin.value
					? 4
					: Infinity,
		)
		const places = computed(() =>
			props.mode === 'decimal' && Number.isFinite(props.precision)
				? Math.max(0, Math.floor(props.precision))
				: 0,
		)
		const state = computed(() => {
			const s = value.value
			const point = s.indexOf('.')
			const length = s.length - Number(point >= 0)
			const valid = !s || (places.value ? /^\d+(\.\d*)?$/.test(s) : /^\d+$/.test(s))
			const fraction = point < 0 ? 0 : s.length - point - 1
			const room = valid && length < limit.value
			return {
				length,
				digit: room && (point < 0 || fraction < places.value),
				separator: room && places.value > 0 && point < 0 && limit.value > 1,
				submit:
					valid &&
					length > 0 &&
					length <= limit.value &&
					(!pin.value || length === limit.value) &&
					(point < 0 || (fraction > 0 && fraction <= places.value)),
			}
		})
		function blocked(key: string) {
			if (props.disabled) return true
			if (key === 'submit') return !state.value.submit
			if (key === 'backspace') return !value.value
			if (key === '.') return !state.value.separator
			return !state.value.digit
		}
		const pulses = ref<Record<string, number>>({})
		function press(key: string, pulse = false) {
			if (blocked(key)) return
			if (pulse) pulses.value[key] = (pulses.value[key] ?? 0) + 1
			if (key === 'submit') return emit('submit', value.value)
			const next =
				key === 'backspace'
					? value.value.slice(0, -1)
					: key === '.'
						? (value.value || '0') + '.'
						: value.value + key
			if (props.modelValue === undefined && props.value === undefined) local.value = next
			emit('update:modelValue', next)
			emit('update:value', next)
			emit('valueChange', next)
		}

		// A short press uses the native click. A hold deletes on its own clock and
		// consumes the following click, including after the pointer leaves the key.
		let held: { id: number; button: HTMLElement; timer: number } | undefined
		let skipClick = false
		function stopHold(cancel = true) {
			if (!held) return
			if (cancel) skipClick = true
			clearTimeout(held.timer)
			window.removeEventListener('blur', cancelHold)
			document.removeEventListener('visibilitychange', cancelHold)
			held = undefined
		}
		function cancelHold() {
			stopHold()
		}
		function repeat() {
			if (!held || blocked('backspace')) return stopHold()
			skipClick = true
			held.timer = window.setTimeout(repeat, 90)
			press('backspace', true)
		}
		function startHold(e: PointerEvent) {
			if (!e.isPrimary || e.button !== 0 || held) return
			skipClick = false
			if (blocked('backspace')) return
			const button = e.currentTarget as HTMLElement
			button.setPointerCapture(e.pointerId)
			held = { id: e.pointerId, button, timer: window.setTimeout(repeat, 430) }
			window.addEventListener('blur', cancelHold)
			document.addEventListener('visibilitychange', cancelHold)
		}
		function trackHold(e: PointerEvent) {
			if (held?.id !== e.pointerId) return
			const rect = held.button.getBoundingClientRect()
			if (
				e.type === 'pointercancel' ||
				e.type === 'lostpointercapture' ||
				e.clientX < rect.left ||
				e.clientX > rect.right ||
				e.clientY < rect.top ||
				e.clientY > rect.bottom
			)
				stopHold()
			else if (e.type === 'pointerup') stopHold(false)
		}
		watch([() => props.disabled, () => props.mode], cancelHold)
		watch(value, (next, previous) => {
			if (!next || next !== previous.slice(0, -1)) stopHold()
		})
		onBeforeUnmount(cancelHold)

		function onKeydown(event: KeyboardEvent) {
			if (
				props.disabled ||
				event.defaultPrevented ||
				event.isComposing ||
				event.ctrlKey ||
				event.altKey ||
				event.metaKey ||
				event.shiftKey
			)
				return
			const pad = event.currentTarget as HTMLElement
			const target = event.target as HTMLElement
			if (target !== pad && !target.matches('[data-glass-number-key]')) return
			const key = event.key
			if (key === 'Enter' && target !== pad) {
				if (event.repeat) event.preventDefault()
				return // Native Enter and Space on a focused button.
			}
			if (
				/^\d$/.test(key) ||
				key === 'Backspace' ||
				key === 'Enter' ||
				key === ',' ||
				key === '.'
			) {
				event.preventDefault()
				if (event.repeat && key !== 'Backspace') return
				// After typing directly, Enter confirms the number instead of re-pressing the last button.
				if (target !== pad) pad.focus({ preventScroll: true })
				press(
					key === 'Enter' ? 'submit' : key === 'Backspace' ? 'backspace' : key === ',' ? '.' : key,
					true,
				)
				return
			}
			if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
			event.preventDefault()
			const keys = [...pad.querySelectorAll<HTMLElement>('[data-glass-number-key]')]
			const index = keys.indexOf(target)
			const delta = key === 'ArrowUp' ? -3 : key === 'ArrowDown' ? 3 : key === 'ArrowLeft' ? -1 : 1
			const last = keys.length - 1
			const next =
				key === 'End'
					? last
					: key === 'Home' || index < 0
						? 0
						: Math.min(last, Math.max(0, index + delta))
			keys[next]?.focus()
		}

		return () => {
			const { disabled, backdrop, submitLabel, backspaceLabel, decimalLabel, decimalSeparator } =
				props
			const { length, submit } = state.value
			const text = pin.value ? '•'.repeat(length) : value.value.replace('.', decimalSeparator)
			const keys = [...digits, places.value ? '.' : 'submit', '0', 'backspace']
			if (places.value) keys.push('submit')
			return h(
				'div',
				{
					role: 'group',
					tabindex: -1,
					'data-glass-control': '',
					'data-glass-number-pad': props.mode,
					'aria-disabled': disabled || undefined,
					'aria-label': attrs['aria-labelledby'] ? undefined : 'Number pad',
					onKeydown,
					class: [
						'grid w-full max-w-72 grid-cols-1 gap-3 rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#3291ff]',
						props.className,
					],
				},
				[
					slots.display?.({ text, length, canSubmit: submit && !disabled }) ??
						h(
							'output',
							{
								'aria-atomic': 'true',
								dir: 'ltr',
								class:
									'flex min-h-11 items-center justify-center text-center text-3xl font-medium break-all tabular-nums',
							},
							pin.value
								? [
										h(
											'span',
											{ 'aria-hidden': true, class: 'flex flex-wrap justify-center gap-3' },
											limit.value > 12 || length > limit.value
												? text
												: Array.from({ length: limit.value }, (_, i) =>
														h('span', {
															class: [
																'size-3 rounded-full border-2 border-current motion-safe:transition-transform',
																i < length && 'bg-current motion-safe:scale-110',
															],
														}),
													),
										),
										h('span', { class: 'sr-only' }, length + ' / ' + limit.value),
									]
								: text || '—',
						),
					h(
						'div',
						{ dir: 'ltr', class: 'grid grid-cols-3 gap-2 select-none' },
						keys.map((key) => {
							const erase = key === 'backspace'
							const confirm = key === 'submit'
							const inactive = blocked(key)
							const label = erase
								? backspaceLabel
								: confirm
									? submitLabel
									: key === '.'
										? decimalLabel
										: key
							return h(
								'button',
								{
									key,
									type: 'button',
									'data-glass-number-key': key,
									'data-glass-host': '',
									'data-glass-skip': '',
									disabled,
									'aria-label': label,
									'aria-disabled': inactive || undefined,
									class: [
										'relative isolate flex min-h-13 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-full border border-white/40 px-1 font-medium tabular-nums shadow-sm backdrop-blur-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291ff] [-webkit-touch-callout:none]',
										inactive
											? 'cursor-not-allowed'
											: 'cursor-pointer active:brightness-125 motion-safe:active:[&>span]:scale-90',
										confirm
											? 'bg-[var(--glass-number-accent,#2360e8)] text-white'
											: 'bg-white/70 text-neutral-900 dark:bg-slate-950/65 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
										confirm && places.value ? 'col-span-3 text-base' : 'text-2xl',
										disabled && 'opacity-50',
									],
									onClick: (event: MouseEvent) => {
										if (erase && skipClick && event.detail > 0) return
										press(key, event.detail === 0)
									},
									...(erase && {
										onPointerdown: startHold,
										onPointermove: trackHold,
										onPointerup: trackHold,
										onPointercancel: trackHold,
										onLostpointercapture: trackHold,
										onBlur: cancelHold,
										onContextmenu: (e: Event) => e.preventDefault(),
									}),
								},
								[
									h(GlassLayer, {
										material: confirm ? 'tinted' : 'clear',
										pull: false,
										backdrop,
										optics,
										tint: 0.56,
										blur: 3,
										pulse: pulses.value[key],
										pulseHold: 0.08,
									}),
									h(
										'span',
										{
											'aria-hidden': true,
											class: [
												'pointer-events-none flex items-center gap-2 motion-safe:transition-transform motion-safe:duration-100',
												inactive && !disabled && 'opacity-45',
											],
										},
										erase
											? [icon('M9 5h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-7-7z M12 9l6 6m0-6-6 6')]
											: confirm
												? [icon('m5 12 4.5 4.5L19 7'), places.value ? submitLabel : null]
												: key === '.'
													? decimalSeparator
													: key,
									),
								],
							)
						}),
					),
				],
			)
		}
	},
})

export default GlassNumberPad
