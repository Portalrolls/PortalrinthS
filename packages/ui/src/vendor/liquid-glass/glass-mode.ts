// Liquid Glass — shared display mode, quality and optical preferences for the whole app.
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
export type LiquidGlassQuality = 'potato' | 'low' | 'medium' | 'high' | 'ultra'
export type LiquidGlassAdvanced = {
	resolutionScale: number
	dispersion: number
	thickness: number
	refraction: number
	blur: number
	frost: number
	saturation: number
	tint: number
	rim: number
	reflection: number
	caustic: number
	shadow: number
	lensEnabled: boolean
	lensStrength: number
	lensDepth: number
	lensMagnification: number
	animation: boolean
	pointerLight: boolean
}
const STORAGE_KEY = 'portalrinth-liquid-glass'
const SHAPE_KEY = 'portalrinth-liquid-glass-shape'
const FILLED_ICONS_KEY = 'portalrinth-liquid-glass-filled-icons'
const QUALITY_KEY = 'portalrinth-liquid-glass-quality'
const ADVANCED_KEY = 'portalrinth-liquid-glass-advanced'
const SHAPES: LiquidGlassShape[] = [
	'circle',
	'squircle',
	'rounded-square',
	'square',
	'pill',
	'hexagon',
	'diamond',
	'drop',
	'leaf',
	'ticket',
]
export const LIQUID_GLASS_QUALITY: Record<
	LiquidGlassQuality,
	{ scale: number; label: string; description: string }
> = {
	potato: { scale: 0.4, label: 'Картошка', description: 'Минимальная нагрузка' },
	low: { scale: 0.65, label: 'Низкий', description: 'Лёгкий режим' },
	medium: { scale: 0.85, label: 'Средний', description: 'Баланс качества и скорости' },
	high: { scale: 1, label: 'Высокий', description: 'Прежняя чёткость' },
	ultra: { scale: 1.25, label: 'Ультра', description: 'Максимальная детализация' },
}
const DEFAULT_ADVANCED: LiquidGlassAdvanced = {
	resolutionScale: 0.65,
	dispersion: 1,
	thickness: 1,
	refraction: 1,
	blur: 1,
	frost: 0.78,
	saturation: 1.35,
	tint: 1,
	rim: 1,
	reflection: 0,
	caustic: 0.35,
	shadow: 0.85,
	lensEnabled: true,
	lensStrength: 0.72,
	lensDepth: 0.34,
	lensMagnification: 1.08,
	animation: true,
	pointerLight: false,
}
function readStored(): boolean {
	try {
		return window.localStorage.getItem(STORAGE_KEY) === '1'
	} catch {
		return false
	}
}
function readShape(): LiquidGlassShape {
	try {
		const value = window.localStorage.getItem(SHAPE_KEY) as LiquidGlassShape | null
		return value && SHAPES.includes(value) ? value : 'squircle'
	} catch {
		return 'squircle'
	}
}
function readFilledIcons(): boolean {
	try {
		return window.localStorage.getItem(FILLED_ICONS_KEY) === '1'
	} catch {
		return false
	}
}
function readQuality(): LiquidGlassQuality {
	try {
		const value = window.localStorage.getItem(QUALITY_KEY) as LiquidGlassQuality | null
		return value && value in LIQUID_GLASS_QUALITY ? value : 'low'
	} catch {
		return 'low'
	}
}
function readAdvanced(): LiquidGlassAdvanced {
	try {
		const parsed = JSON.parse(window.localStorage.getItem(ADVANCED_KEY) || 'null')
		if (parsed && typeof parsed === 'object') return { ...DEFAULT_ADVANCED, ...parsed }
	} catch {
		/* Defaults below. */
	}
	return { ...DEFAULT_ADVANCED }
}
export const liquidGlassEnabled = ref(false)
export const liquidGlassShape = ref<LiquidGlassShape>('squircle')
export const liquidGlassFilledIcons = ref(false)
export const liquidGlassQuality = ref<LiquidGlassQuality>('low')
export const liquidGlassAdvanced = ref<LiquidGlassAdvanced>({ ...DEFAULT_ADVANCED })
export const liquidGlassResolutionScale = computed(() =>
	liquidGlassEnabled.value
		? Math.min(1.5, Math.max(0.35, liquidGlassAdvanced.value.resolutionScale))
		: 1,
)
export const liquidGlassSupported = (() => {
	try {
		if (typeof document === 'undefined') return false
		const canvas = document.createElement('canvas')
		const gl = canvas.getContext('webgl2', {
			alpha: true,
			antialias: false,
			depth: false,
			stencil: false,
			powerPreference: 'low-power',
		})
		if (!gl) return false
		gl.getExtension('WEBGL_lose_context')?.loseContext()
		return true
	} catch {
		return false
	}
})()
export const liquidGlassWebGLActive = ref(liquidGlassSupported)
export const liquidGlassActive = computed(() => liquidGlassEnabled.value)
export function initLiquidGlass(): void {
	liquidGlassEnabled.value = readStored()
	liquidGlassShape.value = readShape()
	liquidGlassFilledIcons.value = readFilledIcons()
	liquidGlassQuality.value = readQuality()
	liquidGlassAdvanced.value = readAdvanced()
	try {
		if (!window.localStorage.getItem(ADVANCED_KEY)) {
			liquidGlassAdvanced.value = {
				...liquidGlassAdvanced.value,
				resolutionScale: LIQUID_GLASS_QUALITY[liquidGlassQuality.value].scale,
			}
		}
	} catch {
		/* Defaults remain available for this session. */
	}
	// Keep the preset's scale when there is no saved manual override.
	syncDocument()
}
export function setLiquidGlass(enabled: boolean): void {
	liquidGlassEnabled.value = enabled
	try {
		if (enabled) window.localStorage.setItem(STORAGE_KEY, '1')
		else window.localStorage.removeItem(STORAGE_KEY)
	} catch {
		/* Session-only fallback. */
	}
	syncDocument()
}
export function setLiquidGlassShape(shape: LiquidGlassShape): void {
	if (!SHAPES.includes(shape)) return
	liquidGlassShape.value = shape
	try {
		window.localStorage.setItem(SHAPE_KEY, shape)
	} catch {
		/* Session-only fallback. */
	}
	syncDocument()
}
export function setLiquidGlassFilledIcons(enabled: boolean): void {
	liquidGlassFilledIcons.value = enabled
	try {
		if (enabled) window.localStorage.setItem(FILLED_ICONS_KEY, '1')
		else window.localStorage.removeItem(FILLED_ICONS_KEY)
	} catch {
		/* Session-only fallback. */
	}
	syncDocument()
}
export function setLiquidGlassQuality(quality: LiquidGlassQuality): void {
	if (!(quality in LIQUID_GLASS_QUALITY)) return
	liquidGlassQuality.value = quality
	liquidGlassAdvanced.value = {
		...liquidGlassAdvanced.value,
		resolutionScale: LIQUID_GLASS_QUALITY[quality].scale,
	}
	try {
		window.localStorage.setItem(QUALITY_KEY, quality)
		window.localStorage.setItem(ADVANCED_KEY, JSON.stringify(liquidGlassAdvanced.value))
	} catch {
		/* Session-only fallback. */
	}
	syncDocument()
}
export function setLiquidGlassAdvanced(patch: Partial<LiquidGlassAdvanced>): void {
	const next = { ...liquidGlassAdvanced.value, ...patch }
	for (const key of [
		'resolutionScale',
		'dispersion',
		'thickness',
		'refraction',
		'blur',
		'frost',
		'saturation',
		'tint',
		'rim',
		'reflection',
		'caustic',
		'shadow',
		'lensStrength',
		'lensDepth',
	] as const) {
		next[key] = Math.min(key === 'resolutionScale' ? 1.5 : 2, Math.max(0, next[key]))
	}
	next.lensMagnification = Math.min(1.5, Math.max(1, next.lensMagnification))
	liquidGlassAdvanced.value = next
	try {
		window.localStorage.setItem(ADVANCED_KEY, JSON.stringify(next))
	} catch {
		/* Session-only fallback. */
	}
	syncDocument()
}
function syncDocument(): void {
	if (typeof document === 'undefined') return
	const root = document.documentElement
	root.classList.toggle('liquid-glass-mode', liquidGlassEnabled.value)
	root.classList.toggle(
		'liquid-glass-webgl',
		liquidGlassEnabled.value && liquidGlassWebGLActive.value,
	)
	root.classList.toggle(
		'liquid-glass-filled-icons',
		liquidGlassEnabled.value && liquidGlassFilledIcons.value,
	)
	root.dataset.liquidGlassShape = liquidGlassShape.value
	root.dataset.liquidGlassQuality = liquidGlassQuality.value
	root.style.setProperty('--liquid-glass-resolution', String(liquidGlassResolutionScale.value))
	root.style.setProperty('--liquid-glass-blur-scale', String(liquidGlassAdvanced.value.blur))
	root.style.setProperty('--liquid-glass-tint-scale', String(liquidGlassAdvanced.value.tint))
	root.style.setProperty('--liquid-glass-frost-scale', String(liquidGlassAdvanced.value.frost))
	root.classList.toggle('liquid-glass-static', !liquidGlassAdvanced.value.animation)
	root.classList.toggle('liquid-glass-no-pointer-light', !liquidGlassAdvanced.value.pointerLight)
}
