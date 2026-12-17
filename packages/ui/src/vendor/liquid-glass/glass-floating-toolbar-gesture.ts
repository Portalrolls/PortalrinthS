import type { useToolbarMotion } from './glass-floating-toolbar-motion'

type Motion = ReturnType<typeof useToolbarMotion>

// Native clicks handle ordinary taps and keyboard activation. Only a deliberate
// scrub commits on pointerup, then suppresses the captured button's follow-up click.
export function toolbarGesture({ row, light }: Motion, choose: (value: string) => void) {
  let held: { id: number; start: HTMLElement; x: number; y: number; moved: boolean } | undefined
  let suppress = false
  const target = (x: number, y: number) => {
    const strip = row.value!
    const bounds = strip.getBoundingClientRect()
    if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return
    return [...strip.querySelectorAll<HTMLButtonElement>('button:enabled')].find(button => {
      const rect = button.getBoundingClientRect()
      return x >= rect.left && x < rect.right
    })
  }
  const focused = () => row.value?.querySelector<HTMLElement>('button:focus-visible:enabled') ?? undefined
  const cancel = () => {
    if (held) {
      const { id, start } = held
      held = undefined
      suppress = true
      if (start.hasPointerCapture(id)) start.releasePointerCapture(id)
    }
    light()
  }
  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || held) return
    suppress = false
    const strip = row.value!
    // Let an overflowing strip pan horizontally. Native taps still work.
    if (event.pointerType !== 'mouse' && strip.scrollWidth > strip.clientWidth) return
    const start = target(event.clientX, event.clientY)
    if (!start) return
    start.setPointerCapture(event.pointerId)
    held = { id: event.pointerId, start, x: event.clientX, y: event.clientY, moved: false }
    light(start, true, event.clientX)
  }
  const move = (event: PointerEvent) => {
    if (held) {
      if (held.id !== event.pointerId) return
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) > 5) held.moved = true
    } else if (event.pointerType !== 'mouse' || event.buttons) return
    light(target(event.clientX, event.clientY), !!held, event.clientX)
  }
  const up = (event: PointerEvent) => {
    if (event.pointerId !== held?.id) return
    if (event.type !== 'pointerup') return cancel()
    const item = target(event.clientX, event.clientY)
    const scrubbed = held.moved || item !== held.start
    held = undefined
    light(event.pointerType === 'mouse' ? item : focused())
    if (!scrubbed) return
    suppress = true
    if (item) choose(item.value)
  }
  const click = (event: MouseEvent) => {
    if (suppress && event.detail > 0) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  return {
    cancel,
    held: () => !!held,
    events: {
      onPointerdown: down, onPointermove: move, onPointerup: up, onPointercancel: up,
      onLostpointercapture: up, onClickCapture: click,
      onPointerleave: () => { if (!held) light(focused()) },
      onFocusin: (event: FocusEvent) => { if (!held) light(event.target as HTMLElement) },
      onFocusout: () => { if (!held) light() },
    },
  }
}
