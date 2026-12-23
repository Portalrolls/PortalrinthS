import type { DefineSetupFnComponent } from 'vue'
import {
	AlertDialog,
	AlertDialogBackdrop,
	AlertDialogClose,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '@ui-sdk/vue/alert-dialog'
import {
	Dialog,
	DialogBackdrop,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from '@ui-sdk/vue/dialog'
import {
	computed,
	defineComponent,
	h,
	inject,
	mergeProps,
	provide,
	type Component,
	type InjectionKey,
} from 'vue'
import { GlassButton, type GlassButtonProps } from './glass-button'
import { GlassCard } from './glass-card'
import type { GlassOptics } from './glass-layer'
import { elements, renderChild, type PartProps, type RenderPart } from './glass-parts'

export { createAlertDialogController, createConfirm } from '@ui-sdk/vue/alert-dialog'
export { createDialogController } from '@ui-sdk/vue/dialog'

export type GlassDialogProps =
	| (Omit<PartProps<typeof Dialog>, 'presentation'> & { alert?: false })
	| (PartProps<typeof AlertDialog> & { alert: true })
export type GlassDialogTriggerProps = PartProps<typeof DialogTrigger> &
	Pick<
		GlassButtonProps,
		'asChild' | 'material' | 'size' | 'icon' | 'iconPosition' | 'tint' | 'pull'
	>
export type GlassDialogContentProps = PartProps<typeof DialogContent> & {
	dim?: number
	tint?: number
	blur?: number
	optics?: GlassOptics
}
export type GlassDialogCloseProps = PartProps<typeof DialogClose> & {
	variant?: 'quiet' | 'solid' | 'destructive'
}

const DIM = 0.3
/**
 * The pane's own glass, tuned over a page of text, and the glass of every surface that opens
 * over the page (GlassPopup's surfaces have the same values): Card's saturation with a 60% tint
 * (white, or black on a dark page), a 10.25 px frost that lets 11% of the sharp page through
 * and is a little heavier at the rim, a bend that stays close to the edge, and a 0.3 px line:
 * black at 8% on light glass, white at 79% on dark.
 */
const TINT = 0.6
const BLUR = 10.25
const PANE: GlassOptics = {
	borderColor: '#000000',
	borderAlpha: 0.08,
	borderWidth: 0.3,
	frostMix: 0.89,
	frostEdge: 1.15,
	bendDepth: 0.7,
	bendCurve: 12,
}
const PANE_DARK = { tintColor: '#000000', borderColor: '#ffffff', borderAlpha: 0.79 }
/**
 * The pane's way in and out. It only fades and grows about its own middle, so the page the glass
 * pictured behind it is the page behind it at every size. In: up from 92% on a spring
 * (omega 16, zeta 0.6, sampled over 0.6 s), so it lands a little past its size and settles,
 * while it fades up. Out: it sinks to 97% and goes, in a quarter of the time.
 */
// (One literal: Tailwind reads class names from the source as they are written.)
const MOTION =
	'[transition:opacity_.2s_ease-out,scale_.6s_linear(0,0.094,0.303,0.54,0.752,0.914,1.02,1.076,1.094,1.089,1.07,1.048,1.027,1.011,1,0.993,0.991,0.991,0.993,0.995,1)] data-[starting-style]:scale-[0.92] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[ending-style]:[transition:opacity_.15s_cubic-bezier(0.23,1,0.32,1),scale_.15s_cubic-bezier(0.23,1,0.32,1)] motion-reduce:scale-100!'
/**
 * The pane's layout, measured on Apple's alert: the title and message 22 px in from the edge,
 * the buttons 14 px, 48 px tall capsules 10 px apart, and corners of 14 + 24 = 38 px. An alert
 * is narrower than a dialog (20rem, a phone's alert), a dialog leaves room for a form (28rem).
 */
const PANE_LAYOUT = 'flex-col gap-4 rounded-[38px] px-[22px] pt-[23px] pb-3.5'
const WIDTH = { dialog: 'w-[min(28rem,calc(100%-2rem))]', alert: 'w-[min(20rem,calc(100%-2rem))]' }
/** The buttons inside the pane: capsules as tall as a finger needs. */
const ACTION =
	'inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold whitespace-nowrap outline-none transition-[background-color,scale] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF] active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40 data-[pending]:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0'
/**
 * Apple's system colours (iOS 26): the main action in systemBlue, white words on it, and a
 * destructive answer in systemRed words on the soft button. Each has its dark-mode value.
 */
const LOOK = {
	quiet: 'bg-current/10 hover:bg-current/15',
	solid:
		'bg-[#0088ff] text-white hover:brightness-95 group-data-[glass-tone=dark]/glass:bg-[#0091ff] group-data-[glass-tone=dark]/glass:hover:brightness-110',
	// The soft button's grey under red words (`current` would be red here): the pane's ink at 10%.
	destructive:
		'bg-neutral-900/10 text-[#ff383c] hover:bg-neutral-900/15 group-data-[glass-tone=dark]/glass:bg-white/10 group-data-[glass-tone=dark]/glass:text-[#ff4245] group-data-[glass-tone=dark]/glass:hover:bg-white/15',
}

/** The parts the dialog is made of: a dialog's, or an alert dialog's. The glass is the same. */
const DIALOG = {
	Trigger: DialogTrigger,
	Backdrop: DialogBackdrop,
	Content: DialogContent,
	Title: DialogTitle,
	Description: DialogDescription,
	Close: DialogClose,
}

const ALERT = {
	Trigger: AlertDialogTrigger,
	Backdrop: AlertDialogBackdrop,
	Content: AlertDialogContent,
	Title: AlertDialogTitle,
	Description: AlertDialogDescription,
	Close: AlertDialogClose,
}
const Parts: InjectionKey<() => typeof DIALOG | typeof ALERT> = Symbol('GlassDialog')
const Modal: InjectionKey<() => boolean> = Symbol('GlassDialogModal')

export const GlassDialog = defineComponent(
	(props: GlassDialogProps, { attrs, slots }) => {
		const isAlert = () => props.alert != null && props.alert !== false
		provide(Parts, () => (isAlert() ? ALERT : DIALOG))
		provide(Modal, () => isAlert() || attrs.modal !== false)
		return () =>
			isAlert() ? h(AlertDialog, attrs, slots) : h(Dialog, { modal: true, ...attrs }, slots)
	},
	{ name: 'GlassDialog', inheritAttrs: false, props: ['alert'] },
)

export const GlassDialogTrigger = defineComponent(
	(options: GlassDialogTriggerProps, { attrs, slots }) => {
		const parts = inject(Parts, () => DIALOG)
		return () => {
			const { asChild, ...button } = options
			return h(parts().Trigger as Component, attrs, {
				render: ({ props }: RenderPart) =>
					asChild != null && asChild !== false
						? renderChild(slots, props)
						: h(GlassButton as Component, { ...button, ...props }, slots),
			})
		}
	},
	{
		name: 'GlassDialogTrigger',
		inheritAttrs: false,
		props: ['asChild', 'material', 'size', 'icon', 'iconPosition', 'tint', 'pull'],
	},
)

export const GlassDialogContent: DefineSetupFnComponent<GlassDialogContentProps> = defineComponent(
	(options: GlassDialogContentProps, { attrs, slots }) => {
		const parts = inject(Parts, () => DIALOG)
		const modal = inject(Modal, () => true)
		const optics = computed<GlassOptics>(() => {
			const custom = options.optics
			return {
				...PANE,
				...custom,
				dark: {
					...PANE_DARK,
					borderColor: custom?.borderColor ?? PANE_DARK.borderColor,
					borderAlpha: custom?.borderAlpha ?? PANE_DARK.borderAlpha,
					...custom?.dark,
				},
			}
		})
		const cancel = (event: KeyboardEvent) => {
			if (!event.defaultPrevented && event.metaKey && event.key === '.') {
				event.preventDefault()
				event.currentTarget?.dispatchEvent(
					new KeyboardEvent('keydown', {
						key: 'Escape',
						code: 'Escape',
						bubbles: true,
						cancelable: true,
					}),
				)
			}
		}
		return () => {
			const { Backdrop, Content } = parts()
			const { className, dim = DIM, tint = TINT, blur = BLUR } = options
			const inline = attrs.inline != null && attrs.inline !== false
			const place = inline ? 'absolute z-50' : 'fixed'
			const within = inline ? 'max-h-[calc(100%-2rem)]' : 'max-h-[calc(100dvh-2rem)]'
			return [
				modal() &&
					dim > 0 &&
					h(Backdrop, {
						'data-glass-skip': '',
						class: [
							place,
							'inset-0 m-0 size-auto border-0 bg-black/(--glass-dialog-dim) p-0 transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[ending-style]:duration-150 data-[starting-style]:opacity-0',
						],
						style: { '--glass-dialog-dim': Math.min(1, dim) * 100 + '%' },
					}),
				h(
					Content as Component,
					mergeProps(attrs, {
						'data-glass-skip': '',
						onKeydown: cancel,
						class: [
							'group/glass inset-0 m-auto flex h-fit overflow-visible! text-[15px] outline-none',
							place,
							within,
							WIDTH[parts() === ALERT ? 'alert' : 'dialog'],
							PANE_LAYOUT,
							MOTION,
							className,
						],
					}),
					{
						render: ({ props, children }: RenderPart) =>
							h(GlassCard, { tint, blur, optics: optics.value, ...props }, () => [
								h('span', {
									'aria-hidden': true,
									class:
										'pointer-events-none absolute inset-0 -z-[3] rounded-[inherit] shadow-[0_28px_70px_rgb(0_0_0/0.16)]',
								}),
								h(children),
							]),
						default: slots.default,
					},
				),
			]
		}
	},
	{
		name: 'GlassDialogContent',
		inheritAttrs: false,
		props: ['className', 'dim', 'tint', 'blur', 'optics'],
	},
)

export const GlassDialogIcon = defineComponent({
	name: 'GlassDialogIcon',
	setup(_, { slots }) {
		return () =>
			h(
				'div',
				{
					'aria-hidden': true,
					class:
						'-mb-1 flex size-12 shrink-0 items-center justify-center rounded-full bg-current/8 [&_svg]:size-6 [&_svg]:shrink-0',
				},
				slots.default?.(),
			)
	},
})

function textPart(name: string, key: 'Title' | 'Description', classes: string) {
	return defineComponent({
		name,
		setup(_, { slots }) {
			const parts = inject(Parts, () => DIALOG)
			return () => h(parts()[key] as Component, { class: classes }, slots)
		},
	})
}

export const GlassDialogTitle = textPart(
	'GlassDialogTitle',
	'Title',
	'text-[17px] leading-[22px] font-semibold text-pretty',
)
export const GlassDialogDescription = textPart(
	'GlassDialogDescription',
	'Description',
	'-mt-2.5 text-[15px] leading-5 text-pretty opacity-70',
)

export const GlassDialogFooter = defineComponent({
	name: 'GlassDialogFooter',
	props: { stack: { type: Boolean, default: undefined } },
	setup(props, { slots }) {
		return () => {
			const children = slots.default?.()
			const stacked = props.stack ?? elements(children).length > 2
			const layout = stacked
				? 'flex-col-reverse'
				: 'flex-wrap-reverse *:grow *:basis-[calc(50%-5px)]'
			return h('div', { class: ['-mx-2 mt-2.5 flex gap-2.5', layout] }, children)
		}
	},
})

export const GlassDialogClose = defineComponent(
	(props: GlassDialogCloseProps, { attrs, slots }) => {
		const parts = inject(Parts, () => DIALOG)
		return () => {
			const button = mergeProps(
				{ 'data-glass-pick': '', class: [ACTION, LOOK[props.variant ?? 'quiet'], props.className] },
				attrs,
			)
			if (attrs.type === 'submit') return h('button', button, slots.default?.())
			return h(parts().Close as Component, button, slots)
		}
	},
	{ name: 'GlassDialogClose', inheritAttrs: false, props: ['variant', 'className'] },
)

export default GlassDialog
