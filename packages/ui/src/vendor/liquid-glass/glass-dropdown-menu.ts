import type { DefineSetupFnComponent } from 'vue'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@ui-sdk/vue/menu'
import {
	overlayContent,
	overlayRoot,
	overlayTrigger,
	type OverlayOptions,
	type OverlayTriggerOptions,
} from './glass-overlay'
import { styledPart, type PartProps } from './glass-parts'

export type GlassDropdownMenuProps = PartProps<typeof Menu> & OverlayOptions
export type GlassDropdownMenuTriggerProps = PartProps<typeof MenuTrigger> & OverlayTriggerOptions
export type GlassDropdownMenuContentProps = PartProps<typeof MenuContent>
export type GlassDropdownMenuItemProps = PartProps<typeof MenuItem>

export const GlassDropdownMenu = overlayRoot('GlassDropdownMenu', Menu, 'stretch')
export const GlassDropdownMenuTrigger = overlayTrigger(
	'GlassDropdownMenuTrigger',
	MenuTrigger,
	'stretch',
)
export const GlassDropdownMenuContent: DefineSetupFnComponent<GlassDropdownMenuContentProps> =
	overlayContent('GlassDropdownMenuContent', MenuContent, 'stretch')
export const GlassDropdownMenuItem = styledPart(
	'GlassDropdownMenuItem',
	MenuItem,
	'relative flex h-10 cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 font-medium whitespace-nowrap outline-none select-none data-[disabled]:cursor-not-allowed data-[highlighted]:bg-current/10 data-[destructive]:text-red-600 group-data-[glass-tone=dark]/glass:data-[destructive]:text-red-400 [&_svg]:size-4 [&_svg]:shrink-0',
)
export const GlassDropdownMenuSeparator = styledPart(
	'GlassDropdownMenuSeparator',
	MenuSeparator,
	'mx-3.5 my-1 h-px shrink-0 bg-current/15',
	{ 'data-glass-item': '' },
)

export default GlassDropdownMenu
