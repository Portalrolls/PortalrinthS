import { Switch as SwitchControl } from '@ui-sdk/vue/switch'
import { defineComponent, h, useId, type PropType } from 'vue'

import { drawTrack, scaleOptics } from './glass/draw'
import { PRESS, pressedLens, saturate, sliderOptics, stepSpring, type Spring } from './glass/physics'
import { useGlassCanvas } from './glass/useGlassCanvas'
import { focusRing, toggleProps, toggleLabel, useSyncedState, type Theme } from './shared'

export type SwitchProps = {
  defaultChecked?: boolean
  modelValue?: boolean
  checked?: boolean
  onChange?: (checked: boolean) => void
  label?: string
  description?: string
  theme?: Theme
  /** Colour of the track while on: a hex, rgb() or named colour, not a CSS variable. Defaults to the kit's blue. */
  color?: string
  size?: 'sm' | 'md' | 'lg'
  labelSide?: 'left' | 'right'
  disabled?: boolean
  /** Submits with the form around it under this name while on. */
  name?: string
  /** Pressed lens size relative to the resting knob. */
  lensScale?: number
  refraction?: number
  knobBounce?: number
}

// Design units: a 60-unit-tall track with a 51-unit frosted knob (iOS proportions).
const TRACK = { w: 137, h: 60 }
const KNOB = { w: 81, h: 51 }
const PAD = (TRACK.h - KNOB.h) / 2
const MARGIN = { x: 60, top: 50, bottom: 130 }
const heights = { sm: 22, md: 28, lg: 36 }
/** A flick: let go while the knob still moves at least `speed` px per ms (over the last `window` ms), and it goes the way it was flicked. */
const FLICK = { speed: 0.11, window: 80 }


export const Switch = defineComponent({
  name: 'Switch',
  props: {
    ...toggleProps,
    label: { type: String, default: 'Notifications' },
    labelSide: { type: String as PropType<'left' | 'right'>, default: 'right' },
    lensScale: { type: Number, default: 1.55 },
    refraction: { type: Number, default: 26 },
    knobBounce: { type: Number, default: 0.3 },
  },
  emits: ['change', 'update:modelValue', 'update:checked'],
  setup(props, { emit, slots }) {
    const id = useId()
    const [on, setOn] = useSyncedState(() => props.modelValue ?? props.checked ?? props.defaultChecked ?? false, value => {
      emit('update:modelValue', value)
      emit('update:checked', value)
      emit('change', value)
    })
    const scale = () => heights[props.size] / TRACK.h
    const travel = TRACK.w - KNOB.w - PAD * 2

    const sim = {
      pos: { x: on.value ? 1 : 0, v: 0 } as Spring,
      press: { x: 0, v: 0 } as Spring,
      pressed: false,
      dragPos: null as number | null,
    }
    // One pointer at a time (a second finger changes nothing), and where it has been lately: a flick toggles whatever the knob's place.
    let drag: { id: number; startX: number; startPos: number; moved: boolean; trail: { x: number; t: number }[] } | null = null
    let pointerToggled = false


    const { canvasRef, ready, invalidate } = useGlassCanvas(() => {
      const { color, lensScale, refraction, knobBounce } = props
      const unit = scale(), w = TRACK.w * unit, h = TRACK.h * unit
      const active = on.value
      return {
        width: (TRACK.w + MARGIN.x * 2) * unit,
        height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
        unit,
        cursorLight: true,
        step(dt, reduced) {
          const s = sim
          const target = s.dragPos ?? (active ? 1 : 0)
          if (reduced) {
            s.pos = { x: target, v: 0 }
            s.press = { x: s.pressed ? 1 : 0, v: 0 }
            return false
          }
          // The knob swells into the clear lens while it crosses the track, then settles.
          const travelling = s.dragPos === null && Math.abs(s.pos.x - target) > 0.08
          const a = s.dragPos !== null ? stepSpring(s.pos, target, 40, 1, dt) : stepSpring(s.pos, target, 15, 1 - knobBounce, dt)
          const b = stepSpring(s.press, s.pressed || travelling ? 1 : 0, PRESS.omega, PRESS.zeta, dt)
          return a || b
        },
        draw(bg, _fg, tokens) {
          const s = sim
          drawTrack(bg, {
            x: MARGIN.x * unit,
            y: (MARGIN.top + TRACK.h / 2) * unit,
            length: w,
            height: h,
            fillEnd: (MARGIN.x + TRACK.w) * unit,
            track: tokens.track,
            accent: color ?? tokens.accent,
            fillOpacity: saturate(s.pos.x),
          })
          const k = (KNOB.h * lensScale) / 120
          const o = { ...scaleOptics(sliderOptics, k), refraction, cornerRadius: 999 }
          const lens = pressedLens(s.press.x, KNOB, { w: KNOB.w * lensScale, h: KNOB.h * lensScale }, 1, o)
          return {
            ...lens,
            x: MARGIN.x + PAD + KNOB.w / 2 + s.pos.x * travel,
            y: MARGIN.top + TRACK.h / 2,
            stretchX: 1,
            stretchY: 1,
            shiftX: 0,
            // The resting knob stays a white pill in both themes.
            frostCenter: '#ffffff',
            frostEdge: '#e9ebef',
          }
        },
      }
    })

    const localX = (e: PointerEvent) => e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left
    const onPointerDown = (e: PointerEvent) => {
      if (props.disabled || e.button !== 0 || drag) return
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      sim.pressed = true
      invalidate()
      drag = { id: e.pointerId, startX: localX(e), startPos: on.value ? 1 : 0, moved: false, trail: [{ x: localX(e), t: e.timeStamp }] }
    }
    const onPointerMove = (e: PointerEvent) => {
      const d = drag
      if (!d || e.pointerId !== d.id) return
      d.trail.push({ x: localX(e), t: e.timeStamp })
      while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > FLICK.window) d.trail.shift()
      const dx = localX(e) - d.startX
      if (!d.moved && Math.abs(dx) < 3) return
      d.moved = true
      sim.dragPos = saturate(d.startPos + dx / (travel * scale()))
      invalidate()
    }
    const onPointerUp = (e: PointerEvent) => {
      const d = drag
      if (d && e.pointerId !== d.id) return
      drag = null
      const s = sim
      s.pressed = false
      invalidate()
      if (!d) return
      // Taken by the browser (a scroll, a system gesture): nothing is toggled.
      if (e.type === 'pointercancel') {
        s.dragPos = null
        return
      }
      const first = d.trail[0]
      const span = e.timeStamp - first.t
      const speed = span > 0 && span <= FLICK.window * 2 ? (localX(e) - first.x) / span : 0
      const next = !d.moved ? !on.value : Math.abs(speed) >= FLICK.speed ? speed > 0 : (s.dragPos ?? 0) > 0.5
      s.dragPos = null
      pointerToggled = true
      setOn(next)
    }


    return () => {
      const unit = scale(), width = TRACK.w * unit, height = TRACK.h * unit
      const label = slots.default?.() ?? props.label
      const control = h(SwitchControl, {
        id, checked: on.value, disabled: props.disabled, name: props.name,
        onCheckedChange(next: boolean, details: { cancel: () => void }) {
          if (!pointerToggled) return setOn(next)
          pointerToggled = false
          details.cancel()
        },
        onPointerdown: onPointerDown, onPointermove: onPointerMove, onPointerup: onPointerUp,
        onPointercancel: onPointerUp,
        onKeydown: () => { pointerToggled = false },
        class: ['relative shrink-0 cursor-pointer touch-none rounded-full disabled:cursor-not-allowed disabled:opacity-40', focusRing],
        style: { width: width + 'px', height: height + 'px', background: ready.value ? undefined : on.value ? props.color ?? '#3291FF' : '#aaa' },
      }, () => [
        !ready.value && h('span', { class: 'absolute inset-y-[7.5%] w-[59%] rounded-full bg-white shadow-sm', style: { left: on.value ? '37%' : '4%' } }),
        h('canvas', {
          ref: canvasRef, 'aria-hidden': true, class: 'pointer-events-none absolute',
          style: {
            left: -MARGIN.x * unit + 'px', top: -MARGIN.top * unit + 'px',
            width: (TRACK.w + MARGIN.x * 2) * unit + 'px', height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit + 'px',
          },
        }),
      ])
      return h(label ? 'div' : 'span', {
        'data-glass-control': '', 'data-theme': props.theme,
        class: ['inline-flex items-center gap-3', props.labelSide === 'left' && 'flex-row-reverse'],
      }, [control, toggleLabel(id, label, props.description)])
    }
  },
})

export default Switch
