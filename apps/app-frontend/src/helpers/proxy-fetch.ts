/**
 * Drop-in replacement for `fetch` from `@tauri-apps/plugin-http` that routes
 * requests through the proxy configured in Settings → Resource management
 * (`proxy_url`). Requests made from here pick a new proxy up at once; the
 * Rust side bakes it into its clients and needs an app restart.
 */
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'

import { loggedFetch } from './portalrinth-connections'
import { get as getSettings } from './settings'

type TauriFetchInit = Parameters<typeof tauriFetch>[1] & {
	proxy?: { all: string }
}

let proxyUrlPromise: Promise<string | null> | null = null

function getProxyUrl(): Promise<string | null> {
	if (!proxyUrlPromise) {
		proxyUrlPromise = getSettings()
			.then((settings) => (settings as { proxy_url?: string | null }).proxy_url || null)
			.catch(() => null)
	}
	return proxyUrlPromise
}

/** Called by the settings page so a freshly typed proxy is used without a restart. */
export function applyProxyUrl(url: string | null): void {
	proxyUrlPromise = Promise.resolve(url?.trim() || null)
}

export async function currentProxyUrl(): Promise<string | null> {
	return getProxyUrl()
}

export async function proxiedFetch(
	input: Parameters<typeof tauriFetch>[0],
	init?: TauriFetchInit,
): Promise<Response> {
	const proxyUrl = await getProxyUrl()
	if (proxyUrl) {
		init = { ...init, proxy: { all: proxyUrl } }
	}
	const signal = init?.signal
	if (!signal) return loggedFetch(input, init, () => tauriFetch(input, init))
	// The Tauri HTTP plugin does not honor AbortSignal: a route gone dark
	// hung the caller forever, and pages that awaited it sat on their
	// spinner for good (the skins Discover page did exactly that). Race
	// the request against the signal ourselves - when it fires, the
	// caller gets its clean timeout error even though the underlying
	// request may still be running.
	let onAbort!: () => void
	const abortPromise = new Promise<Response>((_, reject) => {
		onAbort = () => reject(new Error('The request was aborted: timed out'))
	})
	// A rejected race loser must not surface as an unhandled rejection.
	abortPromise.catch(() => {})
	if (signal.aborted) {
		onAbort()
	}
	signal.addEventListener('abort', onAbort, { once: true })
	try {
		return await Promise.race([
			loggedFetch(input, init, () => tauriFetch(input, init)),
			abortPromise,
		])
	} finally {
		signal.removeEventListener('abort', onAbort)
	}
}
