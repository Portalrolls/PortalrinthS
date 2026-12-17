// Vue port of Liquid Glass UI by Bilal Abdullah Gürşen (MIT)
// https://github.com/bilalgursen/liquid-glass
import { Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator } from '@ui-sdk/vue/toolbar'
import {
  Comment, Fragment, cloneVNode, computed, defineComponent, h, inject, mergeProps, onBeforeUnmount, provide, ref,
  type ButtonHTMLAttributes, type ComputedRef, type HTMLAttributes, type InjectionKey, type PropType, type VNode,
} from 'vue'
import type { GlassTempo } from './engine'
import { GLASS_REVEAL, GlassLayer, GlassReveal, GlassSwap, followGlass, type GlassMaterial } from './glass-layer'
import { GlassPopupAnchor, GlassPopupContext } from './glass-popup'

export type GlassButtonGroupSize = 'sm' | 'md' | 'lg'
export type GlassButtonGroupOrientation = 'horizontal' | 'vertical'

export type GlassButtonGroupProps = {
  /** Side by side (default) or stacked. */
  orientation?: GlassButtonGroupOrientation
  /** Height of a horizontal group: 32, 40 or 48 px. Its items follow. */
  size?: GlassButtonGroupSize
  /** Glass look. Default `tinted`: white, or the colour of your own `bg-*` class. `clear` bends the page behind it. */
  material?: GlassMaterial
  /** Clear glass: how much tint covers the backdrop (0–1). */
  tint?: number
  /** Stops every item from being used. They stay reachable with the arrow keys, so the group keeps its tab stop. */
  disabled?: boolean
  /** Whether the arrow keys wrap from the last item to the first (default true). Set on the outermost group. */
  loop?: boolean
  /** `quick`: a label or an icon that changes comes in over 250 ms instead of about 400 (Emil Kowalski's timings). Default: the page's tempo (`setGlassTempo`), else `default`. Set on the outermost group. */
  tempo?: GlassTempo
  className?: string
} & Omit<HTMLAttributes, 'children' | 'className'>

export type GlassButtonGroupItemProps = {
  /** Render the item on the single child element (a router `<Link>`, a menu trigger) instead of a `<button>`. */
  asChild?: boolean
  /**
   * The item's word, for an item that is an icon: under the pointer or with the keyboard's focus
   * on it the word comes in beside the icon, and goes again after; under a finger it stays a
   * moment. It is the item's `aria-label` too, unless you give one. `--glass-open: 1` on the
   * item keeps the word shown: `className="sm:[--glass-open:1]"` is a label where there is room
   * and an icon that shows its word where there is not. Not with `asChild`.
   */
  reveal?: string
  className?: string
} & Omit<ButtonHTMLAttributes, 'children' | 'className'>

type Group = { size: GlassButtonGroupSize; vertical: boolean }


const GroupContext: InjectionKey<ComputedRef<Group>> = Symbol('GlassButtonGroup')

function hasNestedGroup(nodes: VNode[]): boolean {
  return nodes.some(node => node.type === GlassButtonGroup ||
    (node.type === Fragment && Array.isArray(node.children) && hasNestedGroup(node.children as VNode[])))
}

// The body: its padding, and its corners when stacked (an item's half height plus the padding,
// so the items sit concentric in the corners). Side by side it is a pill.
const bodies: Record<GlassButtonGroupSize, { pad: string; stacked: string }> = {
  sm: { pad: 'p-0.5', stacked: 'rounded-[16px]' },
  md: { pad: 'p-1', stacked: 'rounded-[20px]' },
  lg: { pad: 'p-1', stacked: 'rounded-[24px]' },
}

// A separator in a row is half an item tall. (A share of the row's height would be none at all:
// the row has no height of its own to take a share of.)
const rules: Record<GlassButtonGroupSize, string> = { sm: 'h-3.5', md: 'h-4', lg: 'h-5' }

const items: Record<GlassButtonGroupSize, string> = {
  sm: 'h-7 min-w-7 gap-1.5 px-3 text-[13px] [&_svg]:size-3.5',
  md: 'h-8 min-w-8 gap-2 px-3.5 text-sm [&_svg]:size-4',
  lg: 'h-10 min-w-10 gap-2 px-4.5 text-[15px] [&_svg]:size-[18px]',
}

// An item's padding at each end (px), as `items` has it: an item with `reveal` goes between none and this.
const pads: Record<GlassButtonGroupSize, number> = { sm: 12, md: 14, lg: 18 }
/** The space between an item's icon and its word (px), as `items` has it. */
const gaps: Record<GlassButtonGroupSize, number> = { sm: 6, md: 8, lg: 8 }
/** How long a word a finger brought stays after the finger has lifted (ms). */
const TOUCH_HOLD = 1200

// The glass sizes its shadow by its height. A stack is several items tall: bring the shadow
// back to about one item's.
const STACKED = { shadowOffset: 0.35, shadowSoftness: 0.35 }

// Tinted glass with no `bg-*` class of your own is white, in light and dark.
const WHITE = 'bg-white text-neutral-900'

// The look before the glass draws (first paint, and the permanent look without WebGL2).
const fallback: Record<GlassMaterial, string> = {
  // Text follows the glass's own tone once it draws, so it reads on any backdrop.
  clear:
    'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}


export const GlassButtonGroup = defineComponent({
  name: 'GlassButtonGroup',
  inheritAttrs: false,
  props: {
    size: { type: String as PropType<GlassButtonGroupSize>, default: 'md' },
    orientation: { type: String as PropType<GlassButtonGroupOrientation>, default: 'horizontal' },
    material: { type: String as PropType<GlassMaterial>, default: 'tinted' },
    tint: Number,
    disabled: Boolean,
    loop: { type: Boolean, default: true },
    tempo: String as PropType<GlassTempo>,
    className: { type: String, default: '' },
  },
  setup(props, { attrs, slots }) {
    const nested = inject(GroupContext, null)
    const popup = inject(GlassPopupContext, null)
    provide(GroupContext, computed(() => ({ size: props.size, vertical: props.orientation === 'vertical' })))
    return () => {
      const { size, orientation, material, tint, disabled, loop, tempo } = props
      const vertical = orientation === 'vertical'
      const className = `${attrs.class ?? ''} ${props.className}`
      const white = material === 'tinted' && !/(^|\s)!?bg-/.test(className) ? WHITE : ''
      const corners = /(^|\s)!?rounded-/.test(className) ? '' : vertical ? bodies[size].stacked : 'rounded-full'
      const children = slots.default?.() ?? []
      const separate = hasNestedGroup(children)
      const frame = {
        ...attrs, disabled,
        'data-glass-host': separate ? undefined : '',
        'data-glass-tempo': tempo,
        'data-glass-fill': !separate && popup && material === 'tinted' ? '' : undefined,
        class: separate ? `inline-flex shrink-0 gap-2 ${vertical ? 'flex-col items-stretch' : 'items-center'} ${className}` : `inline-flex shrink-0 ${vertical ? 'flex-col items-stretch' : 'items-center'} ${corners} ${bodies[size].pad} font-semibold whitespace-nowrap select-none ${fallback[material]} ${white} ${className}`,
      }
      const body = () => separate ? children : [
        popup ? h(GlassPopupAnchor, { popup }) : h(GlassLayer, { material, tint, optics: vertical ? STACKED : undefined }),
        ...children,
      ]
      return nested ? h(ToolbarGroup, frame, body) : h(Toolbar, { ...frame, orientation, loop }, body)
    }
  },
})

/** Toolbar items share the group's glass. An icon can reveal its word under a pointer or on keyboard focus. */
export const GlassButtonGroupItem = defineComponent({
  name: 'GlassButtonGroupItem',
  inheritAttrs: false,
  props: {
    asChild: Boolean,
    reveal: String,
    className: { type: String, default: '' },
    type: { type: String as PropType<ButtonHTMLAttributes['type']>, default: 'button' },
  },
  setup(props, { attrs, slots }) {
    const group = inject(GroupContext, null)
    const open = ref(false)
    let closing = 0
    onBeforeUnmount(() => clearTimeout(closing))
    const turn = (event: Event, next: boolean, after = 0) => {
      clearTimeout(closing)
      const el = event.currentTarget as Element
      const go = () => {
        open.value = next
        followGlass(el.closest('[role="toolbar"]') ?? el.closest('[data-glass-host]') ?? el)
      }
      if (after) closing = window.setTimeout(go, after)
      else go()
    }
    return () => {
      const { reveal, asChild, className, type } = props
      const size = group?.value.size ?? 'md'
      const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full ${items[size]} outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40 [&_svg]:shrink-0`
      const opening = reveal !== undefined && !asChild
      const shape = opening ? `transition-[padding] ${GLASS_REVEAL}` : ''
      const reach = mergeProps({ class: `${classes} ${shape} ${className}` }, attrs, opening ? {
        'aria-label': attrs['aria-label'] ?? reveal,
        style: {
          '--glass-gap': `${gaps[size]}px`,
          paddingInline: `calc(${pads[size]}px * max(var(--glass-open, 0), ${open.value ? 1 : 0}))`,
        },
        onPointerenter: (e: PointerEvent) => turn(e, true),
        onPointerleave: (e: PointerEvent) => turn(e, false, e.pointerType === 'touch' ? TOUCH_HOLD : 0),
        onFocus: (e: FocusEvent) => { if ((e.currentTarget as Element).matches(':focus-visible')) turn(e, true) },
        onBlur: (e: FocusEvent) => turn(e, false),
      } : {})
      if (asChild) {
        const nodes = slots.default?.().filter(node => node.type !== Comment)
        if (nodes?.length !== 1) throw new Error('GlassButtonGroupItem asChild requires a single child element.')
        return group ? h(ToolbarButton, reach, {
          render: ({ props }: { props: Record<string, unknown> }) => cloneVNode(nodes[0], props, true),
        }) : cloneVNode(nodes[0], reach)
      }
      const face = () => opening
        ? h(GlassReveal, { word: reveal, shown: open.value, keep: true }, slots)
        : h(GlassSwap, null, slots)
      return group ? h(ToolbarButton, { ...reach, type }, face) : h('button', { ...reach, type }, [face()])
    }
  },
})

export const GlassButtonGroupSeparator = defineComponent({
  name: 'GlassButtonGroupSeparator',
  props: { className: { type: String, default: '' } },
  setup(props) {
    const group = inject(GroupContext, null)
    return () => {
      const { size, vertical } = group?.value ?? { size: 'md', vertical: false }
      const line: HTMLAttributes = {
        role: 'separator',
        'aria-orientation': vertical ? 'horizontal' : 'vertical',
        class: `shrink-0 bg-current opacity-20 ${vertical ? 'mx-2.5 my-0.5 h-px' : `mx-0.5 ${rules[size]} w-px`} ${props.className}`,
      }
      return group ? h(ToolbarSeparator, { ...line }, {
        render: ({ props }: { props: Record<string, unknown> }) => h('span', props),
      }) : h('span', line)
    }
  },
})

export const GlassButtonGroupText = defineComponent({
  name: 'GlassButtonGroupText',
  props: { className: { type: String, default: '' } },
  setup(props, { slots }) {
    const group = inject(GroupContext, null)
    return () => h('span', {
      class: `inline-flex shrink-0 items-center justify-center ${items[group?.value.size ?? 'md']} font-medium opacity-70 ${props.className}`,
    }, slots.default?.())
  },
})

export default GlassButtonGroup
