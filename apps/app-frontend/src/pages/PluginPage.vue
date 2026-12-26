<script setup lang="ts">
/**
 * Страница вкладки плагина. Плагины живут в двух системах: родной рантайм
 * Noctrinth (каталог из настроек) и старый порталринтовский (локальные
 * плагины из прошлых раундов). Смотрим в реестр Noctrinth первым — если
 * вкладка там, рисуем их песочницу, иначе отдаём старую реализацию.
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { pluginPages as noctrinthPluginPages } from '@/helpers/noctrinth-plugins'
import { pluginPages as portalrinthPluginPages } from '@/helpers/portalrinth-plugins'

import NoctrinthPluginPage from './plugin-page/noctrinth-plugin-page.vue'
import PortalrinthPluginPage from './plugin-page/portalrinth-plugin-page.vue'

const route = useRoute()

const isNoctrinthPage = computed(() => {
	const pluginId = String(route.params.pluginId ?? '')
	const pageId = String(route.params.pageId ?? '')
	if (noctrinthPluginPages.value.some((p) => p.pluginId === pluginId && p.pageId === pageId)) {
		return true
	}
	// Вкладки старой системы живут в том же реестре имён — отдадим их только
	// если они точно есть там и их нет в Noctrinth.
	return !portalrinthPluginPages.value.some((p) => p.pluginId === pluginId && p.pageId === pageId)
})
</script>

<template>
	<NoctrinthPluginPage v-if="isNoctrinthPage" />
	<PortalrinthPluginPage v-else />
</template>
