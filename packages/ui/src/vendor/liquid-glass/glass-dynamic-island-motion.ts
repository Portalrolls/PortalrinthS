import { ref, watchPostEffect } from 'vue'
import { getGlassEngine, stepSpring } from './engine'

// Response is a period in seconds. Width and height share time, not velocity.
// A reversal keeps both velocities, including on the two legs of a collapse.
const tune = (response: number, zeta: number) => ({ omega: 2 * Math.PI / response, zeta })
const rest = tune(.432, 1.019)
const arrive = tune(.483, .62)
const openX = tune(.517, .824)
const openY = tune(.497, .825)
const held = tune(.387, .792)
const shrink = tune(.479, .894)
const closeY = tune(.453, .928)
const rebound = tune(.46, .555)
const dismiss = tune(.442, .97)
const split = tune(.505, .815)
const compactHeight = 36.85
const restingWidth = 94.85
const compactWidth = 150.18
const px = (n: number) => n.toFixed(2) + 'px'
const axis = () => ({ x: 0, v: 0 })

/** Size the real host on the engine's frame, before the layer samples it.
 * Its content measures at the destination size throughout, even while tucked away. */
export function useIslandShape() {
  const host = ref<HTMLElement>()
  const body = ref<HTMLElement>()
  let fromHold = false
  watchPostEffect(cleanup => {
    const el = host.value
    const content = body.value
    if (!el || !content) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const engine = getGlassEngine()
    const width = axis(), height = axis(), radius = axis(), reveal = axis(), offset = axis()
    let w = 0, h = 0, r = 0, shift = 0
    let mode = '', expanded = false, companion = false
    let xSpring = rest, ySpring = rest
    let time = 0, waist = 0, swapping = false
    let stop: (() => void) | undefined
    let frame = 0, last = 0
    const paint = () => {
      const progress = Math.min(1, Math.max(0, reveal.x))
      const fade = Math.min(1, Math.max(0, (progress - 0.16) / 0.78))
      const style = el.style
      style.setProperty('--island-width', px(width.x))
      style.setProperty('--island-height', px(height.x))
      style.setProperty('--island-radius', px(radius.x))
      style.setProperty('--island-grow', String(progress))
      style.setProperty('--island-opacity', String(fade))
      style.setProperty('--island-offset', px(-offset.x))
      el.dispatchEvent(new Event('glass-measure'))
    }
    const advance = (dt: number) => {
      time += dt
      const closing = time < waist
      // Briefly narrow beyond the compact destination. Retarget the running
      // spring instead of chaining transitions or using a delayed callback.
      const x = stepSpring(width, closing ? restingWidth : w, closing ? shrink : xSpring, dt)
      const y = stepSpring(height, swapping && closing ? compactHeight : h, swapping && closing ? shrink : ySpring, dt)
      const c = stepSpring(radius, swapping && closing ? compactHeight / 2 : r, ySpring, dt)
      const p = stepSpring(reveal, expanded ? 1 : 0, ySpring, dt)
      const s = stepSpring(offset, companion && time < .215 ? 0 : shift, split, dt)
      paint()
      const moving = x || y || c || p || s || closing || (companion && time < .215)
      if (!moving) stop = undefined
      return moving
    }
    const tick = (now: number) => {
      if (advance(Math.min(.05, (now - last) / 1000))) frame = requestAnimationFrame(tick)
      last = now
    }
    const measure = () => {
      const layout = content.querySelector<HTMLElement>('[data-island-activity]:not([data-island-exit]) > [data-island-layout]')
      if (!layout?.offsetWidth) return
      const next = el.dataset.glassIsland!
      const idle = next === 'idle'
      const open = el.dataset.expanded === 'true'
      const paired = el.hasAttribute('data-companion')
      const changed = mode !== next
      const size = open ? layout.offsetWidth : idle ? restingWidth : paired ? 156.85 : compactWidth
      const tall = open ? layout.offsetHeight : compactHeight
      if (!changed && open === expanded && paired === companion && w === size && h === tall && !(stop && motion.matches)) return
      const first = !mode
      const collapse = expanded && !open && !idle && !changed
      swapping = changed && mode !== 'idle' && !idle && expanded && open
      xSpring = idle ? dismiss : open ? (fromHold ? held : openX) : collapse ? rebound : paired ? split : arrive
      ySpring = open ? (fromHold ? held : openY) : idle ? rest : closeY
      fromHold = false
      time = 0
      waist = collapse ? .305 : swapping ? .115 : 0
      w = size
      h = tall
      r = Math.min(open ? 47.9 : compactHeight / 2, h / 2)
      shift = paired ? 35 : 0
      mode = next
      expanded = open
      companion = paired
      if (first || motion.matches) {
        stop?.()
        stop = undefined
        width.x = w
        height.x = h
        radius.x = r
        reveal.x = open ? 1 : 0
        offset.x = shift
        width.v = height.v = radius.v = reveal.v = offset.v = 0
        paint()
      } else if (!stop) {
        if (engine) stop = engine.drive(advance)
        else {
          last = performance.now()
          frame = requestAnimationFrame(tick)
          stop = () => cancelAnimationFrame(frame)
        }
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    const changes = new MutationObserver(measure)
    changes.observe(el, { attributes: true, attributeFilter: ['data-expanded', 'data-glass-island', 'data-companion'] })
    motion.addEventListener('change', measure)
    cleanup(() => {
      stop?.()
      observer.disconnect()
      changes.disconnect()
      motion.removeEventListener('change', measure)
    })
  })
  return { host, body, hold: () => { fromHold = true } }
}
