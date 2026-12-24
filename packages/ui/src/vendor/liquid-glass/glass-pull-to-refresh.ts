import {
	defineComponent,
	h,
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
	type HTMLAttributes,
	type PropType,
	type Slot,
	type SlotsType,
} from 'vue'
import { clamp } from './engine'
import { useGlassStyles } from './glass-layer'
import { useRefreshDrop } from './glass-pull-to-refresh-drop'

const words = {
	idle: 'Pull to refresh',
	pulling: 'Keep pulling',
	armed: 'Release to refresh',
	refreshing: 'Refreshing…',
	success: 'Up to date',
	error: 'Refresh failed. Retry',
	disabled: 'Refresh paused',
	refresh: 'Refresh',
	retry: 'Retry refresh',
}
export type GlassPullToRefreshState = Exclude<keyof typeof words, 'refresh' | 'retry'>
export type GlassPullToRefreshProps = {
	/** Return a Promise. The signal aborts on unmount. */
	onRefresh: (signal: AbortSignal) => unknown
	onError?: (error: unknown) => void
	/** Vertical pointer travel in CSS pixels, before resistance. */
	threshold?: number
	disabled?: boolean
	labels?: Partial<Record<keyof typeof words, string>>
	tint?: number
	blur?: number
	backdrop?: string
	className?: string
} & Omit<HTMLAttributes, 'onError' | 'className'>

const CSS = `
[data-glass-pull] [data-pull-scroll],[data-glass-pull] [data-pull-icon]{translate:0 var(--glass-pull-y,0px)}
[data-pull-arc]{stroke-dashoffset:calc(100 - var(--glass-pull-progress,0) * 100)}
@keyframes glass-refresh-spin{to{transform:rotate(1turn)}}
@media(prefers-reduced-motion:no-preference){
  [data-pull-spin]{animation:glass-refresh-spin .75s linear infinite}
  [data-pull-turn]{transform:rotate(calc(280deg * var(--glass-pull-progress,0)))}
}
@media(forced-colors:active){
  [data-pull-button] canvas{visibility:hidden}
  [data-pull-icon]{outline:1px solid ButtonText;border-radius:50%}
}
`

function indicator(state: GlassPullToRefreshState) {
	const busy = state === 'refreshing'
	const pull = state === 'pulling' || state === 'armed'
	const check = state === 'success'
	const failed = state === 'error'
	return h(
		'svg',
		{
			'aria-hidden': true,
			viewBox: '0 0 40 40',
			width: 40,
			height: 40,
			fill: 'none',
			stroke: 'currentColor',
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round',
			'stroke-width': 2,
			'data-pull-spin': busy ? '' : undefined,
			'data-pull-turn': pull ? '' : undefined,
		},
		[
			pull &&
				h('circle', {
					cx: 20,
					cy: 20,
					r: 16,
					pathLength: 100,
					'stroke-dasharray': 100,
					'data-pull-arc': '',
					transform: 'rotate(-90 20 20)',
				}),
			h('path', {
				d: busy
					? 'M20 9a11 11 0 1 1-11 11'
					: check
						? 'M12 20l5 5 11-11'
						: failed
							? 'M20 12v10m0 5v.1'
							: 'M28 19a8 8 0 1 0-2 7m2-13v6h-6',
				'stroke-width': busy || check || failed ? 2.7 : 2.1,
			}),
		],
	)
}

const interactive =
	'a,button,input,textarea,select,label,summary,audio,video,[contenteditable],[draggable="true"],[role="button"],[role="slider"],[data-no-pull],[data-glass-pull]'

export const GlassPullToRefresh = defineComponent({
	name: 'GlassPullToRefresh',
	props: {
		onRefresh: { type: Function as PropType<GlassPullToRefreshProps['onRefresh']>, required: true },
		threshold: { type: Number, default: 84 },
		disabled: Boolean,
		labels: Object as PropType<GlassPullToRefreshProps['labels']>,
		tint: { type: Number, default: 0.54 },
		blur: { type: Number, default: 2 },
		backdrop: String,
		className: String,
		ariaLabel: { type: String, default: 'Refreshable content' },
	},
	emits: { error: (_error: unknown) => true },
	slots: Object as SlotsType<
		Partial<Record<'heading' | 'default', Slot<{ state: GlassPullToRefreshState }>>>
	>,
	setup(props, { slots, emit }) {
		useGlassStyles()
		useGlassStyles('glass-pull-to-refresh', CSS)
		const { root, canvas, pull, release } = useRefreshDrop(props)
		const scroller = ref<HTMLElement>()
		const phase = ref<GlassPullToRefreshState>('idle')
		let request: AbortController | undefined
		let timer: number | undefined
		let dragging = false
		let retry = false
		let held: { kind: 'touch' | 'pointer'; id: number; x: number; y: number } | undefined
		let ignoreClick = false

		async function refresh() {
			if (request || props.disabled || dragging) return
			cancel()
			clearTimeout(timer)
			request = new AbortController()
			const { signal } = request
			phase.value = 'refreshing'
			release(true)
			try {
				await props.onRefresh(signal)
				if (signal.aborted) return
				phase.value = 'success'
				timer = window.setTimeout(() => {
					phase.value = 'idle'
				}, 1200)
			} catch (error) {
				if (signal.aborted) return
				phase.value = 'error'
				emit('error', error)
			} finally {
				request = undefined
				if (!signal.aborted) release(false)
			}
		}

		function finish(commit: boolean) {
			if (!held) return
			held = undefined
			window.removeEventListener('pointermove', pointerMove)
			window.removeEventListener('pointerup', pointerUp)
			window.removeEventListener('pointercancel', pointerCancel)
			window.removeEventListener('blur', cancel)
			window.removeEventListener('keydown', escape)
			if (!dragging) return
			dragging = false
			if (commit && phase.value === 'armed' && !props.disabled && scroller.value!.scrollTop <= 0) {
				void refresh()
			} else {
				phase.value = retry ? 'error' : 'idle'
				release(false)
			}
		}
		function cancel() {
			finish(false)
		}
		function escape(event: KeyboardEvent) {
			if (event.key === 'Escape') cancel()
		}

		function begin(event: Event, kind: 'touch' | 'pointer', id: number, x: number, y: number) {
			ignoreClick = false
			if (
				request ||
				held ||
				props.disabled ||
				event.defaultPrevented ||
				scroller.value!.scrollTop > 0
			)
				return
			// Inner scroll views and interactive content keep their own gestures.
			for (let el = event.target as Element; el && el !== root.value; el = el.parentElement!) {
				if (el === canvas.value?.parentElement) break
				if (
					el.matches(interactive) ||
					(el !== scroller.value &&
						el.scrollHeight > el.clientHeight &&
						/^(auto|scroll)$/.test(getComputedStyle(el).overflowY))
				)
					return
			}
			held = { kind, id, x, y }
			window.addEventListener('blur', cancel)
			window.addEventListener('keydown', escape)
			if (kind === 'pointer') {
				window.addEventListener('pointermove', pointerMove)
				window.addEventListener('pointerup', pointerUp)
				window.addEventListener('pointercancel', pointerCancel)
			}
		}

		function move(event: Event, x: number, y: number) {
			if (!held) return
			if (event.defaultPrevented || !event.cancelable || scroller.value!.scrollTop > 0)
				return cancel()
			const dy = y - held.y
			const dx = Math.abs(x - held.x)
			if (!dragging) {
				if (Math.max(Math.abs(dy), dx) < 4) return
				// A short sideways drag that ends inside the button also sends a click.
				ignoreClick = true
				if (dy < dx * 1.2 || dy <= 0) return cancel()
				dragging = true
				retry = phase.value === 'error'
				clearTimeout(timer)
			}
			if (dx > Math.max(20, dy)) return cancel()
			event.preventDefault()
			const threshold = Number.isFinite(props.threshold) ? clamp(props.threshold, 32, 320) : 84
			const progress = Math.max(0, dy / threshold)
			phase.value = progress >= 1 ? 'armed' : 'pulling'
			pull(progress)
		}

		function pointerDown(event: PointerEvent) {
			if (event.isPrimary && event.button === 0 && event.pointerType !== 'touch') {
				begin(event, 'pointer', event.pointerId, event.clientX, event.clientY)
			}
		}
		function pointerMove(event: PointerEvent) {
			if (event.pointerId !== held?.id) return
			if (!(event.buttons & 1)) return cancel()
			move(event, event.clientX, event.clientY)
		}
		function pointerUp(event: PointerEvent) {
			if (event.pointerId === held?.id) finish(true)
		}
		function pointerCancel(event: PointerEvent) {
			if (event.pointerId === held?.id) cancel()
		}
		// Pointer events alone are cancelled when the browser starts a touch
		// scroll. Claim only a downward move at the top, leaving native pan intact.
		function touchStart(event: TouchEvent) {
			if (event.touches.length !== 1) return cancel()
			const touch = event.touches[0]
			begin(event, 'touch', touch.identifier, touch.clientX, touch.clientY)
		}
		function touchMove(event: TouchEvent) {
			if (held?.kind !== 'touch') return
			const touch = event.touches[0]
			if (event.touches.length !== 1 || touch.identifier !== held.id) return cancel()
			move(event, touch.clientX, touch.clientY)
		}
		function touchEnd(event: TouchEvent) {
			if (held?.kind === 'touch')
				finish(!event.touches.length && event.changedTouches[0].identifier === held.id)
		}

		onMounted(() => root.value!.addEventListener('touchmove', touchMove, { passive: false }))
		watch(
			() => props.disabled,
			(disabled) => {
				if (disabled) cancel()
			},
		)
		onBeforeUnmount(() => {
			dragging = false
			cancel()
			root.value!.removeEventListener('touchmove', touchMove)
			request?.abort()
			clearTimeout(timer)
		})

		return () => {
			const busy = phase.value === 'refreshing'
			const state = props.disabled && !busy ? 'disabled' : phase.value
			const labels = { ...words, ...props.labels }
			const message = labels[state]
			const frost = 'blur(' + Math.max(0, props.blur) + 'px) saturate(165%)'
			return h(
				'div',
				{
					ref: root,
					'data-glass-pull': state,
					class: ['relative isolate flex min-h-0 min-w-0 flex-col overflow-clip', props.className],
					onPointerdown: pointerDown,
					onTouchstartPassive: touchStart,
					onTouchend: touchEnd,
					onTouchcancel: cancel,
				},
				[
					h(
						'div',
						{
							class:
								'relative flex shrink-0 items-center justify-between gap-2 px-4 py-3 select-none',
						},
						[
							h('div', { class: 'min-w-0 [overflow-wrap:anywhere]' }, [
								slots.heading?.({ state }),
								h(
									'div',
									{ role: 'status', 'aria-atomic': true, class: 'text-xs leading-5 font-medium' },
									message,
								),
							]),
							h(
								'button',
								{
									type: 'button',
									disabled: props.disabled,
									'data-glass-host': '',
									'data-pull-button': '',
									class:
										'relative isolate z-10 grid size-11 shrink-0 cursor-pointer touch-manipulation place-items-center rounded-full text-white focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-50',
									'aria-label': state === 'error' ? labels.retry : labels.refresh,
									'aria-busy': busy,
									'aria-disabled': busy || props.disabled,
									onClick: (event: MouseEvent) => {
										if (event.detail && ignoreClick) return
										void refresh()
									},
								},
								[
									h('canvas', {
										ref: canvas,
										width: 0,
										height: 0,
										'aria-hidden': true,
										class: 'pointer-events-none absolute max-w-none',
									}),
									h('span', {
										'aria-hidden': true,
										'data-glass-fallback': '',
										class: 'pointer-events-none absolute top-4 w-3 rounded-full bg-[#06132e]/50',
										style: {
											height: 'var(--glass-pull-y,0px)',
											opacity: 'var(--glass-pull-join,0)',
										},
									}),
									h(
										'span',
										{
											'data-pull-icon': '',
											class: 'pointer-events-none relative grid size-11 place-items-center',
										},
										[
											h('span', {
												'aria-hidden': true,
												'data-glass-fallback': '',
												class:
													'absolute inset-0 -z-10 rounded-full shadow-md ring-1 ring-white/50 ring-inset',
												style: {
													background: 'rgb(6 19 46 / ' + clamp(props.tint) + ')',
													backdropFilter: frost,
													WebkitBackdropFilter: frost,
												},
											}),
											indicator(state),
										],
									),
								],
							),
						],
					),
					h(
						'div',
						{
							ref: scroller,
							'data-pull-scroll': '',
							tabindex: 0,
							role: 'region',
							'aria-label': props.ariaLabel,
							'aria-busy': busy,
							class: [
								'min-h-0 flex-1 overflow-x-hidden overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2',
								dragging && 'select-none',
							],
							onScroll: () => {
								if (scroller.value!.scrollTop > 0) cancel()
							},
						},
						slots.default?.({ state }),
					),
				],
			)
		}
	},
})

export default GlassPullToRefresh
