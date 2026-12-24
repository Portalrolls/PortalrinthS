import 'overlayscrollbars/overlayscrollbars.css'
import '@/assets/stylesheets/portalrinth-motion.css'
import '@/assets/stylesheets/portalrinth-themes.css'
import '@/composables/use-loop-animation'

import { installTooltipDirective } from '@modrinth/ui'
import { focusManager, VueQueryPlugin } from '@tanstack/vue-query'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { createApp } from 'vue'

import App from '@/App.vue'
import { overlayScrollbarsDirective } from '@/directives/overlayScrollbars'
import { setupErrorReporting } from '@/helpers/error-reporting'
import { installTooltipCleanup } from '@/helpers/portalrinth-tooltip-cleanup'
import { installModrinthImageRoute } from '@/helpers/ru-route'
import { debugStartup, traceStartupStep } from '@/helpers/startup-debug'
import i18nPlugin from '@/plugins/i18n'
import i18nDebugPlugin from '@/plugins/i18n-debug'
import router from '@/routes'

debugStartup('Frontend entry module evaluated')
installModrinthImageRoute()
const app = createApp(App)

// Keep lazy-route failures visible in the session log instead of leaving a
// blank page when a route chunk or one of its dependencies cannot load.
router.onError((error, to, from) => {
	console.error('[Portalrinth navigation] Route load failed', {
		to: to.fullPath,
		from: from.fullPath,
		error,
	})
})
setupErrorReporting(app, router)

focusManager.setEventListener((setFocused) => {
	const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => setFocused(payload))
	return () => void unlisten.then((stop) => stop())
})

// Every query refetching whenever the window gets focus is a website's habit.
// Here focus comes and goes each time someone switches between the launcher
// and the game, and a round of IPC calls and API requests on every switch is
// what the launcher stuttered on. What changes is invalidated by events.
app.use(VueQueryPlugin, {
	queryClientConfig: { defaultOptions: { queries: { refetchOnWindowFocus: false } } },
})
app.use(router)
void traceStartupStep('Initial router readiness', () => router.isReady()).catch(() => {})
app.use(i18nPlugin)
app.use(i18nDebugPlugin)
installTooltipDirective(app)

// Tooltips that were never told to hide, because the window lost focus or the
// pointer left it while one was up.
installTooltipCleanup(router)
app.directive('overlay-scrollbars', overlayScrollbarsDirective)

async function mount() {
	if (import.meta.env.DEV && import.meta.env.VITE_VUE_SCAN === 'true') {
		const { VueScanPlugin } = await traceStartupStep(
			'Load Vue render tracker',
			() => import('@taijased/vue-render-tracker'),
		)
		app.use(new VueScanPlugin({ enabled: true, showOverlay: true, log: false, playSound: false }))
	}
	debugStartup('Vue mount started')
	app.mount('#app')
	debugStartup('Vue mount completed')
}

void mount()
