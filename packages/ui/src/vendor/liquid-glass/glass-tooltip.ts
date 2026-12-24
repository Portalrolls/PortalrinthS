import {
	Tooltip,
	TooltipArrow,
	TooltipContent,
	TooltipShortcut,
	TooltipTrigger,
	type TooltipContentState,
} from '@ui-sdk/vue/tooltip'
import { defineComponent, h, mergeProps, type DefineSetupFnComponent } from 'vue'
import { GlassLayer, useGlassStyles, type GlassOptics } from './glass-layer'
import { styledPart, type PartProps } from './glass-parts'

export type GlassTooltipProps = PartProps<typeof Tooltip>
export type GlassTooltipTriggerProps = PartProps<typeof TooltipTrigger>
export type GlassTooltipShortcutProps = PartProps<typeof TooltipShortcut>
export type GlassTooltipContentProps = PartProps<typeof TooltipContent> & {
	/** Choose a tint for artwork. Omit it to follow the page theme. */
	tone?: 'light' | 'dark'
	/** Tint opacity, from 0 to 1. */
	tint?: number
	/** Frost in CSS pixels. */
	blur?: number
	/** Selector of an ancestor to refract instead of the full page. */
	backdrop?: string
	/** Show the little drop pointing towards the trigger. */
	bead?: boolean
}

// A shallow bevel leaves the centre legible even over a busy image.
const optics: GlassOptics = {
	bendMode: 'bezel',
	bendDepth: 0.48,
	refraction: 1.7,
	rimShine: 0.88,
	saturation: 1.4,
	dispersion: 0.38,
	mirror: 0.45,
	shadow: 1.3,
	borderColor: '#fff',
	borderAlpha: 0.24,
	outlineAlpha: 0.07,
}

const css = `
[data-glass-tooltip] {
  width: max-content;
  max-width: min(17rem, var(--available-width, calc(100vw - 16px)));
  overflow: visible;
  transform-origin: var(--transform-origin);
}
@media (prefers-reduced-motion:no-preference) {
  [data-glass-tooltip] { transition: opacity 110ms ease-out, scale 300ms cubic-bezier(.2,1.52,.4,1) }
  [data-glass-tooltip][data-starting-style] { opacity: 0; scale: .84 .7 }
  [data-glass-tooltip][data-ending-style] { opacity: 0; scale: .96 .9; pointer-events: none; transition: opacity 90ms, scale 100ms ease-in }
  [data-glass-tooltip][data-instant] { transition: none }
}
`

export const GlassTooltip = defineComponent(
	(_: GlassTooltipProps, { attrs, slots }) =>
		() =>
			h(Tooltip, { delay: 400, closeDelay: 80, ...attrs }, slots),
	{ name: 'GlassTooltip', inheritAttrs: false },
)

export const GlassTooltipTrigger = styledPart(
	'GlassTooltipTrigger',
	TooltipTrigger,
	'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] disabled:cursor-not-allowed',
	{ 'data-glass-control': '' },
)

export const GlassTooltipShortcut = styledPart(
	'GlassTooltipShortcut',
	TooltipShortcut,
	'inline-flex min-w-5 shrink-0 items-center justify-center rounded-md bg-current/10 px-1.5 font-mono text-[11px] leading-5 font-semibold',
)

export const GlassTooltipContent: DefineSetupFnComponent<GlassTooltipContentProps> =
	defineComponent(
		(options: GlassTooltipContentProps, { attrs, slots }) => {
			useGlassStyles('glass-tooltip', css)
			return () => {
				const { className, class: classes, ...rest } = attrs
				const { tone, blur = 5, tint = 0.78, backdrop } = options
				const bead = options.bead !== false
				return h(
					TooltipContent,
					mergeProps(
						{
							'data-glass-tooltip': '',
							'data-glass-skip': '',
							class: 'fixed not-data-[side]:invisible',
							sideOffset: bead ? 14 : 8,
							arrowPadding: 12,
						},
						rest,
					),
					{
						// Keep the description in SSR and while hidden. Only a visible tip needs the engine.
						default: (scope: { state: TooltipContentState }) =>
							h(
								'div',
								{
									'data-glass-host': '',
									class: [
										'relative isolate flex min-h-9 items-center gap-2 rounded-[18px] px-3.5 py-2 text-[13px] leading-5 font-semibold wrap-anywhere shadow-lg ring-1 ring-black/5',
										'bg-(--glass-tint)/(--tooltip-cover) backdrop-blur-(--tooltip-blur) backdrop-saturate-150',
										tone === 'dark'
											? '[--glass-tint:#191924] text-white'
											: tone === 'light'
												? '[--glass-tint:#fff] text-neutral-950'
												: '[--glass-tint:#fff] text-neutral-950 dark:[--glass-tint:#191924] dark:text-white',
										classes,
										className,
									],
									style: {
										'--tooltip-cover': `${Math.max(0, Math.min(1, tint)) * 100}%`,
										'--tooltip-blur': `${Math.max(0, blur)}px`,
									},
								},
								[
									scope.state.open && h(GlassLayer, { tint, blur, backdrop, optics, swell: false }),
									slots.default?.(scope),
									bead &&
										h(TooltipArrow, {
											class:
												'pointer-events-none absolute size-[7px] rounded-full bg-(--glass-tint)/85 shadow-md ring-1 ring-black/5 inset-shadow-[inset_1px_1px_2px_#fff9] data-[side=top]:-bottom-[10px] data-[side=bottom]:-top-[10px] data-[side=left]:-right-[10px] data-[side=right]:-left-[10px]',
										}),
								],
							),
					},
				)
			}
		},
		{
			name: 'GlassTooltipContent',
			inheritAttrs: false,
			props: ['tone', 'blur', 'tint', 'backdrop', 'bead'],
		},
	)

export default GlassTooltip
