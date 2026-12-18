// Liquid Glass — shared display mode and shape preferences for the whole app.
import { computed, ref } from 'vue'

export type LiquidGlassShape =
	| 'circle'
	| 'squircle'
	| 'rounded-square'
	| 'square'
	| 'pill'
	| 'hexagon'
	| 'diamond'
	| 'drop'
	| 'leaf'
	| 'ticket'

const STORAGE_KEY = 'portalrinth-liquid-glass'
const SHAPE_KEY = 'portalrinth-liquid-glass-shape'
const FILLED_ICONS_KEY = 'portalrinth-liquid-glass-filled-icons'
const SHAPES: LiquidGlassShape[] = [
	'circle', 'squircle', 'rounded-square', 'square', 'pill',
	'hexagon', 'diamond', 'drop', 'leaf', 'ticket',
]

function readStored(): boolean {
	try { return window.localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
}
function readShape(): LiquidGlassShape {
	try {
		const value = window.localStorage.getItem(SHAPE_KEY) as LiquidGlassShape | null
		return value && SHAPES.includes(value) ? value : 'squircle'
	} catch { return 'squircle' }
}
function readFilledIcons(): boolean {
	try { return window.localStorage.getItem(FILLED_ICONS_KEY) === '1' } catch { return false }
}
function webgl2Available(): boolean {
	try {
		const canvas = document.createElement('canvas')
		return Boolean(canvas.getContext('webgl2'))
	} catch { return false }
}

export const liquidGlassEnabled = ref(false)
export const liquidGlassShape = ref<LiquidGlassShape>('squircle')
export const liquidGlassFilledIcons = ref(false)
export const liquidGlassSupported = typeof window !== 'undefined' && webgl2Available()
export const liquidGlassActive = computed(() => liquidGlassEnabled.value && liquidGlassSupported)

export function initLiquidGlass(): void {
	liquidGlassEnabled.value = readStored()
	liquidGlassShape.value = readShape()
	liquidGlassFilledIcons.value = readFilledIcons()
	syncDocument()
}
export function setLiquidGlass(enabled: boolean): void {
	liquidGlassEnabled.value = enabled
	try {
		if (enabled) window.localStorage.setItem(STORAGE_KEY, '1')
		else window.localStorage.removeItem(STORAGE_KEY)
	} catch { /* The preference still applies for this session. */ }
	syncDocument()
}
export function setLiquidGlassShape(shape: LiquidGlassShape): void {
	if (!SHAPES.includes(shape)) return
	liquidGlassShape.value = shape
	try { window.localStorage.setItem(SHAPE_KEY, shape) } catch { /* Session-only fallback. */ }
	syncDocument()
}
export function setLiquidGlassFilledIcons(enabled: boolean): void {
	liquidGlassFilledIcons.value = enabled
	try {
		if (enabled) window.localStorage.setItem(FILLED_ICONS_KEY, '1')
		else window.localStorage.removeItem(FILLED_ICONS_KEY)
	} catch { /* Session-only fallback. */ }
	syncDocument()
}
function syncDocument(): void {
	if (typeof document === 'undefined') return
	const root = document.documentElement
	root.classList.toggle('liquid-glass-mode', liquidGlassEnabled.value)
	root.classList.toggle('liquid-glass-filled-icons', liquidGlassEnabled.value && liquidGlassFilledIcons.value)
	root.dataset.liquidGlassShape = liquidGlassShape.value
}
