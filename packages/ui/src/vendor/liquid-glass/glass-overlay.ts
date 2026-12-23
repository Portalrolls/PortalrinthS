import {
	cloneVNode,
	defineComponent,
	h,
	inject,
	mergeProps,
	provide,
	type Component,
	type InjectionKey,
} from 'vue'
import type { GlassTempo } from './engine'
import { elements, renderChild, type PartProps, type RenderPart } from './glass-parts'
import {
	GlassPopupAnchor,
	GlassPopupContext,
	GlassPopupSurface,
	OVER_CENTER,
	OVER_EDGE,
	spellLabel,
	useGlassPopup,
	type GlassPopupFrom,
	type GlassPopupOpening,
} from './glass-popup'

type Over = 'center' | 'edge'
const overKey: InjectionKey<() => Over | undefined> = Symbol('GlassOverlayPlacement')
export type OverlayOptions = { tempo?: GlassTempo; from?: GlassPopupFrom; over?: Over }
export type OverlayTriggerOptions = { asChild?: boolean }
export const SURFACE =
	'min-w-44 rounded-3xl p-1.5 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
const PANEL =
	'w-72 max-w-[calc(100vw-1rem)] rounded-[26px] p-4 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900'
const TRIGGER =
	'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-black/10 bg-white/60 px-5 whitespace-nowrap text-neutral-900 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900 [&_svg]:size-4 [&_svg]:shrink-0'

/** The body cannot act as a second anchor. Submenus and button groups inside are separate surfaces. */
const OverlayBody = defineComponent({
	name: 'GlassOverlayBody',
	props: { panel: Boolean, stagger: Boolean },
	setup(props, { slots }) {
		provide(GlassPopupContext, null)
		return () => {
			const children = slots.default?.()
			return h(
				'div',
				{ 'data-glass-list': '', class: ['flex flex-col', props.panel && 'gap-3'] },
				props.stagger
					? elements(children).map((child, i) => cloneVNode(child, { style: { '--glass-i': i } }))
					: children,
			)
		}
	},
})

export function overlayRoot<T extends Component>(
	name: string,
	part: T,
	opening: GlassPopupOpening,
) {
	return defineComponent(
		(options: PartProps<T> & OverlayOptions, { attrs, slots }) => {
			const popup = useGlassPopup({
				opening: options.over ? 'morph' : opening,
				from: options.from ?? (opening === 'morph' ? 'bottom' : 'top'),
				tempo: () => options.tempo,
			})
			provide(GlassPopupContext, popup)
			provide(overKey, () => options.over)
			return () => h(part as Component, attrs, slots)
		},
		{
			name,
			inheritAttrs: false,
			props: {
				tempo: String,
				from: String,
				over: { type: String, default: opening === 'stretch' ? 'edge' : undefined },
			},
		},
	)
}

export function overlayTrigger<T extends Component>(
	name: string,
	part: T,
	opening: GlassPopupOpening,
) {
	return defineComponent(
		(options: PartProps<T> & OverlayTriggerOptions, { attrs, slots }) => {
			const popup = inject(GlassPopupContext, null)
			const over = inject(overKey, () => undefined)
			return () => {
				const { className, ...rest } = attrs
				if ((options.asChild != null && options.asChild !== false) || !popup) {
					return h(part as Component, rest, {
						render: ({ props }: RenderPart) => renderChild(slots, props),
					})
				}
				const size =
					opening === 'stretch' ? 'h-10 text-sm font-semibold' : 'h-12 text-[15px] font-medium'
				return h(
					part as Component,
					mergeProps({ 'data-glass-host': '', class: [TRIGGER, size, className] }, rest),
					{
						default: (scope: unknown) => {
							const children = slots.default?.(scope)
							return [
								h(GlassPopupAnchor, { popup }),
								h(
									'span',
									{ class: 'inline-flex items-center gap-[inherit]' },
									over() || opening === 'morph' ? spellLabel(children) : children,
								),
							]
						},
					},
				)
			}
		},
		{ name, inheritAttrs: false, props: ['asChild'] },
	)
}

export function overlayContent<T extends Component>(
	name: string,
	part: T,
	opening: GlassPopupOpening,
) {
	return defineComponent(
		(
			options: PartProps<T> & { over?: Over; side?: string; align?: string; sideOffset?: number },
			{ attrs, slots },
		) => {
			const popup = inject(GlassPopupContext, null)
			const rootOver = inject(overKey, () => undefined)
			provide(GlassPopupContext, null)
			const panel = opening === 'morph'
			return () => {
				const { className, ...rest } = attrs
				const over = panel ? (options.over ?? 'center') : rootOver()
				const side = over === 'center' ? 'bottom' : (options.side ?? 'bottom')
				const align = options.align ?? (opening === 'grow' ? 'start' : 'center')
				const sideOffset = options.sideOffset ?? (over ? 0 : opening === 'grow' ? 8 : 12)
				const position =
					over && options.sideOffset === undefined
						? over === 'center'
							? OVER_CENTER
							: OVER_EDGE
						: ''
				return h(
					part as Component,
					mergeProps(
						{
							'data-glass-popup': '',
							'data-glass-skip': '',
							side,
							align,
							sideOffset,
							class: ['group/glass', panel ? PANEL : SURFACE, position, className],
						},
						rest,
					),
					{
						default: (scope: unknown) => [
							popup && h(GlassPopupSurface, { popup }),
							h(OverlayBody, { panel, stagger: opening === 'stretch' }, () =>
								slots.default?.(scope),
							),
						],
					},
				)
			}
		},
		{ name, inheritAttrs: false, props: ['over', 'side', 'align', 'sideOffset'] },
	)
}
