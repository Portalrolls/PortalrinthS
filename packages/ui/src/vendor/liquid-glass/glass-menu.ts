import type { DefineSetupFnComponent } from 'vue'
import {
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuGroup,
	MenuGroupLabel,
	MenuItem,
	MenuItemIndicator,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuShortcut,
	MenuSub,
	MenuSubContent,
	MenuSubTrigger,
	MenuTrigger,
} from '@ui-sdk/vue/menu'
import { defineComponent, h, mergeProps, type Component, type VNode } from 'vue'
import { GlassCard } from './glass-card'
import {
	overlayContent,
	overlayRoot,
	overlayTrigger,
	SURFACE,
	type OverlayOptions,
	type OverlayTriggerOptions,
} from './glass-overlay'
import { styledPart, type PartProps, type RenderPart } from './glass-parts'
import { SURFACE_CARD } from './glass-popup'

export type GlassMenuProps = PartProps<typeof Menu> & Pick<OverlayOptions, 'tempo'>
export type GlassMenuTriggerProps = PartProps<typeof MenuTrigger> & OverlayTriggerOptions
export type GlassMenuContentProps = PartProps<typeof MenuContent>
export type GlassMenuItemProps = PartProps<typeof MenuItem>
export type GlassMenuCheckboxItemProps = PartProps<typeof MenuCheckboxItem>
export type GlassMenuRadioItemProps = PartProps<typeof MenuRadioItem>
export type GlassMenuSubTriggerProps = PartProps<typeof MenuSubTrigger>

const ROW =
	'relative flex h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 font-medium whitespace-nowrap outline-none select-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-current/10 [&_svg]:size-4 [&_svg]:shrink-0'
const icon = {
	'aria-hidden': true,
	viewBox: '0 0 24 24',
	fill: 'none',
	stroke: 'currentColor',
	'stroke-width': 2,
	'stroke-linecap': 'round',
	'stroke-linejoin': 'round',
}

export const GlassMenu = overlayRoot('GlassMenu', Menu, 'grow')
export const GlassMenuTrigger = overlayTrigger('GlassMenuTrigger', MenuTrigger, 'grow')
export const GlassMenuContent: DefineSetupFnComponent<GlassMenuContentProps> = overlayContent(
	'GlassMenuContent',
	MenuContent,
	'grow',
)
export const GlassMenuItem = styledPart(
	'GlassMenuItem',
	MenuItem,
	ROW +
		' data-[destructive]:text-red-600 group-data-[glass-tone=dark]/glass:data-[destructive]:text-red-400',
)
export const GlassMenuRadioGroup = styledPart(
	'GlassMenuRadioGroup',
	MenuRadioGroup,
	'flex flex-col',
)
export const GlassMenuGroup = styledPart('GlassMenuGroup', MenuGroup, 'flex flex-col')
export const GlassMenuLabel = styledPart(
	'GlassMenuLabel',
	MenuGroupLabel,
	'px-3.5 pt-2 pb-1 text-xs font-medium opacity-55 select-none',
)
export const GlassMenuShortcut = styledPart(
	'GlassMenuShortcut',
	MenuShortcut,
	'ml-auto pl-6 text-[13px] font-normal tracking-wide opacity-50',
)
export const GlassMenuSeparator = styledPart(
	'GlassMenuSeparator',
	MenuSeparator,
	'mx-3.5 my-1 h-px shrink-0 bg-current/15',
)
export const GlassMenuSub = MenuSub

function menuRow<T extends Component>(name: string, part: T, mark: () => VNode, extra = '') {
	return defineComponent(
		(_: PartProps<T>, { attrs, slots }) =>
			() => {
				const { className, ...rest } = attrs
				return h(
					part as Component,
					mergeProps({ 'data-glass-item': '', class: [ROW, extra, className] }, rest),
					{
						default: (scope: unknown) => [slots.default?.(scope), mark()],
					},
				)
			},
		{ name, inheritAttrs: false },
	)
}

export const GlassMenuCheckboxItem = menuRow('GlassMenuCheckboxItem', MenuCheckboxItem, () =>
	h(MenuItemIndicator, { class: 'ml-auto pl-4' }, () =>
		h('svg', { ...icon, 'stroke-width': 2.4 }, [h('path', { d: 'M5 12.5l4.5 4.5L19 7.5' })]),
	),
)
export const GlassMenuRadioItem = menuRow('GlassMenuRadioItem', MenuRadioItem, () =>
	h(MenuItemIndicator, { class: 'ml-auto pl-4' }, () =>
		h('span', { 'aria-hidden': true, class: 'block size-2 rounded-full bg-current' }),
	),
)
export const GlassMenuSubTrigger = menuRow(
	'GlassMenuSubTrigger',
	MenuSubTrigger,
	() =>
		h('svg', { ...icon, class: 'ml-auto opacity-50 rtl:-scale-x-100' }, [
			h('path', { d: 'M9 6l6 6-6 6' }),
		]),
	'data-[open]:bg-current/10',
)

export const GlassMenuSubContent: DefineSetupFnComponent<GlassMenuContentProps> = defineComponent(
	(_: GlassMenuContentProps, { attrs, slots }) =>
		() => {
			const { className, ...rest } = attrs
			return h(
				MenuSubContent,
				mergeProps(
					{
						'data-glass-skip': '',
						sideOffset: 14,
						alignOffset: -6,
						class: [
							SURFACE,
							'overflow-visible! origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] data-[ending-style]:duration-100 data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0 motion-reduce:scale-100! data-[glass-tone=dark]:[&_[data-destructive]]:text-red-400',
							className,
						],
					},
					rest,
				),
				{
					render: ({ props, children }: RenderPart) =>
						h(GlassCard, { ...SURFACE_CARD, ...props }, () =>
							h('div', { class: 'flex flex-col' }, [h(children)]),
						),
					default: slots.default,
				},
			)
		},
	{ name: 'GlassMenuSubContent', inheritAttrs: false },
)

export default GlassMenu
