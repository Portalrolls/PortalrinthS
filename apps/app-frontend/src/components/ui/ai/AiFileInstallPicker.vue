<script setup lang="ts">
import { FileIcon, PackageIcon, XIcon } from '@modrinth/assets'
import { Avatar } from '@modrinth/ui'
import { save } from '@tauri-apps/plugin-dialog'
import * as fs from '@tauri-apps/plugin-fs'
import { computed, onMounted, ref } from 'vue'

import {
	type ContentInspection,
	inspectContentFile,
	instanceFolderPath,
	mcVersionSatisfied,
	packFormatCover,
} from '@/helpers/content-inspect'
import { install_create_modpack_instance, packLocationFromFile } from '@/helpers/install'
import {
	add_project_from_path,
	getInstanceIconUrl,
	list as listInstances,
} from '@/helpers/instance'
import { get_instance_worlds, type SingleplayerWorld } from '@/helpers/worlds'

/**
 * One modal for every «Установить» on a file attachment, chat or messenger:
 * reads the archive (mod / shader / pack / build), shows the version story
 * per build - green for a fit, red with a two-click warning for a mismatch,
 * grey when the file does not say - and installs into the picked target.
 * A datapack needs a world too; a non-content file offers «Сохранить в
 * папку» instead of pretending to install.
 */
const props = defineProps<{
	/** Absolute path of the file on disk. */
	absolutePath: string
	/** Display name of the file. */
	name: string
	size?: number
}>()

const emit = defineEmits<{
	/** Optional success toast text when the install went through. */
	close: [message?: string]
}>()

const loading = ref(true)
const inspection = ref<ContentInspection | null>(null)
const errorText = ref('')
const busy = ref(false)

interface PickerInstance {
	id: string
	name: string
	game_version: string
	loader: string
	icon?: string
}
const instances = ref<PickerInstance[]>([])

// Datapack flow: instance first, then the world it lands in.
const worldStage = ref(false)
const worldInstance = ref<PickerInstance | null>(null)
const worlds = ref<SingleplayerWorld[]>([])
const worldsLoading = ref(false)

// Mismatch warning: the first click on a red build explains, the second installs.
const warned = ref(false)
const installedIds = ref<string[]>([])

const KIND_LABELS: Record<string, string> = {
	mod: 'Мод',
	shaderpack: 'Шейдер-пак',
	resourcepack: 'Ресурс-пак',
	datapack: 'Датапак',
	build: 'Сборка',
	unknown: 'Файл',
}

type VersionState = 'fit' | 'mismatch' | 'unknown'

const stateOf = (instance: PickerInstance): VersionState => {
	const info = inspection.value
	if (!info) return 'unknown'
	if (info.kind === 'build') return 'fit'
	if (info.kind === 'shaderpack') return 'unknown'
	if (info.kind === 'mod') {
		if (!info.mcRange) return 'unknown'
		return mcVersionSatisfied(info.mcRange, instance.game_version) ? 'fit' : 'mismatch'
	}
	const cover = packFormatCover(info.packFormat, info.kind as 'resourcepack' | 'datapack')
	if (!cover) return 'unknown'
	return cover.includes(instance.game_version) ? 'fit' : 'mismatch'
}

const versionLine = (): string => {
	const info = inspection.value
	if (!info) return ''
	if (info.kind === 'shaderpack') return 'версия в файле не указана'
	if (info.kind === 'mod') return info.mcRange ?? 'версия в файле не указана'
	if (info.kind === 'datapack' || info.kind === 'resourcepack') {
		const cover = packFormatCover(info.packFormat, info.kind)
		return cover
			? `подходит для: ${cover.join(', ')}`
			: `формат ${info.packFormat ?? '?'} — совместимость не известна`
	}
	return ''
}

const needsWorld = computed(() => inspection.value?.kind === 'datapack')
const installable = computed(
	() =>
		inspection.value && inspection.value.kind !== 'unknown' && inspection.value.kind !== 'build',
)

async function install(instance: PickerInstance): Promise<void> {
	const info = inspection.value
	if (!info || busy.value) return
	if (stateOf(instance) === 'mismatch' && !warned.value) {
		warned.value = true
		return
	}
	warned.value = false
	if (needsWorld.value) {
		worldInstance.value = instance
		worldStage.value = true
		worldsLoading.value = true
		try {
			const all = await get_instance_worlds(instance.id)
			worlds.value = all.filter((w): w is SingleplayerWorld => w.type === 'singleplayer')
		} catch {
			worlds.value = []
		} finally {
			worldsLoading.value = false
		}
		return
	}
	await performInstall(instance, null)
}

async function performInstall(
	instance: PickerInstance,
	world: SingleplayerWorld | null,
): Promise<void> {
	const info = inspection.value
	if (!info || busy.value) return
	busy.value = true
	errorText.value = ''
	try {
		if (info.kind === 'build') {
			await install_create_modpack_instance(packLocationFromFile(props.absolutePath))
			emit('close', `Сборка «${info.title}» устанавливается — появится в библиотеке`)
			return
		}
		if (info.kind === 'datapack' && world) {
			const base = await instanceFolderPath(instance.id)
			if (!base) throw new Error('не нашёл папку сборки')
			const sep = base.includes('\\') ? '\\' : '/'
			const dir = `${base}${sep}saves${sep}${world.name}${sep}datapacks`
			await fs.mkdir(dir, { recursive: true })
			const bytes = await fs.readFile(props.absolutePath)
			await fs.writeFile(`${dir}${sep}${props.name.replace(/[\\/:*?"<>|]+/g, '_')}`, bytes)
			emit('close', `Датапак поставлен в мир «${world.name}» — зайди в мир и сделай /reload`)
			return
		}
		await add_project_from_path(instance.id, props.absolutePath, info.kind)
		installedIds.value = [...installedIds.value, instance.id]
		emit('close', `«${info.title}» поставлен в «${instance.name}»`)
	} catch (error) {
		errorText.value = `Не установилось: ${String((error as Error)?.message ?? error).slice(0, 220)}`
	} finally {
		busy.value = false
	}
}

async function saveToFolder(): Promise<void> {
	const target = await save({ defaultPath: props.name }).catch(() => null)
	if (!target) return
	busy.value = true
	try {
		const bytes = await fs.readFile(props.absolutePath)
		await fs.writeFile(target, bytes)
		emit('close', 'Файл сохранён')
	} catch (error) {
		errorText.value = `Не сохранилось: ${String((error as Error)?.message ?? error).slice(0, 200)}`
	} finally {
		busy.value = false
	}
}

onMounted(async () => {
	try {
		inspection.value = await inspectContentFile(props.absolutePath, props.name)
		const all = await listInstances()
		instances.value = all.map((instance) => ({
			id: instance.id,
			name: instance.name,
			game_version: instance.game_version ?? '?',
			loader: instance.loader ?? 'vanilla',
			icon: getInstanceIconUrl(instance.icon_path) ?? undefined,
		}))
	} catch (error) {
		errorText.value = `Файл не читается: ${String((error as Error)?.message ?? error).slice(0, 200)}`
	} finally {
		loading.value = false
	}
})
</script>

<template>
	<div class="aipick-overlay" @click.self="emit('close')">
		<div class="aipick" role="dialog" aria-modal="true">
			<div class="aipick__head">
				<img
					v-if="inspection?.iconDataUrl"
					:src="inspection.iconDataUrl"
					class="aipick__icon"
					alt=""
				/>
				<PackageIcon v-else-if="inspection?.kind === 'build'" class="aipick__icon" />
				<FileIcon v-else class="aipick__icon" />
				<div class="aipick__titles">
					<p class="aipick__title">
						{{ loading ? 'Читаю файл…' : inspection?.title || props.name }}
					</p>
					<p v-if="!loading" class="aipick__meta">
						<span class="aipick__kind">{{ KIND_LABELS[inspection?.kind ?? 'unknown'] }}</span>
						<template v-if="inspection?.version"> · {{ inspection.version }}</template>
						<template v-if="inspection?.loader"> · {{ inspection.loader }}</template>
						<template v-if="inspection?.engine"> · движок: {{ inspection.engine }}</template>
						<template v-if="inspection?.buildFiles !== undefined">
							· файлов в сборке: {{ inspection.buildFiles }}
						</template>
						<template v-if="props.size"> · {{ Math.round(props.size / 1024) }} КБ</template>
					</p>
				</div>
				<button class="aipick__close" aria-label="Закрыть" @click="emit('close')">
					<XIcon />
				</button>
			</div>

			<p v-if="inspection?.packFormatNote" class="aipick__note">
				Формат {{ inspection.packFormat }} — версии Minecraft {{ inspection.packFormatNote }}
			</p>
			<p v-for="issue in inspection?.issues ?? []" :key="issue" class="aipick__issue">
				{{ issue }}
			</p>

			<template v-if="installable">
				<p class="aipick__hint">
					Выбери сборку{{ needsWorld ? ' — датапак ставится в мир выбранной сборки' : '' }}:
				</p>
				<div class="aipick__list">
					<button
						v-for="instance in instances"
						:key="instance.id"
						type="button"
						class="aipick__row"
						:disabled="busy"
						@click="() => install(instance)"
					>
						<Avatar
							v-if="instance.icon"
							:src="instance.icon"
							size="26px"
							no-shadow
							class="!rounded-lg"
						/>
						<span class="aipick__row-body">
							<span class="aipick__row-name">{{ instance.name }}</span>
							<span class="aipick__row-sub"
								>Minecraft {{ instance.game_version }} · {{ instance.loader }}</span
							>
							<span class="aipick__row-range">{{ versionLine() }}</span>
						</span>
						<span
							v-if="stateOf(instance) !== 'unknown'"
							class="aipick__ver"
							:class="{ 'aipick__ver--bad': stateOf(instance) === 'mismatch' }"
						>
							{{ stateOf(instance) === 'fit' ? 'версия подходит' : 'версия НЕ подходит' }}
						</span>
						<span v-else class="aipick__ver aipick__ver--unknown">версия не указана</span>
					</button>
					<p v-if="instances.length === 0" class="aipick__empty">
						Сборок нет — сначала создай одну в лаунчере.
					</p>
				</div>
				<p v-if="warned" class="aipick__warn">
					Версия файла не совпадает с версией сборки — мод может не загрузиться или крашнуть игру.
					Нажми ещё раз, чтобы установить всё равно.
				</p>
			</template>

			<template v-else-if="inspection?.kind === 'build'">
				<p class="aipick__hint">Это готовая сборка (.mrpack) — она ставится как новая сборка:</p>
				<button
					type="button"
					class="aipick__install-all"
					:disabled="busy"
					@click="
						() =>
							performInstall(
								{ id: '', name: '', game_version: '', loader: '' } as PickerInstance,
								null,
							)
					"
				>
					<PackageIcon />
					{{ busy ? 'Устанавливаю…' : 'Установить как новую сборку' }}
				</button>
			</template>

			<template v-else-if="!loading">
				<p class="aipick__hint">
					Это не мод, шейдер, ресурс-пак, датапак или сборка — в лаунчер такое не ставится.
				</p>
				<button type="button" class="aipick__install-all" :disabled="busy" @click="saveToFolder">
					{{ busy ? 'Сохраняю…' : 'Сохранить в папку…' }}
				</button>
			</template>

			<template v-if="worldStage">
				<p class="aipick__hint">Выбери мир для датапака («{{ worldInstance?.name }}»):</p>
				<div class="aipick__list">
					<button
						v-for="world in worlds"
						:key="world.path"
						type="button"
						class="aipick__row"
						:disabled="busy || worldsLoading"
						@click="() => worldInstance && performInstall(worldInstance, world)"
					>
						<span class="aipick__row-body">
							<span class="aipick__row-name">{{ world.name }}</span>
							<span class="aipick__row-sub">выживание · datapacks/{{ world.name }}</span>
						</span>
					</button>
					<p v-if="!worldsLoading && worlds.length === 0" class="aipick__empty">
						В этой сборке нет одиночных миров — запусти игру и создай мир, потом повтори.
					</p>
				</div>
			</template>

			<p v-if="errorText" class="aipick__error">{{ errorText }}</p>
		</div>
	</div>
</template>

<style scoped lang="scss">
.aipick-overlay {
	position: fixed;
	inset: 0;
	z-index: 60;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(0, 0, 0, 0.55);
	padding: 1rem;
}

.aipick {
	display: flex;
	flex-direction: column;
	gap: 0.6rem;
	width: min(30rem, 100%);
	max-height: min(32rem, 90vh);
	overflow: auto;
	border-radius: 1rem;
	background: var(--color-raised-bg);
	color: var(--color-base);
	padding: 1rem;
	box-shadow: 0 12px 40px rgba(0, 0, 0, 0.35);
}

.aipick__head {
	display: flex;
	align-items: center;
	gap: 0.6rem;
}

.aipick__icon {
	width: 2.4rem;
	height: 2.4rem;
	shrink: 0;
}

.aipick__titles {
	flex-grow: 1;
	min-width: 0;
}

.aipick__title {
	margin: 0;
	font-weight: 600;
	color: var(--color-contrast);
	overflow-wrap: anywhere;
}

.aipick__meta {
	margin: 0.15rem 0 0;
	font-size: 0.75rem;
	color: var(--color-secondary);
}

.aipick__kind {
	font-weight: 600;
	color: var(--color-brand);
}

.aipick__close {
	border: none;
	background: transparent;
	color: var(--color-secondary);
	cursor: pointer;
	padding: 0.2rem;
	border-radius: 0.4rem;

	&:hover {
		color: var(--color-contrast);
	}
}

.aipick__hint {
	margin: 0.2rem 0 0;
	font-size: 0.85rem;
	color: var(--color-secondary);
}

.aipick__note {
	margin: 0;
	font-size: 0.75rem;
	color: var(--color-secondary);
}

.aipick__issue {
	margin: 0;
	font-size: 0.75rem;
	color: var(--color-orange);
}

.aipick__list {
	display: flex;
	flex-direction: column;
	gap: 0.35rem;
	overflow: auto;
}

.aipick__row {
	display: flex;
	align-items: center;
	gap: 0.6rem;
	width: 100%;
	border: 1px solid var(--color-button-bg);
	background: var(--color-button-bg);
	color: var(--color-base);
	border-radius: 0.7rem;
	padding: 0.45rem 0.6rem;
	cursor: pointer;
	text-align: left;

	&:hover:not(:disabled) {
		border-color: var(--color-brand);
	}
}

.aipick__row-body {
	display: flex;
	flex-direction: column;
	min-width: 0;
	flex-grow: 1;
}

.aipick__row-name {
	font-weight: 600;
	color: var(--color-contrast);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.aipick__row-sub,
.aipick__row-range {
	font-size: 0.72rem;
	color: var(--color-secondary);
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.aipick__ver {
	shrink: 0;
	font-size: 0.72rem;
	font-weight: 600;
	color: var(--color-green);
}

.aipick__ver--bad {
	color: var(--color-red);
}

.aipick__ver--unknown {
	color: var(--color-secondary);
	font-weight: 500;
}

.aipick__warn {
	margin: 0;
	font-size: 0.8rem;
	font-weight: 600;
	color: var(--color-red);
	background: color-mix(in oklab, var(--color-red) 12%, transparent);
	border-radius: 0.6rem;
	padding: 0.5rem 0.7rem;
}

.aipick__error {
	margin: 0;
	font-size: 0.8rem;
	color: var(--color-red);
}

.aipick__empty {
	margin: 0;
	font-size: 0.8rem;
	color: var(--color-secondary);
}

.aipick__install-all {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 0.5rem;
	border: none;
	background: var(--color-brand);
	color: var(--color-brand-inverted);
	border-radius: 0.7rem;
	padding: 0.55rem 0.9rem;
	font-weight: 600;
	cursor: pointer;
}
</style>
