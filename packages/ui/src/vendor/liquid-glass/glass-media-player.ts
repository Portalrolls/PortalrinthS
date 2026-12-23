import {
	computed,
	defineComponent,
	h,
	onBeforeUnmount,
	onMounted,
	ref,
	useId,
	useModel,
	watch,
	type HTMLAttributes,
	type PropType,
} from 'vue'
import { GlassLayer, useGlassStyles, type GlassOptics } from './glass-layer'
import { useMediaCover } from './glass-media-player-cover'

export type GlassMediaTrack = {
	title: string
	artist?: string
	src: string
	/** The displayed album sleeve. Remote servers must allow CORS to supply a colour. */
	cover?: string
}

const defaults = {
	player: 'Music player',
	play: 'Play',
	pause: 'Pause',
	previous: 'Previous track',
	next: 'Next track',
	expand: 'Expand player',
	collapse: 'Collapse player',
	seek: 'Playback position',
	back: 'Back 10 seconds',
	forward: 'Forward 10 seconds',
	empty: 'No track',
	retry: 'Retry',
	error: 'Unable to play',
}
export type GlassMediaPlayerLabels = Partial<typeof defaults>
export type GlassMediaPlayerProps = {
	tracks: readonly GlassMediaTrack[]
	/** Zero-based position in tracks. Also accepts v-model:index. */
	index?: number
	expanded?: boolean
	/** Start the queue over when its last song finishes. */
	loop?: boolean
	volume?: number
	labels?: GlassMediaPlayerLabels
	tint?: number
	blur?: number
	live?: boolean
	backdrop?: string
	className?: string
} & Omit<HTMLAttributes, 'className' | 'onError'>

const CSS = `
[data-glass-media-player] :is(button,input):enabled{cursor:pointer;touch-action:manipulation}
[data-glass-media-player] :is(button,input):focus-visible{outline:2px solid currentColor;outline-offset:2px}
[data-glass-media-player] [data-media-seek]:focus-within{outline:2px solid currentColor;outline-offset:3px}
[data-glass-media-player] [data-media-seek]:has(input:active) [data-media-rail]{scale:1 1.7}
[data-glass-media-player] [data-media-transport]:enabled:hover{background-color:color-mix(in srgb,currentColor 11%,transparent)}
@media(prefers-reduced-motion:no-preference){
  [data-glass-media-player],[data-glass-media-player] [data-media-move]{
    transition-property:height,width,top,left,right,bottom,opacity,transform,border-radius,font-size,background-color;
    transition-duration:.46s;transition-timing-function:cubic-bezier(.23,.98,.25,1.04)
  }
  [data-glass-media-player] [data-media-press],[data-glass-media-player] [data-media-rail]{transition:scale .24s cubic-bezier(.19,.9,.24,1.5)}
  [data-glass-media-player] button:active:enabled [data-media-press]{scale:.88}
  [data-glass-media-player] [data-media-art] img{animation:glass-media-in .33s ease-out}
  [data-glass-media-player] [data-media-seek]:not(:active) [data-media-fill]{transition:width .24s linear}
}
@keyframes glass-media-in{from{opacity:.6;transform:scale(1.05)}}
@media(forced-colors:active){
  [data-glass-media-player] canvas{visibility:hidden}
  [data-glass-media-player]{outline:1px solid CanvasText}
  [data-glass-media-player] [data-media-rail]{background:GrayText!important;forced-color-adjust:none}
  [data-glass-media-player] [data-media-fill]{background:Highlight!important}
}
`

const paths = {
	play: 'M6 4.9c0-1.4 1.5-2.2 2.7-1.5l12 7.1c1.1.7 1.1 2.3 0 3l-12 7.1C7.5 21.3 6 20.5 6 19.1z',
	pause:
		'M5 4.5Q5 3 6.5 3h2Q10 3 10 4.5v15Q10 21 8.5 21h-2Q5 21 5 19.5zM14 4.5Q14 3 15.5 3h2Q19 3 19 4.5v15Q19 21 17.5 21h-2Q14 21 14 19.5z',
	skip: 'M2 5.5Q2 4 3.5 4.9L11 10V5.5q0-1.5 1.5-.6l9 6.1q1.5 1 0 2l-9 6.1q-1.5.9-1.5-.6V14l-7.5 5.1Q2 20 2 18.5z',
}

function icon(name: keyof typeof paths, size: number, reverse = false) {
	return h(
		'svg',
		{ 'aria-hidden': true, width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor' },
		[h('path', { d: paths[name], transform: reverse ? 'translate(24 0) scale(-1 1)' : undefined })],
	)
}

const clamp = (value: number, max: number) =>
	Number.isFinite(value) ? Math.max(0, Math.min(value, max)) : 0
const time = (seconds: number) =>
	Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

// A known duration or a full buffer does not imply that the browser can seek.
// Some servers leave a single empty [0, 0] range until the next load.
function allowsSeek(el: HTMLAudioElement, target?: number) {
	const ranges = el.seekable
	for (let i = 0; i < ranges.length; i++) {
		const start = ranges.start(i)
		const end = ranges.end(i)
		if (end > start && (target === undefined || (start <= target && target <= end))) return true
	}
	return false
}

export const GlassMediaPlayer = defineComponent({
	name: 'GlassMediaPlayer',
	props: {
		tracks: { type: Array as PropType<readonly GlassMediaTrack[]>, required: true },
		index: { type: Number, default: 0 },
		expanded: Boolean,
		loop: Boolean,
		volume: { type: Number, default: 1 },
		labels: Object as PropType<GlassMediaPlayerLabels>,
		tint: { type: Number, default: 0.82 },
		blur: { type: Number, default: 12 },
		live: Boolean,
		backdrop: String,
		className: String,
	},
	emits: {
		'update:index': (_index: number) => true,
		'update:expanded': (_expanded: boolean) => true,
		play: (_index: number) => true,
		pause: (_index: number) => true,
		ended: (_index: number) => true,
		error: (_error: unknown) => true,
		accent: (_color: string | null) => true,
	},
	setup(props, { attrs, emit, expose }) {
		useGlassStyles('glass-media-player', CSS)
		const index = useModel(props, 'index')
		const expanded = useModel(props, 'expanded')
		const position = computed(() => Math.floor(clamp(index.value, props.tracks.length - 1)))
		const track = computed(() => props.tracks[position.value])
		const src = computed(() => track.value?.src || undefined)
		const labels = computed(() => ({ ...defaults, ...props.labels }))
		const { artwork, colors, accent } = useMediaCover(
			() => track.value?.cover,
			(color) => emit('accent', color),
		)
		const optics = computed<GlassOptics>(() => ({
			bendMode: 'bezel',
			refraction: 1.7,
			bendDepth: 0.22,
			rimShine: 0.86,
			light: 0.62,
			saturation: 1.4,
			borderColor: colors.value.light,
			borderAlpha: 0.56,
			shadow: 0.54,
		}))
		const audio = ref<HTMLAudioElement>()
		const toggle = ref<HTMLButtonElement>()
		const sliderId = useId()
		const playing = ref(false)
		const failed = ref(false)
		const duration = ref(0)
		const elapsed = ref(0)
		const seekable = ref(false)
		const canSeek = computed(() => seekable.value && !failed.value)
		let attempt = 0

		function failure(error: unknown) {
			if (failed.value) return
			playing.value = false
			failed.value = true
			emit('error', error)
		}
		async function play() {
			const el = audio.value
			if (!el || !src.value) return
			const request = ++attempt
			failed.value = false
			try {
				if (el.error) el.load()
				if (el.ended) seek(0)
				await el.play()
			} catch (error) {
				if (attempt === request) failure(error)
			}
		}
		function pause() {
			attempt++
			audio.value?.pause()
		}
		function seek(seconds: number) {
			const el = audio.value
			if (!el || !duration.value || failed.value) return
			const target = clamp(seconds, duration.value)
			if (allowsSeek(el, target)) el.currentTime = target
			syncPlayback()
		}
		function syncPlayback() {
			const el = audio.value
			if (!el) return
			duration.value = Number.isFinite(el.duration) ? el.duration : 0
			elapsed.value = el.currentTime
			seekable.value = duration.value > 0 && allowsSeek(el)
			if (el.error) failure(el.error)
		}
		function volume() {
			if (audio.value) audio.value.volume = clamp(props.volume, 1)
		}
		function skip(by: number) {
			const count = props.tracks.length
			if (count > 1) index.value = (position.value + count + by) % count
			else seek(elapsed.value + 10 * by)
		}
		function ended() {
			if (!audio.value?.ended) return
			emit('ended', position.value)
			if (position.value + 1 < props.tracks.length || (props.loop && props.tracks.length > 1)) {
				skip(1)
			} else if (props.loop) {
				play()
			} else {
				playing.value = false
			}
		}
		watch(() => props.volume, volume)
		// Keep the same native player, including across playlist changes. Source
		// replacement interrupts outstanding play() promises and queues pause events.
		watch(
			[position, src],
			([, url], [, previous]) => {
				attempt++
				elapsed.value = duration.value = 0
				seekable.value = false
				failed.value = false
				// A repeated URL doesn't fire loadedmetadata a second time.
				if (url && url === previous) {
					syncPlayback()
					seek(0)
				}
				if (playing.value && url) play()
				else playing.value = false
			},
			{ flush: 'post' },
		)
		onMounted(() => {
			volume()
			syncPlayback()
		})
		onBeforeUnmount(() => {
			pause()
			audio.value?.removeAttribute('src')
			audio.value?.load()
		})
		expose({
			play,
			pause,
			seek,
			next: () => skip(1),
			previous: () => skip(-1),
			playing,
			elapsed,
			duration,
		})

		function transport(by: -1 | 1) {
			const queue = props.tracks.length > 1
			const reverse = by === -1
			const name = queue ? (reverse ? 'previous' : 'next') : reverse ? 'back' : 'forward'
			return h(
				'button',
				{
					type: 'button',
					'data-media-move': '',
					'data-media-transport': name,
					'aria-label': labels.value[name],
					disabled: !expanded.value || (!queue && !canSeek.value),
					onClick: () => skip(by),
					class: 'absolute grid size-12 place-items-center rounded-full disabled:opacity-40',
					style: {
						left: expanded.value
							? 'calc(50% - 24px + min(29cqw,78px) * ' + by + ')'
							: 'calc(100% - 59px)',
						bottom: expanded.value ? '24px' : '12px',
						opacity: expanded.value ? undefined : 0,
						visibility: expanded.value ? 'visible' : 'hidden',
					},
				},
				[
					h(
						'span',
						{ 'data-media-press': '', class: 'block text-sm font-semibold tabular-nums' },
						queue ? [icon('skip', 27, reverse)] : reverse ? '−10s' : '+10s',
					),
				],
			)
		}

		function scrubber() {
			const open = expanded.value
			const end = duration.value
			const now = elapsed.value
			return h(
				'div',
				{
					id: sliderId,
					'data-media-move': '',
					'data-media-seek': '',
					'aria-hidden': !open,
					class: 'absolute inset-x-[8%] h-11 rounded-lg',
					style: {
						bottom: open ? '87px' : '-44px',
						opacity: open ? 1 : 0,
						visibility: open ? 'visible' : 'hidden',
					},
				},
				[
					h(
						'div',
						{
							'data-media-rail': '',
							class: 'absolute inset-x-0 top-[14px] h-[5px] rounded-full bg-current/20',
						},
						[
							h(
								'div',
								{
									'data-media-fill': '',
									class: 'relative h-full rounded-full bg-current',
									style: { width: (end ? clamp(now / end, 1) * 100 : 0) + '%' },
								},
								[
									canSeek.value &&
										h('span', {
											class:
												'absolute -top-[3px] -right-[5px] size-[11px] rounded-full bg-current shadow-sm',
										}),
								],
							),
						],
					),
					h(
						'div',
						{
							'aria-hidden': true,
							class:
								'absolute inset-x-0 bottom-0 flex justify-between text-xs font-medium tabular-nums opacity-80',
						},
						[h('span', time(now)), h('span', end ? time(end) : '–:––')],
					),
					h('input', {
						type: 'range',
						min: 0,
						max: end || 1,
						step: 'any',
						value: now,
						dir: 'ltr',
						'aria-label': labels.value.seek,
						'aria-valuetext': time(now) + ' / ' + time(end),
						disabled: !open || !canSeek.value,
						class: 'absolute inset-0 size-full opacity-0',
						onInput: (event: Event) => {
							const input = event.target as HTMLInputElement
							seek(input.valueAsNumber)
							input.valueAsNumber = elapsed.value
						},
						onKeydown: (event: KeyboardEvent) => {
							const moves: Record<string, number> = {
								ArrowRight: 1,
								ArrowUp: 1,
								ArrowLeft: -1,
								ArrowDown: -1,
								PageUp: 10,
								PageDown: -10,
							}
							if (Object.hasOwn(moves, event.key)) {
								event.preventDefault()
								seek(now + moves[event.key])
							}
						},
					}),
				],
			)
		}

		return () => {
			const open = expanded.value
			const song = track.value
			const action = labels.value
			const { light, dark, accent: color } = colors.value
			const title = song?.title || action.empty
			const subtitle = failed.value ? action.error : song?.artist
			const { live, backdrop, blur, tint } = props
			return h(
				'div',
				{
					role: 'group',
					'aria-label': attrs['aria-labelledby'] ? undefined : action.player,
					'data-glass-media-player': '',
					'data-glass-host': '',
					'data-expanded': open,
					'data-state': failed.value ? 'error' : playing.value ? 'playing' : 'paused',
					'data-accent': accent.value,
					class: [
						'@container relative isolate w-full max-w-[360px] min-w-0 text-neutral-950 shadow-xl [--glass-tint:var(--media-light)] dark:text-white dark:[--glass-tint:var(--media-dark)]',
						props.className,
					],
					style: {
						'--media-light': light,
						'--media-dark': dark,
						'--media-accent': color,
						'--media-art': 'min(65cqw,210px)',
						'--media-thumb': 'clamp(38px,20cqw,52px)',
						'--media-tail': 'clamp(50px,18cqw,61px)',
						borderRadius: open ? '36px' : '25px',
						backgroundColor:
							'color-mix(in srgb,var(--glass-tint) ' + clamp(tint, 1) * 100 + '%,transparent)',
						backdropFilter: 'blur(' + blur + 'px)',
						WebkitBackdropFilter: 'blur(' + blur + 'px)',
					},
					onKeydown: (event: KeyboardEvent) => {
						if (event.key !== 'Escape' || !open) return
						event.preventDefault()
						event.stopPropagation()
						expanded.value = false
						toggle.value?.focus({ preventScroll: true })
					},
				},
				[
					h(GlassLayer, {
						tint,
						blur,
						backdrop,
						live,
						optics: optics.value,
						swell: false,
						slack: { y: 210, fixedWidth: true },
					}),
					h('audio', {
						ref: audio,
						src: src.value,
						preload: 'metadata',
						hidden: true,
						onLoadedmetadata: syncPlayback,
						onDurationchange: syncPlayback,
						onProgress: syncPlayback,
						onCanplay: syncPlayback,
						onEmptied: syncPlayback,
						onTimeupdate: syncPlayback,
						onSeeked: syncPlayback,
						onPlay: () => {
							syncPlayback()
							if (!audio.value?.paused) {
								playing.value = true
								emit('play', position.value)
							}
						},
						onPause: () => {
							if (audio.value?.paused && !audio.value.ended && playing.value) {
								playing.value = false
								emit('pause', position.value)
							}
						},
						onEnded: ended,
						onError: syncPlayback,
					}),
					h(
						'div',
						{
							'data-media-move': '',
							class: 'relative overflow-hidden rounded-[inherit]',
							style: {
								height: open ? 'calc(var(--media-art) + 218px)' : '72px',
								background:
									'radial-gradient(ellipse at 25% 0%,color-mix(in srgb,var(--media-accent) 27%,transparent),transparent 80%)',
							},
						},
						[
							h(
								'span',
								{ role: 'status', class: 'sr-only' },
								[title, subtitle].filter(Boolean).join(', '),
							),
							h(
								'button',
								{
									ref: toggle,
									type: 'button',
									'aria-label': (open ? action.collapse : action.expand) + ', ' + title,
									'aria-expanded': open,
									'aria-controls': sliderId,
									'data-media-move': '',
									class:
										'absolute inset-0 rounded-[inherit] text-start focus-visible:[outline-offset:-4px]!',
									style: {
										bottom: open ? '131px' : '0px',
										right: open ? '0px' : 'var(--media-tail)',
									},
									onClick: () => {
										expanded.value = !open
									},
								},
								[
									h(
										'span',
										{
											'aria-hidden': true,
											'data-media-move': '',
											'data-media-art': '',
											class:
												'absolute grid aspect-square place-items-center overflow-hidden bg-current/10 shadow-lg',
											style: {
												left: open ? 'calc((100% - var(--media-art)) / 2)' : '10px',
												top: open ? '24px' : 'calc(36px - var(--media-thumb) / 2)',
												width: open ? 'var(--media-art)' : 'var(--media-thumb)',
												borderRadius: open ? '20px' : '13px',
												transform: open && !playing.value ? 'scale(.94)' : 'scale(1)',
											},
										},
										[artwork()],
									),
									h(
										'span',
										{
											'data-media-move': '',
											class:
												'absolute flex h-11 min-w-0 flex-col justify-center gap-px leading-tight',
											style: {
												top: open ? 'calc(var(--media-art) + 36px)' : '14px',
												left: open ? '8%' : 'calc(var(--media-thumb) + 19px)',
												right: open ? '18%' : 'clamp(18px,9cqw,30px)',
											},
										},
										[
											h(
												'span',
												{
													'data-media-move': '',
													class: 'block truncate font-semibold tracking-tight',
													style: { fontSize: open ? '19px' : 'clamp(13px,6.5cqw,15px)' },
												},
												title,
											),
											subtitle &&
												h('span', { class: 'block truncate text-[13px] opacity-80' }, subtitle),
										],
									),
									h(
										'svg',
										{
											'aria-hidden': true,
											'data-media-move': '',
											width: 19,
											height: 19,
											viewBox: '0 0 20 20',
											class: 'absolute opacity-70',
											style: {
												right: open ? '8%' : '1px',
												top: open ? 'calc(var(--media-art) + 49px)' : '27px',
												transform: open ? 'rotate(180deg)' : 'rotate(0deg) scale(.82)',
											},
										},
										[
											h('path', {
												d: 'M4 13L10 7l6 6',
												fill: 'none',
												stroke: 'currentColor',
												'stroke-width': 2.1,
												'stroke-linecap': 'round',
												'stroke-linejoin': 'round',
											}),
										],
									),
								],
							),
							scrubber(),
							transport(-1),
							h(
								'button',
								{
									'data-media-move': '',
									type: 'button',
									disabled: !src.value,
									'aria-label': failed.value
										? action.retry
										: playing.value
											? action.pause
											: action.play,
									class: 'absolute rounded-full disabled:opacity-40',
									style: {
										left: open ? 'calc(50% - 28px)' : 'calc(100% - var(--media-tail))',
										bottom: open ? '20px' : '14px',
										height: open ? '56px' : '44px',
										width: open ? '56px' : '44px',
									},
									onClick: () => {
										if (audio.value?.paused) play()
										else pause()
									},
								},
								[
									h(
										'span',
										{
											'data-media-press': '',
											class:
												'grid size-full place-items-center rounded-full bg-current/15 shadow-[inset_0_1px_1px_#fff6] hover:bg-current/20',
										},
										[icon(playing.value ? 'pause' : 'play', open ? 30 : 24)],
									),
								],
							),
							transport(1),
						],
					),
				],
			)
		}
	},
})

export default GlassMediaPlayer
