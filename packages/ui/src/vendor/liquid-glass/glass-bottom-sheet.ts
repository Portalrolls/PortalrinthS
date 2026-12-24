import {
	Drawer,
	DrawerBackdrop,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHandle,
	DrawerTitle,
	DrawerTrigger,
	createDrawerController,
	type DrawerContentState,
} from '@ui-sdk/vue/drawer'
import { computed, defineComponent, h, nextTick, onMounted, ref, watch, type VNode } from 'vue'
import { GlassCard } from './glass-card'
import { followGlass, type GlassOptics } from './glass-layer'
import { renderChild, type PartProps, type RenderPart } from './glass-parts'

export type GlassBottomSheetProps = Pick<
	PartProps<typeof Drawer>,
	| 'open'
	| 'defaultOpen'
	| 'modelValue'
	| 'onUpdate:open'
	| 'onUpdate:modelValue'
	| 'onOpenChange'
	| 'onOpenChangeComplete'
	| 'dismissible'
	| 'onDismissAttempt'
	| 'expandOnScroll'
	| 'onSnapPointChange'
	| 'container'
> & {
	/** The visible heading and accessible name of the dialog. */
	title: string
	description?: string
	/** Fractions of the available height, or pixels above 1. */
	snapPoints?: readonly number[]
	defaultSnapPoint?: number
	snapPoint?: number
	'onUpdate:snapPoint'?: (height: number) => void
	handleLabel?: string
	closeLabel?: string
	dim?: number
	tint?: number
	blur?: number
	optics?: GlassOptics
	className?: string
}

const DEFAULT_POINTS = [0.5, 0.92]
const FOCUS =
	'outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#3291FF]'
const GRIP =
	'relative z-10 mx-auto flex h-9 w-24 shrink-0 cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing'

// The drawer moves with translate, including during the spring after release. Keep the
// glass sampling the page under the moving sheet and let the engine sleep at rest.
function follow(vnode: VNode) {
	const body = vnode.el as HTMLElement
	const sheet = body.parentElement
	if (!sheet) return
	followGlass(sheet)
	// On a reduced-motion fade the panel is already in its final position. The
	// inline progress holds the target, while the animated value still runs from
	// zero. Use the target until the fade ends so the footer never travels.
	if (
		body.hasAttribute('data-drawer-no-drag') &&
		sheet.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
	) {
		nextTick(() => {
			const target = sheet.style.getPropertyValue('--drawer-progress')
			if (target) body.style.height = `calc(100% * ${target})`
		})
	} else {
		body.style.removeProperty('height')
	}
}

export const GlassBottomSheet = defineComponent(
	(options: GlassBottomSheetProps, { attrs, slots, emit }) => {
		const points = computed(() => {
			const valid = options.snapPoints?.filter((point) => Number.isFinite(point) && point > 0)
			return valid?.length ? [...new Set(valid)] : DEFAULT_POINTS
		})
		const height = computed(() => {
			const sizes = points.value.map((point) => (point <= 1 ? point * 100 + '%' : point + 'px'))
			return `min(max(${sizes.join(', ')}), calc(100% - max(12px, env(safe-area-inset-top))))`
		})
		// The pointer driver commits a swipe before Vue flushes its parent's model update.
		// A controlled Drawer would see the previous value when the drag flag clears and
		// spring back. Let it finish the gesture, then reconcile with the owner's value.
		const controller = createDrawerController()
		// A touch during entry otherwise catches the SDK spring as a drag, even when
		// the user only tapped a button. Keep normal clicks enabled throughout.
		const settled = ref(false)
		onMounted(() => {
			settled.value = controller.isOpen()
		})
		const sync = () => {
			const point = options.snapPoint
			if (point != null && controller.isOpen() && controller.getSnapPoint() !== point)
				controller.setSnapPoint(point)
		}
		watch(() => options.snapPoint, sync, { flush: 'post' })
		const grip = () =>
			h('span', {
				'aria-hidden': true,
				class:
					'h-[5px] w-10 rounded-full bg-current/30 group-hover/grip:bg-current/50 group-data-dragging/sheet:scale-x-125 group-data-dragging/sheet:bg-current/60 motion-safe:transition-[scale,background-color]',
			})
		return () => {
			const { class: classes, style, ...drawer } = attrs
			const {
				dim = 0.32,
				blur = 14,
				tint = 0.76,
				optics,
				handleLabel = 'Resize sheet',
				closeLabel = 'Close',
			} = options
			return h(
				Drawer,
				{
					...drawer,
					controller,
					side: 'bottom',
					driver: 'pointer',
					modal: true,
					snapPoints: points.value,
					defaultSnapPoint: options.snapPoint ?? options.defaultSnapPoint,
					onOpenChangeComplete(open) {
						settled.value = open
						emit('openChangeComplete', open)
					},
					onSnapPointChange(point, details) {
						if (point !== options.snapPoint) emit('snapPointChange', point, details)
					},
					'onUpdate:snapPoint': (point) => {
						if (point === options.snapPoint) return
						emit('update:snapPoint', point)
						if (options.snapPoint != null) nextTick(sync)
					},
				},
				() => [
					slots.trigger &&
						h(DrawerTrigger, null, {
							render: ({ props }: RenderPart) => renderChild({ default: slots.trigger }, props),
						}),
					h(DrawerBackdrop, {
						'data-glass-skip': '',
						class: 'fixed inset-0 m-0 size-auto border-0 p-0',
						style: { backgroundColor: `rgb(0 0 0 / ${Math.max(0, Math.min(1, dim))})` },
					}),
					h(
						DrawerContent,
						{
							'data-glass-skip': '',
							'data-glass-bottom-sheet': '',
							initialFocus: 'content',
							class: [
								'group/sheet mx-auto w-full max-w-xl shrink-0 rounded-t-[34px] text-[15px] outline-none',
								// Extend the frost under the bottom edge during elastic overdrag.
								'after:pointer-events-none after:absolute after:inset-x-[-1px] after:top-full after:h-[100dvh] after:bg-white/(--glass-card-tint) after:backdrop-blur-(--glass-card-blur) dark:after:bg-[#282828]/(--glass-card-tint-dark)',
								classes,
								options.className,
							],
							// The SDK measures the full panel. Size only its inside to the visible fraction
							// so the scroll range and footer stay correct at every point, even mid-drag.
							style: [
								style,
								{
									height: height.value,
									'--glass-sheet-height': 'calc(100% * var(--drawer-progress, 1))',
								},
							],
						},
						{
							render: ({ props, children }: RenderPart) =>
								h(GlassCard, { tint, blur, optics, ...props }, () => h(children)),
							default: ({ state }: { state: DrawerContentState }) =>
								h(
									'div',
									{
										'data-drawer-no-drag': settled.value ? undefined : '',
										class:
											'flex h-(--glass-sheet-height) flex-col overflow-clip pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] [container-type:size]',
										onVnodeMounted: follow,
										onVnodeUpdated(vnode: VNode) {
											if (!state.open) settled.value = false
											follow(vnode)
										},
									},
									[
										points.value.length > 1
											? h(
													DrawerHandle,
													{ class: [GRIP, FOCUS, 'group/grip'], 'aria-label': handleLabel },
													grip,
												)
											: h('div', { class: GRIP, 'aria-hidden': true }, [grip()]),
										h(
											'div',
											{
												class:
													'flex shrink-0 items-center justify-between gap-3 px-5 pb-3 [@container(max-height:250px)]:-mt-8 [@container(max-height:250px)]:pb-0',
											},
											[
												h(
													'div',
													{
														class:
															'min-w-0 wrap-anywhere [@container(max-height:250px)]:w-[calc(50%-3rem)]',
													},
													[
														h(
															DrawerTitle,
															{
																class:
																	'text-[21px] leading-tight font-semibold tracking-tight [@container(max-height:250px)]:truncate [@container(max-height:250px)]:text-sm',
															},
															() => options.title,
														),
														options.description &&
															h(
																DrawerDescription,
																{
																	class:
																		'mt-1 text-sm opacity-70 [@container(max-height:250px)]:sr-only',
																},
																() => options.description,
															),
													],
												),
												h(
													DrawerClose,
													{
														'aria-label': closeLabel,
														class: [
															FOCUS,
															'grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-current/8 hover:bg-current/15 active:bg-current/20',
														],
													},
													() =>
														h(
															'svg',
															{
																'aria-hidden': true,
																viewBox: '0 0 20 20',
																width: 18,
																height: 18,
																stroke: 'currentColor',
																'stroke-linecap': 'round',
																'stroke-width': 2,
															},
															[h('path', { d: 'M5 5l10 10M15 5 5 15' })],
														),
												),
											],
										),
										h(
											'div',
											{
												'data-glass-sheet-scroll': '',
												class:
													'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-5 [@container(max-height:250px)]:pt-0',
											},
											slots.default?.(state),
										),
										slots.footer &&
											h(
												'div',
												{
													class:
														'max-h-[45%] shrink-0 overflow-y-auto border-t border-current/10 px-5 py-4 [@container(max-height:250px)]:py-1',
												},
												slots.footer(state),
											),
									],
								),
						},
					),
				],
			)
		}
	},
	{
		name: 'GlassBottomSheet',
		inheritAttrs: false,
		props: [
			'title',
			'description',
			'snapPoints',
			'snapPoint',
			'defaultSnapPoint',
			'handleLabel',
			'closeLabel',
			'dim',
			'blur',
			'tint',
			'optics',
			'className',
		],
		emits: ['update:snapPoint', 'snapPointChange', 'openChangeComplete'],
	},
)

export default GlassBottomSheet
