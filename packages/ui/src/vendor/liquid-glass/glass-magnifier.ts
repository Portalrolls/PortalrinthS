import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch, type HTMLAttributes, type PropType } from 'vue'
import { drawDom } from './dom-snapshot'
import { clamp, DESIGN_HEIGHT, getGlassEngine, stepSpring, surfaceColorOf, type GlassView } from './engine'
import { useGlassStyles } from './glass-layer'

type Point = { x: number; y: number }

export type GlassMagnifierProps = {
  /** Central magnification, from 1 to 8. */
  zoom?: number
  /** Diameter in CSS pixels. The lens shrinks to fit the content. */
  size?: number
  /** Keep the lens here when idle. Fractions from the top left, e.g. { x: .5, y: .5 }. */
  rest?: Point
  /** Refresh moving content, such as video, while the lens is visible. */
  live?: boolean
  disabled?: boolean
  className?: string
} & HTMLAttributes

const spring = { omega: 38, zeta: 0.88 }
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback
const css = `
[data-magnifier-lens] {
  position:absolute; top:0; left:0; z-index:1; pointer-events:none;
  overflow:hidden; border-radius:50%;
  filter:drop-shadow(0 2px 3px #1015283d) drop-shadow(0 9px 12px #10152826);
}
[data-magnifier-lens]:not([data-glass-ready])::after {
  content:""; position:absolute; inset:0; border-radius:inherit;
  box-shadow:inset 0 0 0 2px #ffffffb0, inset 0 0 12px #29354a5e;
}
[data-glass-magnifier]:focus-visible { outline:2px solid currentColor; outline-offset:3px }
`

export const GlassMagnifier = defineComponent({
  name: 'GlassMagnifier',
  props: {
    zoom: { type: Number, default: 2 },
    size: { type: Number, default: 144 },
    rest: Object as PropType<Point>,
    live: Boolean,
    disabled: Boolean,
    className: String,
  },
  setup(props, { slots }) {
    useGlassStyles('glass-magnifier', css)
    const root = ref<HTMLDivElement>()
    const canvas = ref<HTMLCanvasElement>()
    let dispose: (() => void) | undefined

    onMounted(() => {
      const area = root.value!
      const pane = canvas.value!
      const lens = pane.parentElement!
      const ctx = pane.getContext('2d')
      if (!ctx) return

      let engine = getGlassEngine()
      const reduced = matchMedia('(prefers-reduced-motion: reduce)')
      const x = { x: 0, v: 0 }, y = { x: 0, v: 0 }
      let goal: Point | undefined
      let pointer: number | undefined
      let mouse: Point | undefined
      let lift = 0
      let onScreen = false
      let size = 0
      let width = 0
      let height = 0
      let version = 0
      let raf = 0
      let last = 0
      let alive = true

      // Both paths paint the real slot once. Rasterize small type and vectors at the
      // enlarged scale, leaving the final optical zoom and curved rim to the shader.
      const paint = (back: CanvasRenderingContext2D) => {
        const box = area.getBoundingClientRect()
        const zoom = clamp(finite(props.zoom, 2), 1, 8)
        const radius = size / 2
        const scale = zoom / (engine ? Math.min(zoom, 1.1) : 1)
        // Leave enough room inside the rim to read a mark right in a corner.
        const inset = radius * .55 / zoom
        const left = box.left + area.clientLeft + clamp(x.x, inset, width - inset)
        const top = box.top + area.clientTop + clamp(y.x, inset, height - inset)
        const reach = radius / scale
        back.save()
        back.fillStyle = surfaceColorOf(area.parentElement)
        back.fillRect(0, 0, size, size)
        back.translate(radius, radius)
        back.scale(scale, scale)
        drawDom(back, area, {
          origin: { left, top },
          region: { left: left - reach, top: top - reach, right: left + reach, bottom: top + reach },
          skip: el => el === lens || el.hasAttribute('data-glass-skip'),
          cacheKey: document.documentElement.className + '|' + version,
          onStale: repaint,
        })
        back.restore()
      }

      const view: GlassView = {
        canvas: pane, ctx, dirty: true, visible: false, choices: false,
        step(dt, still) {
          if (!view.visible || !goal) return false
          if (still) {
            x.x = goal.x
            y.x = goal.y
            x.v = y.v = 0
          }
          const dx = stepSpring(x, goal.x, spring, dt)
          const dy = stepSpring(y, goal.y, spring, dt)
          return dx || dy || props.live
        },
        lens() {
          // Only the physical rim stops at the edge. The focal point keeps travelling
          // to the very last pixel, including the corners and the spot under a finger.
          const r = size / 2
          const left = clamp(x.x - r, 0, width - size)
          const top = clamp(y.x - r - lift, 0, height - size)
          lens.style.transform = `translate3d(${Math.round(left)}px,${Math.round(top)}px,0)`
          const box = area.getBoundingClientRect()
          return {
            left: 0, top: 0, width: size, height: size, unit: size / DESIGN_HEIGHT,
            cx: r, cy: r, hx: r, hy: r, radius: r, bodyX: 0,
            screenX: box.left + area.clientLeft + left + r, screenY: box.top + area.clientTop + top + r,
            bevel: 24, shadow: 0, shadowSoftness: 0, shadowOffset: 0, strength: 1,
            color: [1, 1, 1], surface: [1, 1, 1], edgeClear: 0, cursorLight: true, pointerLight: false,
            border: [1, 1, 1], borderWidth: 1.2, borderAlpha: .55,
            outline: { color: [0, 0, 0], width: .6, alpha: .3 },
            tune: { reflection: .35, rim: 1.4 },
            refraction: {
              paint, refract: 0, magnify: 0, dispersion: 0, blurCenter: 0, blurEdge: 0, frost: 0,
              bezel: { zoom: clamp(finite(props.zoom, 2), 1, 1.1), depth: r * .25, bend: r * .21, split: .17, shine: 1 },
            },
          }
        },
        drawn() { if (!lens.hasAttribute('data-glass-ready')) lens.dataset.glassReady = '' },
        lost() {
          delete lens.dataset.glassReady
          engine = null
          repaint()
        },
      }

      // The same canvas remains a working 2D magnifier after context loss.
      function fallback(now: number) {
        raf = 0
        if (!view.visible) return
        const moving = view.step(last ? Math.min((now - last) / 1000, .05) : 1 / 60, reduced.matches)
        last = moving ? now : 0
        view.lens(false)
        const pixels = Math.round(size * Math.min(devicePixelRatio || 1, 2))
        if (pane.width !== pixels || pane.height !== pixels) pane.width = pane.height = pixels
        view.ctx.setTransform(pixels / size, 0, 0, pixels / size, 0, 0)
        view.ctx.clearRect(0, 0, size, size)
        paint(view.ctx)
        if (moving) repaint()
      }
      function repaint() {
        if (!alive || !view.visible) return
        view.repaint = true
        if (engine) engine.wake()
        else if (!raf) raf = requestAnimationFrame(fallback)
      }
      function move(next?: Point) {
        goal = next
        const visible = !!goal && onScreen && !props.disabled && size > 1
        if (visible && !view.visible && goal) {
          x.x = goal.x
          y.x = goal.y
          x.v = y.v = 0
        }
        view.visible = visible
        if (lens.hidden === visible) lens.hidden = !visible
        repaint()
      }
      function release() {
        mouse = undefined
        pointer = undefined
        lift = 0
        move(props.rest && { x: clamp(finite(props.rest.x, .5)) * width, y: clamp(finite(props.rest.y, .5)) * height })
      }
      function measure() {
        width = area.clientWidth
        height = area.clientHeight
        size = Math.min(width, height, Math.round(clamp(finite(props.size, 144), 24, 512)))
        lens.style.width = lens.style.height = size + 'px'
        release()
      }
      function follow(e: PointerEvent) {
        if (props.disabled || !e.isPrimary) return
        if (e.pointerType !== 'mouse' && e.type !== 'pointerdown' && pointer !== e.pointerId) return
        const box = area.getBoundingClientRect()
        pointer = e.pointerId
        mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : undefined
        lift = e.pointerType === 'touch' ? size / 2 + 16 : 0
        move({
          x: clamp(e.clientX - box.left - area.clientLeft, 0, width),
          y: clamp(e.clientY - box.top - area.clientTop, 0, height),
        })
      }
      function end(e: PointerEvent) {
        if (pointer !== e.pointerId || (e.type === 'pointerup' && e.pointerType === 'mouse')) return
        release()
      }
      function scroll(e: Event) {
        if (e.target instanceof Element && area.contains(e.target)) repaint()
        if (!mouse) return
        const box = area.getBoundingClientRect()
        if (mouse.x < box.left || mouse.x > box.right || mouse.y < box.top || mouse.y > box.bottom) release()
        else move({ x: mouse.x - box.left - area.clientLeft, y: mouse.y - box.top - area.clientTop })
      }
      function key(e: KeyboardEvent) {
        if (props.disabled || e.target !== area || e.altKey || e.ctrlKey || e.metaKey) return
        const center = { x: width / 2, y: height / 2 }
        const point = { ...(goal ?? center) }
        const by = e.shiftKey ? 36 : 12
        switch (e.key) {
          case 'ArrowLeft': point.x -= by; break
          case 'ArrowRight': point.x += by; break
          case 'ArrowUp': point.y -= by; break
          case 'ArrowDown': point.y += by; break
          case 'Home': Object.assign(point, center); break
          case 'Escape': case 'Enter': case ' ': break
          default: return
        }
        e.preventDefault()
        mouse = undefined
        pointer = undefined
        lift = 0
        if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && goal)) move()
        else move({ x: clamp(point.x, 0, width), y: clamp(point.y, 0, height) })
      }

      const controller = new AbortController()
      const { signal } = controller
      const events = { signal, passive: true }
      for (const event of ['pointerenter', 'pointermove', 'pointerdown'] as const) area.addEventListener(event, follow, events)
      for (const event of ['pointerleave', 'pointerup', 'pointercancel'] as const) area.addEventListener(event, end, events)
      area.addEventListener('keydown', key, { signal })
      area.addEventListener('focus', () => {
        if (area.matches(':focus-visible') && !goal) move({ x: width / 2, y: height / 2 })
      }, events)
      area.addEventListener('blur', release, events)
      window.addEventListener('scroll', scroll, { ...events, capture: true })
      window.addEventListener('blur', release, events)
      document.fonts?.addEventListener('loadingdone', repaint, events)
      const ro = new ResizeObserver(measure)
      ro.observe(area)
      const io = new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting
        move(goal)
      })
      io.observe(area)
      const mo = new MutationObserver(records => {
        if (!records.some(record => !lens.contains(record.target))) return
        version++
        repaint()
      })
      mo.observe(area, { childList: true, attributes: true, characterData: true, subtree: true })
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
      watch(() => [props.size, props.disabled, props.rest?.x, props.rest?.y], measure, { flush: 'post' })
      watch(() => [props.zoom, props.live], repaint, { flush: 'post' })
      engine?.add(view)
      measure()

      dispose = () => {
        alive = false
        controller.abort()
        ro.disconnect()
        io.disconnect()
        mo.disconnect()
        engine?.remove(view)
        cancelAnimationFrame(raf)
      }
    })
    onBeforeUnmount(() => dispose?.())

    return () => h('div', {
      ref: root, class: props.className, 'data-glass-magnifier': '',
      role: 'group', tabindex: props.disabled ? undefined : 0,
      'aria-label': 'Magnifier',
      'aria-keyshortcuts': props.disabled ? undefined : 'ArrowUp ArrowDown ArrowLeft ArrowRight Home Escape Enter Space',
      style: { position: 'relative', isolation: 'isolate', touchAction: props.disabled ? undefined : 'pan-y pinch-zoom' },
    }, [
      slots.default?.(),
      h('div', { 'data-glass-host': '', 'data-magnifier-lens': '', 'aria-hidden': true, hidden: true }, [
        h('canvas', { ref: canvas, width: 0, height: 0, 'aria-hidden': true, style: { display: 'block', width: '100%', height: '100%' } }),
      ]),
    ])
  },
})

export default GlassMagnifier
