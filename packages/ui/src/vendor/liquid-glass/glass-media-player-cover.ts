import { computed, h, onMounted, ref, watch } from 'vue'

type RGB = [number, number, number]
const neutral: RGB = [125, 135, 158]

// Sample the same square crop as object-fit:cover. Group similar hues before
// averaging so complementary colours on a sleeve don't cancel out to grey.
function palette(image: HTMLImageElement): RGB | undefined {
  const { naturalWidth: w, naturalHeight: h } = image
  const size = Math.min(w, h)
  if (!size) return
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.drawImage(image, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 32, 32)
  const pixels = ctx.getImageData(0, 0, 32, 32).data
  const bins = Array.from({ length: 13 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, a] = pixels.subarray(i, i + 4)
    if (a < 64) continue
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    const hue = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
    const bin = bins[chroma < 18 ? 12 : (Math.round(hue * 6 / Math.PI) + 12) % 12]
    const weight = (chroma + 12) * a
    bin.weight += weight
    bin.r += weight * r
    bin.g += weight * g
    bin.b += weight * b
  }
  const best = bins.reduce((a, b) => a.weight > b.weight ? a : b)
  if (best.weight) return [best.r, best.g, best.b].map(c => Math.round(c / best.weight)) as RGB
}

export function useMediaCover(source: () => string | undefined, announce: (accent: string | null) => void) {
  const image = ref<HTMLImageElement>()
  const sample = ref<RGB>()
  const mode = ref<'sample' | 'display' | 'missing'>('sample')
  const accent = computed(() => sample.value ? '#' + sample.value.map(c => c.toString(16).padStart(2, '0')).join('') : null)
  const colors = computed(() => {
    const rgb = sample.value ?? neutral
    const mix = (base: number, amount: number) =>
      'rgb(' + rgb.map(c => Math.round(base + (c - base) * amount)).join(' ') + ')'
    return { light: mix(255, .33), dark: mix(12, .30), accent: accent.value ?? mix(0, 1) }
  })
  watch(source, () => {
    mode.value = 'sample'
    sample.value = undefined
  })
  watch(accent, announce)

  function loaded(el: HTMLImageElement) {
    if (el !== image.value) return
    if (!el.naturalWidth) {
      // A server may allow displaying the art but deny anonymous canvas reads.
      mode.value = mode.value === 'sample' ? 'display' : 'missing'
    } else if (mode.value === 'sample') {
      try { sample.value = palette(el) } catch { sample.value = undefined }
    }
  }
  onMounted(() => {
    // Cached artwork can finish before hydration attaches the load listener.
    if (image.value?.complete) loaded(image.value)
  })
  const check = (event: Event) => loaded(event.currentTarget as HTMLImageElement)
  function artwork() {
    const cover = source()
    return cover && mode.value !== 'missing' ? h('img', {
      key: mode.value + cover, ref: image, alt: '', draggable: false,
      crossorigin: mode.value === 'sample' ? 'anonymous' : undefined, src: cover,
      onLoad: check, onError: check, class: 'block size-full object-cover',
    }) : h('svg', { viewBox: '0 0 24 24', class: 'size-1/2', fill: 'currentColor' }, [
      h('path', { d: 'M19 3v13a3 3 0 1 1-2-2.83V8L9 10v8a3 3 0 1 1-2-2.83V6z' }),
    ])
  }
  return { artwork, colors, accent }
}
