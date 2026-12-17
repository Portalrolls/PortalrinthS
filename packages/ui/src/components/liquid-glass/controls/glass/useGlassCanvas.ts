import { ref, watchPostEffect } from 'vue'
import type { GlassViewHandle, GlassViewSpec, GlassViewStats } from './runtime'

/** Keep the animation outside Vue's render cycle. Only changes to the spec wake a resting view. */
export function useGlassCanvas(spec: () => GlassViewSpec) {
  const canvasRef = ref<HTMLCanvasElement | null>(null)
  const ready = ref(false)
  let handle: GlassViewHandle | undefined

  watchPostEffect(cleanup => {
    const canvas = canvasRef.value
    if (!canvas) return
    let disposed = false
    cleanup(() => {
      disposed = true
      handle?.dispose()
      handle = undefined
      ready.value = false
    })
    // Fall back to the CSS control if WebGL2 or the runtime chunk is unavailable.
    import('./runtime').then(async ({ getGlassRuntime }) => {
      const runtime = await getGlassRuntime()
      if (disposed) return
      const view = await runtime.createView(canvas, spec)
      if (disposed) return view.dispose()
      handle = view
      ready.value = true
    }).catch(() => { if (!disposed) ready.value = false })
  })
  const invalidate = () => handle?.invalidate()
  watchPostEffect(() => { spec(); invalidate() })
  const stats = (): GlassViewStats => handle?.stats() ?? { renders: 0, ms: 0 }
  return { canvasRef, ready, invalidate, stats }
}
