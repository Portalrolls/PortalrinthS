import { onBeforeUnmount, ref } from 'vue'
import { clamp, getGlassEngine, stepSpring, type Spring } from './engine'

export type ToolbarPoint = {
  x: number; y: number; minX: number; maxX: number; minY: number; maxY: number
  originX: number; up: boolean; lift: number
}

const appear = { omega: 32, zeta: 0.72 }
const disappear = { omega: 39, zeta: 0.86 }
const glide = { omega: 26, zeta: 0.82 }
const follow = { omega: 40, zeta: 0.79 }

const spring = (): Spring => ({ x: 0, v: 0 })
const reset = (s: Spring, value = 0) => { s.x = value; s.v = 0 }

// The anchor, reveal and action lens ride one frame clock, before GlassLayer
// reads its bounds. Retargeting changes only the goals, preserving velocity.
export function useToolbarMotion() {
  const bar = ref<HTMLElement>()
  const row = ref<HTMLElement>()
  const lens = ref<HTMLElement>()
  const reduced = ref(false)
  const closing = ref(false)
  const lit = ref(false)
  const x = spring(), y = spring(), reveal = spring()
  const center = spring(), width = spring(), glow = spring(), pressure = spring()
  let point: ToolbarPoint | undefined
  let highlight: { center: number; width: number } | undefined
  let pressed = false
  let stop: (() => void) | undefined

  function paint() {
    const el = bar.value
    if (!point || !el) return
    const remaining = 1 - reveal.x
    const direction = point.up ? 1 : -1
    const stretch = clamp(Math.abs(x.v) / 24000, 0, 0.04)
    el.style.left = clamp(x.x, point.minX, point.maxX) + 'px'
    el.style.top = clamp(y.x + direction * point.lift * remaining, point.minY, point.maxY) + 'px'
    el.style.transformOrigin = point.originX + 'px ' + (point.up ? 'bottom' : 'top')
    const push = reduced.value ? 0 : pressure.x
    el.style.scale = remaining || stretch || push
      ? (1 - remaining * 0.34 + stretch + push * 0.012) + ' ' + (1 - remaining * 0.58 - stretch * 0.6 - push * 0.028)
      : ''
    el.style.opacity = remaining > 0.03 ? String(clamp(reveal.x * 1.36)) : ''
    el.style.filter = remaining > 0.28 ? 'blur(' + (remaining - 0.28) * 2 + 'px)' : ''
    el.dataset.motion = closing.value ? 'closing' : remaining ? 'opening' : x.x === point.x && y.x === point.y ? 'open' : 'moving'
    el.dispatchEvent(new Event('glass-measure'))
    if (!lens.value) return
    const glass = lens.value
    const size = width.x + clamp(Math.abs(center.v) / 120, 0, 10)
    glass.style.left = center.x - size / 2 + 'px'
    glass.style.width = size + 'px'
    glass.style.opacity = String(clamp(glow.x))
    glass.style.scale = reduced.value ? '' : String(0.82 + glow.x * 0.18 - push * 0.065)
    if (lit.value) glass.dispatchEvent(new Event('glass-measure'))
  }

  function finish() {
    point = undefined
    highlight = undefined
    pressed = lit.value = closing.value = false
    reset(reveal)
    reset(glow)
    reset(pressure)
  }

  function step(dt: number) {
    if (!point || !bar.value) return false
    const move = (s: Spring, goal: number, cfg: typeof glide) => {
      if (reduced.value) { reset(s, goal); return false }
      return stepSpring(s, goal, cfg, dt)
    }
    const opening = move(reveal, closing.value ? 0 : 1, closing.value ? disappear : appear)
    if (closing.value && reveal.x < 0.035) {
      finish()
      return false
    }
    const slide = move(x, point.x, glide)
    const rise = move(y, point.y, glide)
    const across = highlight && move(center, highlight.center, pressed ? follow : glide)
    const resize = highlight && move(width, highlight.width, follow)
    const brightness = move(glow, highlight ? 1 : 0, follow)
    const squeeze = move(pressure, pressed ? 1 : 0, follow)
    if (!highlight && !brightness) lit.value = false
    paint()
    return opening || slide || rise || !!across || !!resize || brightness || squeeze
  }

  function wake() {
    if (reduced.value) {
      stop?.()
      stop = undefined
      step(0)
      return
    }
    if (stop) return
    const advance = (dt: number) => {
      const more = step(dt)
      if (!more) stop = undefined
      return more
    }
    const engine = getGlassEngine()
    if (engine) stop = engine.drive(advance)
    else {
      let last = performance.now()
      const tick = (now: number) => {
        if (advance(Math.min((now - last) / 1000, 0.05))) frame = requestAnimationFrame(tick)
        last = now
      }
      let frame = requestAnimationFrame(tick)
      stop = () => cancelAnimationFrame(frame)
    }
  }
  onBeforeUnmount(() => stop?.())

  function position(next: ToolbarPoint, scroll: boolean) {
    const previous = point
    closing.value = false
    if (!previous || (scroll && (previous.x !== next.x || previous.y !== next.y))) {
      reset(x, next.x)
      reset(y, next.y)
    }
    point = next
    paint()
    if (!previous || reveal.x !== 1 || x.x !== next.x || y.x !== next.y || reduced.value) wake()
  }

  function dismiss() {
    if (!point || reduced.value || bar.value?.style.visibility === 'hidden') {
      stop?.()
      stop = undefined
      finish()
    } else {
      closing.value = true
      wake()
    }
  }

  function light(item?: HTMLElement, down = false, pointer?: number) {
    const strip = row.value
    if (!strip || !point) return
    pressed = down
    if (item) {
      const box = item.getBoundingClientRect()
      const widthPx = item.offsetWidth
      const offset = pointer === undefined ? 0 : clamp((pointer - box.left) / box.width - 0.5, -0.5, 0.5) * 8
      const mid = item.offsetLeft - strip.scrollLeft + widthPx / 2 + offset
      highlight = { center: mid, width: widthPx - 2 }
      if (!lit.value) {
        reset(center, mid)
        reset(width, highlight.width)
        lit.value = true
      }
    } else highlight = undefined
    wake()
  }

  return { bar, row, lens, closing, reduced, lit, position, dismiss, light }
}
