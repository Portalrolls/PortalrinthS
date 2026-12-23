import type { DefineSetupFnComponent } from 'vue'
import {
	Popover,
	PopoverClose,
	PopoverContent,
	PopoverDescription,
	PopoverTitle,
	PopoverTrigger,
} from '@ui-sdk/vue/popover'
import { defineComponent, h, mergeProps } from 'vue'
import {
	overlayContent,
	overlayRoot,
	overlayTrigger,
	type OverlayOptions,
	type OverlayTriggerOptions,
} from './glass-overlay'
import { styledPart, type PartProps } from './glass-parts'

export type GlassPopoverProps = PartProps<typeof Popover> & Pick<OverlayOptions, 'from' | 'tempo'>
export type GlassPopoverTriggerProps = PartProps<typeof PopoverTrigger> & OverlayTriggerOptions
export type GlassPopoverContentProps = PartProps<typeof PopoverContent> & {
	over?: 'center' | 'edge'
}
export type GlassPopoverCloseProps = PartProps<typeof PopoverClose> & {
	variant?: 'quiet' | 'solid'
}

export const GlassPopover = overlayRoot('GlassPopover', Popover, 'morph')
export const GlassPopoverTrigger = overlayTrigger('GlassPopoverTrigger', PopoverTrigger, 'morph')
export const GlassPopoverContent: DefineSetupFnComponent<GlassPopoverContentProps> = overlayContent(
	'GlassPopoverContent',
	PopoverContent,
	'morph',
)
export const GlassPopoverTitle = styledPart(
	'GlassPopoverTitle',
	PopoverTitle,
	'px-1 text-base font-semibold tracking-tight',
)
export const GlassPopoverDescription = styledPart(
	'GlassPopoverDescription',
	PopoverDescription,
	'-mt-2 px-1 text-sm leading-relaxed opacity-70',
)
export const GlassPopoverClose = defineComponent(
	(options: GlassPopoverCloseProps, { attrs, slots }) =>
		() => {
			const { className, ...rest } = attrs
			const look =
				options.variant === 'solid'
					? 'bg-neutral-900 text-white hover:bg-neutral-800 group-data-[glass-tone=dark]/glass:bg-white group-data-[glass-tone=dark]/glass:text-neutral-900 group-data-[glass-tone=dark]/glass:hover:bg-neutral-200'
					: 'bg-current/10 hover:bg-current/15'
			return h(
				PopoverClose,
				mergeProps(
					{
						'data-glass-pick': '',
						class: [
							'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold whitespace-nowrap outline-none transition-[background-color,scale] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.97] motion-reduce:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0',
							look,
							className,
						],
					},
					rest,
				),
				slots,
			)
		},
	{ name: 'GlassPopoverClose', inheritAttrs: false, props: ['variant'] },
)

export default GlassPopover
