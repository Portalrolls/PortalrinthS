import { defineComponent, h, useId, type PropType, type Slot, type SlotsType } from 'vue'
import { GlassLayer, useGlassStyles, type GlassOptics } from './glass-layer'

export type GlassProgressProps = {
	/** Null or omitted while the amount of work is unknown. */
	value?: number | null
	min?: number
	max?: number
	indeterminate?: boolean
	/** Accessible name. You can also use aria-label or aria-labelledby. */
	label?: string
	/** Spoken units, e.g. "7 of 12 files". */
	valueText?: string
	showValue?: boolean
	variant?: 'bar' | 'ring'
	/** Height of the bar or diameter of the ring, in pixels. */
	size?: number
	color?: string
	endColor?: string
	className?: string
}

export type GlassProgressState = {
	min: number
	max: number
	value: number | null
	percent: number | null
	indeterminate: boolean
}

// Only the track samples the page. The fill can change on every frame without
// resizing the WebGL surface or taking another picture of the backdrop.
const optics: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.55,
	refraction: 1.7,
	saturation: 1.45,
	rimShine: 1,
	borderColor: '#fff',
	borderAlpha: 0.42,
	shadow: 0,
	dark: { tintColor: '#090c16', tint: 0.24, borderAlpha: 0.25 },
}
const CSS = `
@keyframes glass-progress-sweep{from{transform:translateX(-50%)}to{transform:translateX(50%)}}
@keyframes glass-progress-turn{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:no-preference){
  [data-glass-progress] [data-progress-fill],[data-glass-progress] [data-progress-tip]{
    transition:width .45s cubic-bezier(.2,.8,.25,1),stroke-dashoffset .45s cubic-bezier(.2,.8,.25,1),transform .45s cubic-bezier(.2,.8,.25,1),visibility .45s
  }
  [data-glass-progress=bar][data-state=indeterminate] [data-progress-fill]{animation:glass-progress-sweep 1.2s ease-in-out infinite alternate}
  [data-glass-progress=ring][data-state=indeterminate] [data-progress-orbit]{animation:glass-progress-turn 1.25s linear infinite}
}
@media (forced-colors:active){
  [data-glass-progress] canvas{visibility:hidden}
  [data-glass-progress] [data-progress-track]{outline:1px solid CanvasText}
  [data-glass-progress=bar] [data-progress-fill]{background:Highlight!important;forced-color-adjust:none}
  [data-glass-progress=ring] [data-progress-fill]{stroke:Highlight;forced-color-adjust:none}
}
`

const glint =
	'radial-gradient(ellipse at 68% 22%, #fff 0%, #ffffff90 8%, transparent 23%), radial-gradient(ellipse at 44% 100%, #fff9, transparent 46%)'

function bar(percent: number | null) {
	return h('span', { class: 'absolute inset-[2px] overflow-hidden rounded-full' }, [
		h(
			'span',
			{
				'data-progress-fill': '',
				class: 'relative block h-full overflow-hidden rounded-full',
				style: {
					width: (percent ?? 50) + '%',
					marginInline: percent === null ? 'auto' : undefined,
					visibility: percent === 0 ? 'hidden' : 'visible',
					background:
						'linear-gradient(#fff2, #fffa 12%, transparent 33%, #0002 68%, #fff4 97%), linear-gradient(to right, var(--progress-start), var(--progress-end))',
					boxShadow: 'inset 0 0 0 1px #fff5, inset 0 -1px 3px #0002, 0 0 8px var(--progress-end)',
				},
			},
			[
				h('span', {
					class: 'absolute end-0 top-0 aspect-square h-full rounded-full',
					style: { background: glint, boxShadow: 'inset -1px 0 1px #fffa' },
				}),
			],
		),
	])
}

function ring(percent: number | null, id: string) {
	const fill = percent ?? 30
	// The bevel follows the circumference, while the reflected spot rides the moving cap.
	const arc = (paint: string) =>
		h('circle', {
			'data-progress-fill': '',
			cx: 50,
			cy: 50,
			r: 40,
			pathLength: 100,
			transform: 'rotate(-90 50 50)',
			fill: 'none',
			stroke: `url(#${paint})`,
			'stroke-width': 15,
			'stroke-linecap': 'round',
			'stroke-dasharray': 100,
			style: { strokeDashoffset: 100 - fill, visibility: fill ? 'visible' : 'hidden' },
		})
	return h('span', { 'data-progress-orbit': '', class: 'absolute inset-0' }, [
		h('svg', { viewBox: '0 0 100 100', class: 'size-full' }, [
			h('defs', [
				h('linearGradient', { id, x1: '100%', y1: '0%', x2: '0%', y2: '65%' }, [
					h('stop', { 'stop-color': 'var(--progress-start)' }),
					h('stop', { offset: '100%', 'stop-color': 'var(--progress-end)' }),
				]),
				h('radialGradient', { id: id + '-rim', r: '59.375%' }, [
					h('stop', { offset: '68%', 'stop-color': '#fff', 'stop-opacity': 0.8 }),
					h('stop', { offset: '74%', 'stop-opacity': 0.16 }),
					h('stop', { offset: '84%', 'stop-opacity': 0 }),
					h('stop', { offset: '94%', 'stop-color': '#fff', 'stop-opacity': 0.5 }),
					h('stop', { offset: '100%', 'stop-opacity': 0.08 }),
				]),
			]),
			arc(id),
			arc(id + '-rim'),
		]),
		h(
			'span',
			{
				'data-progress-tip': '',
				class: 'absolute inset-0',
				style: { transform: `rotate(${fill / 100}turn)`, visibility: fill ? 'visible' : 'hidden' },
			},
			[
				h('span', {
					class: 'absolute top-[2.5%] left-[42.5%] size-[15%] rounded-full',
					style: { background: glint, boxShadow: 'inset -1px 0 2px #fffd, -1px 1px 3px #0002' },
				}),
			],
		),
	])
}

export const GlassProgress = defineComponent({
	name: 'GlassProgress',
	props: {
		value: [Number, null] as PropType<number | null>,
		min: { type: Number, default: 0 },
		max: { type: Number, default: 100 },
		indeterminate: Boolean,
		label: String,
		valueText: String,
		showValue: Boolean,
		variant: { type: String as PropType<GlassProgressProps['variant']>, default: 'bar' },
		size: Number,
		color: { type: String, default: '#167aff' },
		endColor: String,
		className: String,
	},
	slots: Object as SlotsType<{ default?: Slot<GlassProgressState> }>,
	setup(props, { slots, attrs }) {
		useGlassStyles('glass-progress', CSS)
		const id = 'glass-progress-' + useId()
		return () => {
			const valid = Number.isFinite(props.max - props.min) && props.max > props.min
			const min = valid ? props.min : 0
			const max = valid ? props.max : 100
			const value =
				props.indeterminate || props.value == null || !Number.isFinite(props.value)
					? null
					: Math.min(max, Math.max(min, props.value))
			const percent = value === null ? null : ((value - min) / (max - min)) * 100
			const circular = props.variant === 'ring'
			const size =
				(props.size && Number.isFinite(props.size) && props.size > 0
					? Math.max(6, props.size)
					: circular
						? 112
						: 20) + 'px'
			const mask = circular
				? 'radial-gradient(closest-side, transparent 59%, black 61%)'
				: undefined
			const content =
				slots.default?.({ min, max, value, percent, indeterminate: value === null }) ??
				(props.showValue ? (percent === null ? '…' : Math.round(percent) + '%') : null)
			return h(
				'div',
				{
					role: 'progressbar',
					'data-glass-control': '',
					'data-glass-progress': props.variant,
					'data-state':
						value === null ? 'indeterminate' : value === max ? 'complete' : 'progressing',
					'aria-label': attrs['aria-labelledby'] ? undefined : props.label || 'Progress',
					'aria-valuemin': min,
					'aria-valuemax': max,
					'aria-valuenow': value,
					'aria-valuetext': value === null ? undefined : props.valueText,
					class: [
						circular
							? 'relative inline-grid shrink-0 place-items-center align-middle'
							: 'flex w-full items-center gap-3',
						props.className,
					],
					style: {
						width: circular ? size : undefined,
						height: circular ? size : undefined,
						'--progress-start': props.color,
						'--progress-end':
							props.endColor ?? 'color-mix(in srgb, var(--progress-start) 65%, white)',
					},
				},
				[
					h(
						'span',
						{
							'aria-hidden': true,
							'data-progress-track': '',
							'data-glass-host': '',
							class:
								'pointer-events-none relative block w-full overflow-hidden rounded-full bg-current/10 backdrop-blur-sm',
							style: { height: size, maskImage: mask, WebkitMaskImage: mask },
						},
						[
							h(GlassLayer, { tint: 0.22, blur: 2, optics, swell: false, pull: false }),
							h('span', {
								class: 'absolute inset-0 rounded-full bg-current/10',
								style: {
									boxShadow: 'inset 0 2px 4px #0002, inset 0 0 0 1px #fff6, inset 0 -1px 1px #fff9',
								},
							}),
							circular ? ring(percent, id) : bar(percent),
						],
					),
					content != null &&
						h(
							'span',
							{
								'aria-hidden': true,
								class: [
									circular ? 'absolute text-center' : 'shrink-0',
									!circular && !slots.default && 'min-w-[4.5ch] text-end',
									'text-sm font-semibold tabular-nums',
								],
							},
							content,
						),
				],
			)
		}
	},
})

export default GlassProgress
