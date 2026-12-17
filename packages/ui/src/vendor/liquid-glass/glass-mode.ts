// Liquid Glass — shared display mode for the whole app.
//
// The user turns the material on in Settings → Appearance (Кастомизация). The
// preference lives in localStorage (a display-only setting, like the theme's
// own first-paint value) and is mirrored onto <html> as `liquid-glass-mode`
// so plain CSS can react to it too. Every glass host (ButtonFrame, Card,
// Tabs, Chips, modal surfaces, …) reads `liquidGlassActive`: it renders a
// GlassLayer as its first child while the mode is on, and keeps its own CSS
// look otherwise — the fallback the glass kit itself relies on.

import { computed, ref } from 'vue'

const STORAGE_KEY = 'portalrinth-liquid-glass'

function readStored(): boolean {
	try {
		return window.localStorage.getItem(STORAGE_KEY) === '1'
	} catch {
		// storage blocked or full: the mode stays off this session
		return false
	}
}

function webgl2Available(): boolean {
	try {
		const canvas = document.createElement('canvas')
		return Boolean(canvas.getContext('webgl2'))
	} catch {
		return false
	}
}

/** The user's preference, as set in Settings. */
export const liquidGlassEnabled = ref(false)

/** Whether this browser can draw the material at all (WebGL2). */
export const liquidGlassSupported = typeof window !== 'undefined' && webgl2Available()

/**
 * Glass renders only when the user wants it and the browser can draw it.
 * Reduced motion is handled inside the kit itself (springs stand still),
 * so it does not gate the mode here.
 */
export const liquidGlassActive = computed(() => liquidGlassEnabled.value && liquidGlassSupported)

/** Call once at app start, before the first surface mounts. */
export function initLiquidGlass(): void {
	liquidGlassEnabled.value = readStored()
	syncDocument()
}

export function setLiquidGlass(enabled: boolean): void {
	liquidGlassEnabled.value = enabled
	try {
		if (enabled) window.localStorage.setItem(STORAGE_KEY, '1')
		else window.localStorage.removeItem(STORAGE_KEY)
	} catch {
		// storage blocked: the preference still applies for this session
	}
	syncDocument()
}

function syncDocument(): void {
	if (typeof document === 'undefined') return
	document.documentElement.classList.toggle('liquid-glass-mode', liquidGlassEnabled.value)
}
