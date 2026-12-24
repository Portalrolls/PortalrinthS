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

	window.addEventListener('error', (error) => {
		report('window.onerror', {
			message: error.message,
			filename: error.filename,
			line: error.lineno,
			column: error.colno,
			stack: error.error instanceof Error ? error.error.stack : undefined,
		})
	})

	window.addEventListener('unhandledrejection', (event) => {
		const reason = event.reason
		report('unhandledrejection', {
			reason: reason instanceof Error ? reason.stack || reason.message : String(reason),
		})
	})
})()
