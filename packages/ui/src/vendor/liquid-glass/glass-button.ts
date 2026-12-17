// Vue port of Liquid Glass UI by Bilal Abdullah Gürşen (MIT)
// https://github.com/bilalgursen/liquid-glass
import { Button } from '@ui-sdk/vue/button'
import { Comment, defineComponent, h, mergeProps, type PropType, type Slots, type VNodeChild } from 'vue'
import type { GlassTempo } from './engine'
import { GlassLayer, GlassSwap, type GlassMaterial } from './glass-layer'

export type GlassButtonSize = 'sm' | 'md' | 'lg' | 'xl'

export type GlassButtonProps = {
  /** Glass look. Default `clear`. */
  material?: GlassMaterial
  size?: GlassButtonSize
  /** An icon element (e.g. a Hugeicons icon). */
  icon?: VNodeChild
  iconPosition?: 'start' | 'end'
  /** Clear glass: how much tint covers the backdrop (0–1). */
  tint?: number
  /** Hold and drag: the button follows the pointer a little way, stretches along the pull and swings back when let go. Default `true`. */
  pull?: boolean
  /** Render the glass on the single child element (e.g. a router `<Link>`) instead of a `<button>`. */
  asChild?: boolean
  /** `quick`: a label or an icon that changes comes in over 250 ms instead of about 400 (Emil Kowalski's timings). Default: the page's tempo (`setGlassTempo`), else `default`. */
  tempo?: GlassTempo
  className?: string
} & Omit<InstanceType<typeof Button>['$props'], 'children' | 'className' | 'render'>

const sizes: Record<GlassButtonSize, string> = {
  sm: 'h-8 gap-1.5 px-4 text-[13px] [&_svg]:size-3.5',
  md: 'h-10 gap-2 px-5 text-sm [&_svg]:size-4',
  lg: 'h-12 gap-2 px-6 text-[15px] [&_svg]:size-[18px]',
  xl: 'h-16 gap-2.5 px-8 text-lg [&_svg]:size-5',
}

// The look before the glass draws (first paint, and the permanent look without WebGL2).
const fallback: Record<GlassMaterial, string> = {
  // Text follows the glass's own tone once it draws, so it reads on any backdrop.
  clear:
    'border border-black/10 bg-white/60 text-neutral-900 shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
  tinted: '',
}


export const GlassButton = defineComponent({
  name: 'GlassButton',
  inheritAttrs: false,
  props: {
    material: { type: String as PropType<GlassMaterial>, default: 'clear' },
    size: { type: String as PropType<GlassButtonSize>, default: 'md' },
    icon: null as unknown as PropType<VNodeChild>,
    iconPosition: { type: String as PropType<'start' | 'end'>, default: 'end' },
    tint: Number,
    pull: { type: Boolean, default: true },
    asChild: Boolean,
    tempo: String as PropType<GlassTempo>,
    className: { type: String, default: '' },
    type: { type: String as PropType<'button' | 'submit' | 'reset'>, default: 'button' },
    onClick: Function as PropType<GlassButtonProps['onClick']>,
    disabled: Boolean,
    focusableWhenDisabled: Boolean,
    pendingAnnouncement: String,
  },
  setup(props, { attrs, slots }) {
    return () => {
      const { material, size, tint, pull, asChild, iconPosition, tempo, type, className } = props
      const only = asChild ? slots.default?.().filter(node => node.type !== Comment) : undefined
      if (asChild && only?.length !== 1) throw new Error('GlassButton asChild requires a single child element.')
      const child = only?.[0]
      const own = `${child?.props?.class ?? ''} ${attrs.class ?? ''} ${className}`
      const corners = /(^|\s)!?rounded-/.test(own) ? '' : 'rounded-full'
      const classes = `inline-flex shrink-0 cursor-pointer items-center justify-center ${corners} font-semibold whitespace-nowrap select-none outline-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:opacity-40 [&_svg]:shrink-0 ${sizes[size]} ${fallback[material]}`
      const host = mergeProps({
        'data-glass-host': '', 'data-glass-tempo': tempo,
        class: `${classes} ${className}`,
        onClick: props.onClick, disabled: props.disabled,
      }, attrs)
      const content = (label: () => VNodeChild) => {
        const icon = slots.icon || props.icon != null ? h(GlassSwap, { key: 'icon' }, { default: () => slots.icon?.() ?? props.icon }) : null
        return [
          h(GlassLayer, { material, tint, pull }),
          iconPosition === 'start' ? icon : null,
          h(GlassSwap, { key: 'label' }, { default: label }),
          iconPosition === 'end' ? icon : null,
        ]
      }
      if (child) {
        const source = child.children
        const native = typeof child.type === 'string'
        const childSlots = !native && source && !Array.isArray(source) && typeof source === 'object' ? source as Slots : undefined
        const body = () => content(() => childSlots ? childSlots.default?.() : source as VNodeChild)
        if (!props.disabled) delete host.disabled
        return h(child.type as string, mergeProps(child.props ?? {}, host), native ? body() : { ...childSlots, default: body })
      }
      return h(Button, { ...host, type, focusableWhenDisabled: props.focusableWhenDisabled, pendingAnnouncement: props.pendingAnnouncement }, {
        default: () => content(() => slots.default?.()),
      })
    }
  },
})

export default GlassButton
