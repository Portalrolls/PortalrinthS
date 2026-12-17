import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { drawDom } from './dom-snapshot'
import { DESIGN_HEIGHT, clamp, getGlassEngine, rgbCss, smooth, stepSpring, surfaceColorOf, type GlassView, type Rgb } from './engine'

// The button stays in the tab order at its original position. Its icon, the
// glass below it and the list all ride the same spring, without rendering the
// consumer's slot on each frame. Keep room for the entire pull in one canvas.
const pad = 16
const radius = 22
const centre = pad + radius
const width = centre * 2
const height = width + 92

export function useRefreshDrop(props: { tint: number; blur: number; backdrop?: string }) {
  const root = ref<HTMLElement>()
  const canvas = ref<HTMLCanvasElement>()
  const distance = { x: 0, v: 0 }
  const join = { x: 0, v: 0 }
  let target = 0
  let progress = 0
  let stop: (() => void) | undefined
  let dirty = () => {}
  let reduced: MediaQueryList

  function paint() {
    const style = root.value!.style
    style.setProperty('--glass-pull-y', distance.x.toFixed(2) + 'px')
    style.setProperty('--glass-pull-join', String(clamp(join.x)))
    style.setProperty('--glass-pull-progress', String(clamp(progress)))
    dirty()
  }

  function snap() {
    stop?.()
    stop = undefined
    distance.x = reduced.matches ? 0 : target
    join.x = progress && !reduced.matches ? smooth(0, 24, distance.x) : 0
    distance.v = join.v = 0
    paint()
  }

  function pull(ratio: number) {
    progress = ratio
    // Direct travel to the threshold, then increasing resistance.
    target = ratio <= 1 ? 64 * ratio : 64 + 24 * (1 - Math.exp((1 - ratio) * 2))
    snap()
  }

  function release(pending: boolean) {
    progress = 0
    target = pending ? 12 : 0
    if (reduced.matches) return snap()
    if (stop) return
    const step = (dt: number) => {
      // The neck breaks before the heavier lower droplet comes to rest.
      const attached = stepSpring(join, 0, { omega: 48, zeta: 0.84 }, dt)
      const moving = stepSpring(distance, target, { omega: 24, zeta: 0.65 }, dt)
      paint()
      if (!attached && !moving) stop = undefined
      return attached || moving
    }
    const engine = getGlassEngine()
    if (engine) stop = engine.drive(step)
    else {
      let last = performance.now()
      let frame = requestAnimationFrame(tick)
      function tick(now: number) {
        if (step(clamp((now - last) / 1000, 0, 1 / 30))) frame = requestAnimationFrame(tick)
        last = now
      }
      stop = () => cancelAnimationFrame(frame)
    }
  }

  let dispose: (() => void) | undefined
  onMounted(() => {
    reduced = matchMedia('(prefers-reduced-motion: reduce)')
    reduced.addEventListener('change', snap)
    const scope = root.value!
    const layer = canvas.value!
    const button = layer.parentElement!
    const ctx = layer.getContext('2d')
    const engine = getGlassEngine()
    if (!engine || !ctx) return
    dirty = () => {
      view.dirty = true
      engine.wake()
    }
    const view: GlassView = {
      canvas: layer, ctx, visible: false, dirty: true,
      step: () => false,
      lens() {
        const rect = button.getBoundingClientRect()
        const origin = { left: rect.left - pad, top: rect.top - pad }
        const region = { ...origin, right: origin.left + width, bottom: origin.top + height }
        const [r, g, b] = engine.resolveColor(surfaceColorOf(scope))
        const surface: Rgb = [r, g, b]
        const y = distance.x
        const bond = clamp(join.x)
        const neck = (10 - 7 * clamp(y / 82)) * bond
        const anchor = (18 - 8 * clamp(y / 74)) * bond
        const squash = clamp(-distance.v / 520, -1, 1) * .085
        return {
          left: -pad, top: -pad, width, height, unit: 44 / DESIGN_HEIGHT,
          cx: centre, cy: centre + y, hx: radius * (1 + squash), hy: radius * (1 - squash),
          radius: 999, bodyX: 0,
          // A smooth union of a moving lens, a bead at the finger's starting
          // point and a thinning column. All three share the same refracted image.
          droplets: anchor > .5 ? [{ x: 0, y: -y, r: anchor, k: 8 * bond }] : undefined,
          blob: neck > .5 && y > 0 ? {
            x: 0, y: -y / 2, hx: neck, hy: y / 2, r: Math.min(neck, y / 2), k: 18 * bond,
          } : undefined,
          bevel: 34, shadow: .12, shadowSoftness: 18, shadowOffset: 8, strength: .85,
          color: [.024, .073, .18], surface, edgeClear: 0,
          border: [1, 1, 1], borderAlpha: .46, borderWidth: .85,
          tune: { saturation: 1.65, rim: 1.15 },
          refraction: {
            paint(back) {
              back.fillStyle = rgbCss(surface)
              back.fillRect(0, 0, width, height)
              drawDom(back, (props.backdrop && scope.closest(props.backdrop)) || scope, {
                origin, region, skip: el => el === button || el.hasAttribute('data-glass-skip'), onStale: dirty,
              })
            },
            refract: 34, magnify: .13, dispersion: .18, blurCenter: .35, blurEdge: 1.8,
            frost: clamp(props.tint), blur: Math.max(0, props.blur),
          },
          screenX: rect.left + radius, screenY: rect.top + radius + y, cursorLight: true,
        }
      },
      drawn: () => { if (!('glassReady' in button.dataset)) button.dataset.glassReady = '' },
      lost: () => { delete button.dataset.glassReady },
    }
    const io = new IntersectionObserver(([entry]) => {
      view.visible = entry.isIntersecting
      dirty()
    })
    const ro = new ResizeObserver(dirty)
    io.observe(button)
    ro.observe(scope)
    engine.add(view)
    dispose = () => {
      io.disconnect()
      ro.disconnect()
      engine.remove(view)
    }
  })
  watch(() => [props.tint, props.blur, props.backdrop], () => dirty(), { flush: 'post' })
  onBeforeUnmount(() => {
    stop?.()
    reduced?.removeEventListener('change', snap)
    dispose?.()
  })
  return { root, canvas, pull, release }
}
