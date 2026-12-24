;(() => {
	const report = (event, details) => {
		const invoke = window.__TAURI_INTERNALS__?.invoke
		if (typeof invoke !== 'function') {
			console.error('[Portalrinth startup]', event, details)
			return
		}
		void invoke('plugin:utils|log_startup_event', {
			event,
			details: JSON.stringify(details),
		}).catch(() => {})
	}

	window.onerror = (message, filename, line, column, error) => {
		report('window.onerror', {
			message: String(message),
			filename,
			line,
			column,
			stack: error instanceof Error ? error.stack : undefined,
		})
	}

	window.addEventListener('unhandledrejection', (event) => {
		const reason = event.reason
		report('unhandledrejection', {
			reason: reason instanceof Error ? reason.stack || reason.message : String(reason),
		})
	})
})()
