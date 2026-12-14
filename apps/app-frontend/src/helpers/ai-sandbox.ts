/**
 * The assistant's own corner of the disk: a sandbox folder it may read and
 * write freely (excluding executables - those it simply cannot make), and a
 * sessions folder where every conversation is kept, so nothing it learned is
 * lost when the launcher closes.
 *
 * Everything goes through plugin-fs, whose permissions the launcher narrows
 * to these folders plus the usual user directories - the assistant has no
 * way to spell a path outside them.
 */
import { invoke } from '@tauri-apps/api/core'
import { appDataDir } from '@tauri-apps/api/path'
import * as fs from '@tauri-apps/plugin-fs'
import { ref, watch } from 'vue'

import { errorText } from './ai-error-text'

const SANDBOX_DIR = 'portalrinth-sandbox'
const SESSIONS_DIR = 'ai-sessions'

let rootPromise: Promise<string> | null = null

function root(): Promise<string> {
	if (!rootPromise) {
		rootPromise = appDataDir().then((base) => joinPath(base, SANDBOX_DIR))
	}
	return rootPromise
}

function sessionsRoot(): Promise<string> {
	return appDataDir().then((base) => joinPath(base, SESSIONS_DIR))
}

/** Windows-safe join that never reaches for the platform's own path API. */
function joinPath(base: string, ...parts: string[]): string {
	const separator = base.includes('\\') ? '\\' : '/'
	let result = base.replace(/[\\/]+$/, '')
	for (const part of parts) {
		result += separator + part
	}
	return result
}

/** Resolves a sandbox-relative path, refusing anything that climbs out. */
async function resolveIn(rel: string, base: Promise<string>): Promise<string> {
	const rootPath = await base
	const parts = String(rel || '')
		.replace(/\\/g, '/')
		.split('/')
		.filter((part) => part.length > 0 && part !== '.')
	if (parts.includes('..')) throw new Error('Путь не может выходить из песочницы')
	return parts.length === 0 ? rootPath : joinPath(rootPath, ...parts)
}

// ---- Per-turn activity -----------------------------------------------------

export interface FileChange {
	path: string
	added: number
	removed: number
}

export interface SandboxStats {
	commands: number
	filesCreated: string[]
	filesChanged: FileChange[]
}

const stats = ref<SandboxStats>({ commands: 0, filesCreated: [], filesChanged: [] })

/** Fresh counters for a new assistant turn. */
export function resetSandboxStats(): void {
	stats.value = { commands: 0, filesCreated: [], filesChanged: [] }
}

export function sandboxStatsSnapshot(): SandboxStats {
	return {
		commands: stats.value.commands,
		filesCreated: [...stats.value.filesCreated],
		filesChanged: stats.value.filesChanged.map((change) => ({ ...change })),
	}
}

function countCommand(): void {
	stats.value = { ...stats.value, commands: stats.value.commands + 1 }
}

// ---- Known contents, for +/- diffs -----------------------------------------

const knownContents = new Map<string, string>()
/** Сколько символов каждого файла ИИ реально видел (выдача чтения обрезана). */
const seenContents = new Map<string, number>()
const SANDBOX_READ_CAP = 24000

function countLines(text: string): number {
	return text.length === 0 ? 0 : text.split('\n').length
}

function diffLines(before: string, after: string): { added: number; removed: number } {
	const oldLines = before.split('\n')
	const newLines = after.split('\n')
	const oldSet = new Map<string, number>()
	for (const line of oldLines) oldSet.set(line, (oldSet.get(line) ?? 0) + 1)
	let added = 0
	for (const line of newLines) {
		const left = oldSet.get(line) ?? 0
		if (left > 0) oldSet.set(line, left - 1)
		else added++
	}
	let removed = 0
	for (const left of oldSet.values()) removed += left
	return { added, removed }
}

// ---- The tools themselves --------------------------------------------------

export async function sandboxList(rel = ''): Promise<string> {
	countCommand()
	const dir = await resolveIn(rel, root())
	await fs.mkdir(dir, { recursive: true }).catch(() => {})
	const entries = await fs.readDir(dir)
	if (entries.length === 0) return 'Песочница: папка пуста'
	const lines = entries
		.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory))
		.map((entry) =>
			entry.isDirectory ? `${entry.name}/` : `${entry.name} (${entry.size ?? 0} байт)`,
		)
	return `Песочница ${rel || '/'}:\n${lines.join('\n')}`
}

export async function sandboxRead(rel: string): Promise<string> {
	countCommand()
	const path = await resolveIn(rel, root())
	const text = await fs.readTextFile(path)
	knownContents.set(norm(rel), text)
	// Что ИИ реально видел: выдача обрезается, и запись без хвоста стёрла бы
	// файл — гвард в sandboxWrite сверяется с этой отметкой.
	seenContents.set(norm(rel), Math.min(text.length, SANDBOX_READ_CAP))
	return text.length > SANDBOX_READ_CAP
		? `${text.slice(0, SANDBOX_READ_CAP)}\n…(обрезано, читай дальше через head/tail)`
		: text
}

function norm(rel: string): string {
	return String(rel || '')
		.replace(/\\/g, '/')
		.replace(/^\/+/, '')
		.toLowerCase()
}

/**
 * Writes a text file into the sandbox. Executables cannot be produced here:
 * the tools only ever write text, so whatever the assistant builds is data
 * or code the launcher itself displays.
 */
export async function sandboxWrite(rel: string, content: string): Promise<string> {
	countCommand()
	const path = await resolveIn(rel, root())
	await fs
		.mkdir(path.slice(0, Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))), {
			recursive: true,
		})
		.catch(() => {})
	const key = norm(rel)
	const before = knownContents.get(key)
	if (before === undefined) {
		try {
			knownContents.set(key, await fs.readTextFile(path))
		} catch {
			knownContents.set(key, '')
		}
	}
	const previous = knownContents.get(key) ?? ''
	// Запись ровно того же текста - не работа: «изменён файл (+0/−0)»
	// читалось как успех, хотя в файле ничего не поменялось. Честный отказ:
	// «выполнено» нельзя заработать пустой перезаписью.
	if (previous === content) {
		return `СТОП: ${rel} уже содержит ровно этот текст — запись ничего не меняет. «Выполнено» так не закрывается: перечитай файл и внеси НАСТОЯЩИЕ правки, либо переходи к следующему шагу работы.`
	}
	// Урезающая запись файла, чей хвост ИИ не видел (чтение обрезано, а
	// содержимое он не создавал сам), стёрла бы текст молча — не даём.
	const seen = seenContents.get(key)
	if (
		previous.length > content.length + 200 &&
		(seen === undefined || seen.length < previous.length - 200)
	) {
		return `СТОП: в ${rel} сейчас ${previous.length} символов, ты пишешь ${content.length}, а видел только ${seen ?? 0}. Файл НЕ тронут: дочитай его (head/tail), собери укороченную версию в НОВОМ файле или запиши полный текст.`
	}
	await fs.writeTextFile(path, content)
	knownContents.set(key, content)
	seenContents.set(key, content.length)
	const { added, removed } = diffLines(previous, content)
	const created = previous === ''
	if (created) {
		if (!stats.value.filesCreated.includes(rel)) {
			stats.value = {
				...stats.value,
				filesCreated: [...stats.value.filesCreated, rel],
			}
		}
	} else if (added > 0 || removed > 0) {
		const existing = stats.value.filesChanged.find((change) => change.path === rel)
		const change = { path: rel, added, removed }
		stats.value = {
			...stats.value,
			filesChanged: existing
				? stats.value.filesChanged.map((c) => (c.path === rel ? change : c))
				: [...stats.value.filesChanged, change],
		}
	}
	const verb = created
		? `сгенерирован файл ${rel} (${countLines(content)} строк)`
		: `изменён файл ${rel} (+${added}/−${removed})`
	return verb
}

function registerChange(rel: string, added: number, removed: number, created: boolean): void {
	if (created) {
		if (!stats.value.filesCreated.includes(rel)) {
			stats.value = {
				...stats.value,
				filesCreated: [...stats.value.filesCreated, rel],
			}
		}
		return
	}
	const existing = stats.value.filesChanged.find((change) => change.path === rel)
	const change = { path: rel, added, removed }
	stats.value = existing
		? {
				...stats.value,
				filesChanged: stats.value.filesChanged.map((c) => (c.path === rel ? change : c)),
			}
		: { ...stats.value, filesChanged: [...stats.value.filesChanged, change] }
}

/** Правка бинарного файла (редактор текстур): диффа в строках нет, но файл
 * честно попадает в отчёт хода и в «Незаконченные» при обрыве. */
export function noteSandboxBinaryChange(rel: string, created: boolean): void {
	registerChange(rel, created ? 0 : 1, created ? 0 : 1, created)
}

/**
 * Точечная правка текстового файла - «найти и заменить» как у больших
 * редакторов кода: файл не перечитывается целиком и не переписывается,
 * меняется ровно один уникальный фрагмент. Пустая правка («старый» равен
 * «новому») отклоняется так же, как пустая запись: «выполнено» нельзя
 * закрыть правкой, которая ничего не меняет.
 */
export async function sandboxEdit(
	rel: string,
	anchor: string,
	replacement: string,
): Promise<string> {
	countCommand()
	if (anchor === replacement) {
		return 'СТОП: «старый» и «новый» фрагменты одинаковы - это пустая правка. «Выполнено» так не закрывается: внеси НАСТОЯЩЕЕ изменение или переходи к следующему шагу.'
	}
	const path = await resolveIn(rel, root())
	let text: string
	try {
		text = await fs.readTextFile(path)
	} catch {
		return `Файла ${rel} в песочнице нет - создай его через <<sandbox_write|${rel}::...>>`
	}
	const occurrences = text.split(anchor).length - 1
	if (occurrences === 0) {
		return `СТОП: фрагмент не найден в ${rel} - файл НЕ тронут. Перечитай его (cat) и скопируй «старый» фрагмент точь-в-точь, с отступами и пробелами.`
	}
	if (occurrences > 1) {
		return `СТОП: фрагмент встречается в ${rel} ${occurrences} раза - неясно, какое именно место менять, файл НЕ тронут. Добавь в «старый» соседние строки, чтобы он стал уникальным.`
	}
	const updated = text.replace(anchor, replacement)
	const key = norm(rel)
	knownContents.set(key, updated)
	seenContents.set(key, updated.length)
	await fs.writeTextFile(path, updated)
	const { added, removed } = diffLines(text, updated)
	registerChange(rel, added, removed, false)
	return `изменён файл ${rel} (+${added}/−${removed}) - точечная правка, остальной текст не тронут`
}

/** Binary writes come straight from downloads (e.g. a background picture). */
export async function sandboxWriteBinary(rel: string, bytes: Uint8Array): Promise<string> {
	countCommand()
	const path = await resolveIn(rel, root())
	await fs.writeFile(path, bytes)
	knownContents.delete(norm(rel))
	return path
}

/** Reads a sandbox image back as a data URL, for previews in the chat. */
export async function sandboxReadDataUrl(rel: string): Promise<string> {
	const path = await resolveIn(rel, root())
	const bytes = new Uint8Array(await fs.readFile(path))
	const extension = (rel.split('.').pop() ?? 'png').toLowerCase()
	const mime = extension === 'jpg' ? 'jpeg' : extension === 'webp' ? 'webp' : 'png'
	return `data:image/${mime};base64,${bytesToBase64(bytes)}`
}

/** The absolute path of a sandbox file - for commands that live outside
 * the sandbox plugin (e.g. installing a built .jar into an instance). */
export async function sandboxAbsolutePath(rel: string): Promise<string> {
	return resolveIn(rel.trim(), root())
}

export async function sandboxDelete(rel: string): Promise<string> {
	countCommand()
	const path = await resolveIn(rel, root())
	await fs.remove(path, { recursive: true })
	knownContents.delete(norm(rel))
	return `удалено: ${rel}`
}

// ---- The built-in archiver -------------------------------------------------

const ARCHIVE_EXTENSIONS = /\.(zip|jar|7z)$/i

/**
 * Packs files or folders of the sandbox into an archive. The format follows
 * the destination's extension - .zip, .jar (a zip by another name, so the
 * assistant can ship a working mod) or .7z, handled by the built-in 7-zip.
 */
export async function sandboxPack(sources: string[], archiveRel: string): Promise<string> {
	countCommand()
	const trimmed = sources.map((source) => source.trim()).filter(Boolean)
	if (!archiveRel.trim() || !ARCHIVE_EXTENSIONS.test(archiveRel.trim())) {
		return 'Имя архива должно заканчиваться на .zip, .jar или .7z'
	}
	if (trimmed.length === 0) return 'Укажите, что упаковать'
	const archivePath = await resolveIn(archiveRel, root())
	const absolute: string[] = []
	for (const source of trimmed) {
		absolute.push(await resolveIn(source, root()))
	}
	try {
		const result = (await invoke('plugin:portalrinth-archiver|archiver_pack', {
			sources: absolute,
			dest: archivePath,
		})) as string
		// Готовый пак (мод-архив, шейдер, ресурс-пак) уходит игроку как вложение
		// с кнопкой «Установить» — чат разберёт файл сам и поставит в сборку.
		if (/\.(zip|jar)$/i.test(archiveRel.trim())) {
			const name = archiveRel.trim().split('/').pop() ?? archiveRel.trim()
			const size = await fs
				.stat(archivePath)
				.then((info) => (info.size ? Number(info.size) : undefined))
				.catch(() => undefined)
			return `${result}@@FILE@@${JSON.stringify({ path: archiveRel.trim(), name, size })}`
		}
		return result
	} catch (error) {
		return `Архив не получился: ${errorText(error).slice(0, 300)}`
	}
}

/** Unpacks an archive of the sandbox into a folder of the sandbox. */
export async function sandboxUnpack(archiveRel: string, destRel: string): Promise<string> {
	countCommand()
	const archive = archiveRel.trim()
	if (!archive) return 'Укажите архив'
	if (!ARCHIVE_EXTENSIONS.test(archive)) {
		return 'Умею распаковывать только .zip, .jar и .7z'
	}
	const dest = destRel.trim() || archive.replace(ARCHIVE_EXTENSIONS, '')
	const archivePath = await resolveIn(archive, root())
	const destPath = await resolveIn(dest, root())
	try {
		return await invoke('plugin:portalrinth-archiver|archiver_unpack', {
			archive: archivePath,
			destDir: destPath,
		})
	} catch (error) {
		return `Распаковка не удалась: ${errorText(error).slice(0, 300)}`
	}
}

/** Shows a sandbox file or folder in the system file manager. */
export async function sandboxReveal(rel: string): Promise<string> {
	countCommand()
	const target = rel.trim()
	if (!target) return 'Укажите путь'
	try {
		await invoke('plugin:portalrinth-archiver|archiver_reveal', {
			path: await resolveIn(target, root()),
		})
		return `открыл папку: ${target}`
	} catch (error) {
		return `Папку не открыть: ${errorText(error).slice(0, 300)}`
	}
}

/** The Java a Minecraft version runs on: class files newer than it do not load. */
export function javaReleaseFor(gameVersion: string): number | undefined {
	const match = gameVersion.trim().match(/^(\d+)\.(\d+)(?:\.(\d+))?/)
	if (!match) return undefined
	const [major, minor, patch] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
	if (major >= 26) return 25
	if (major !== 1) return undefined
	if (minor < 17) return 8
	if (minor === 17) return 16
	if (minor < 20 || (minor === 20 && patch < 5)) return 17
	return 21
}

/** Compiles every .java under a sandbox folder into a real .jar. */
export async function sandboxCompileJava(
	sourceRel: string,
	jarRel: string,
	gameVersion = '',
): Promise<string> {
	countCommand()
	const source = sourceRel.trim()
	const jar = jarRel.trim()
	if (!source || !jar) return 'Формат: <<launcher_compile_java|папка-с-кодом::мод.jar>>'
	if (!/\.jar$/i.test(jar)) return 'Результат должен быть .jar'
	try {
		return await invoke('plugin:portalrinth-archiver|archiver_compile_java', {
			sourceDir: await resolveIn(source, root()),
			outputJar: await resolveIn(jar, root()),
			release: javaReleaseFor(gameVersion) ?? null,
		})
	} catch (error) {
		return `Компиляция не удалась: ${errorText(error).slice(0, 600)}`
	}
}

/** The newest Java 17+ the launcher already knows: Gradle runs on it. The
 * launcher's Java settings are only read, never changed. */
async function gradleJavaPath(): Promise<string | null> {
	try {
		const { get_java_versions } = await import('./jre.js')
		const versions = (await get_java_versions()) as Record<
			string,
			{ parsed_version?: number; path?: string }
		>
		const best = Object.entries(versions ?? {})
			.map(([major, java]) => ({ major: Number(major) || 0, path: java?.path ?? '' }))
			.filter((java) => java.path && java.major >= 17)
			.sort((a, b) => b.major - a.major)[0]
		return best?.path ?? null
	} catch {
		return null
	}
}

export async function sandboxGradleBuild(projectRel: string, tasks = ''): Promise<string> {
	countCommand()
	const project = projectRel.trim()
	if (!project) return 'Формат: <<launcher_gradle_build|папка-проекта::задачи>>'
	try {
		return await invoke('plugin:portalrinth-gradle|gradle_build', {
			projectDir: await resolveIn(project, root()),
			tasks: tasks.trim() || null,
			javaPath: await gradleJavaPath(),
		})
	} catch (error) {
		return `Сборка Gradle не удалась: ${errorText(error).slice(0, 1500)}`
	}
}

export interface GradleStatus {
	installed: boolean
	version: string
	bytes: number
}

export function gradleStatus(): Promise<GradleStatus> {
	return invoke('plugin:portalrinth-gradle|gradle_status')
}

export function gradleRemove(): Promise<void> {
	return invoke('plugin:portalrinth-gradle|gradle_remove')
}

// ---- The little shell ------------------------------------------------------

/**
 * The assistant's bash. Not a real shell - nothing here can start a process
 * - but the familiar commands over the sandbox's files: ls, cd, cat, echo
 * with redirection, mkdir, rm, cp, mv, touch, head, tail, wc, find, grep,
 * tree. Commands chain with `&&`, output lands in a file with `>` or `>>`.
 */
let shellCwd = ''

function resolveWithCwd(rel: string): Promise<string> {
	const trimmed = rel.trim().replace(/^\/+/, '')
	if (!trimmed || trimmed === '~') return resolveIn(shellCwd, root())
	if (trimmed === '.') return resolveIn(shellCwd, root())
	return resolveIn(shellCwd ? `${shellCwd}/${trimmed}` : trimmed, root())
}

function relWithCwd(rel: string): string {
	const trimmed = rel.trim().replace(/^\/+/, '')
	if (!trimmed || trimmed === '~') return shellCwd
	if (!shellCwd) return trimmed
	return `${shellCwd}/${trimmed}`
}

async function isDir(abs: string): Promise<boolean> {
	try {
		return (await fs.stat(abs)).isDirectory ?? false
	} catch {
		return false
	}
}

async function listOne(rel: string, long: boolean): Promise<string> {
	const abs = await resolveWithCwd(rel)
	if (!(await pathExists(relWithCwd(rel)))) throw new Error(`ls: нет такого пути: ${rel}`)
	if (!(await isDir(abs))) return rel
	const entries = await fs.readDir(abs)
	const sorted = entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory))
	if (!long)
		return sorted.map((entry) => (entry.isDirectory ? `${entry.name}/` : entry.name)).join('  ')
	return sorted
		.map((entry) => (entry.isDirectory ? `${entry.name}/` : `${entry.name} (${entry.size ?? 0} Б)`))
		.join('\n')
}

async function treeOf(rel: string, depth: number): Promise<string> {
	const lines: string[] = [`${relWithCwd(rel) || '/'}`]
	async function walk(dirRel: string, level: number): Promise<void> {
		if (level > depth) return
		const abs = await resolveWithCwd(dirRel)
		const entries = await fs.readDir(abs)
		entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory))
		for (const entry of entries) {
			lines.push(`${'  '.repeat(level)}${entry.isDirectory ? '├─ ' : '├─ '}${entry.name}`)
			if (entry.isDirectory) {
				await walk(dirRel ? `${dirRel}/${entry.name}` : entry.name, level + 1)
			}
		}
	}
	await walk(rel.trim(), 1)
	return lines.slice(0, 120).join('\n')
}

function splitArgs(input: string): string[] {
	const args: string[] = []
	let current = ''
	let quote: string | null = null
	for (const char of input) {
		if (quote) {
			if (char === quote) quote = null
			else current += char
		} else if (char === '"' || char === "'") {
			quote = char
		} else if (/\s/.test(char)) {
			if (current) args.push(current)
			current = ''
		} else {
			current += char
		}
	}
	if (current) args.push(current)
	return args
}

async function runOne(raw: string): Promise<string> {
	// Redirection first: the last > or >> sends output to a file.
	let redirect: { file: string; append: boolean } | null = null
	let line = raw.trim()
	const appendMatch = line.match(/>>\s*(\S+)\s*$/)
	const writeMatch = line.match(/>\s*(\S+)\s*$/)
	if (appendMatch) {
		redirect = { file: appendMatch[1], append: true }
		line = line.slice(0, appendMatch.index ?? line.length).trim()
	} else if (writeMatch && line.startsWith('echo ')) {
		redirect = { file: writeMatch[1], append: false }
		line = line.slice(0, writeMatch.index ?? line.length).trim()
	}
	const parts = splitArgs(line)
	const cmd = parts.shift() ?? ''
	switch (cmd) {
		case 'pwd':
			return `/${relWithCwd('')}`
		case 'cd': {
			const target = parts[0] ?? ''
			const abs = await resolveWithCwd(target)
			if (!(await pathExists(relWithCwd(target)))) throw new Error(`cd: нет такого пути: ${target}`)
			if (!(await isDir(abs))) throw new Error(`cd: это не папка: ${target}`)
			shellCwd = relWithCwd(target)
			return `/${shellCwd}`
		}
		case 'ls':
			return await listOne(parts.filter((a) => !a.startsWith('-'))[0] ?? '', parts.includes('-l'))
		case 'cat': {
			if (!parts[0]) throw new Error('cat: укажите файл')
			return (await sandboxRead(relWithCwd(parts[0]))).replace(/\n…\(обрезано\)$/, '')
		}
		case 'head':
		case 'tail': {
			const count = parts.includes('-n') ? Number(parts[parts.indexOf('-n') + 1]) || 10 : 10
			const file = parts.filter((a) => !a.startsWith('-') && a !== String(count))[0] ?? ''
			if (!file) throw new Error(`${cmd}: укажите файл`)
			const text = await sandboxRead(relWithCwd(file))
			const lines = text.split('\n')
			return (cmd === 'head' ? lines.slice(0, count) : lines.slice(-count)).join('\n')
		}
		case 'wc': {
			const file = parts.filter((a) => !a.startsWith('-'))[0] ?? ''
			if (!file) throw new Error('wc: укажите файл')
			const text = await sandboxRead(relWithCwd(file))
			return `${text.split('\n').length} строк, ${text.split(/\s+/).filter(Boolean).length} слов, ${text.length} символов`
		}
		case 'echo': {
			const text = parts.join(' ').replace(/^["']|["']$/g, '')
			if (redirect) {
				const target = relWithCwd(redirect.file)
				let previous = ''
				if (redirect.append) {
					try {
						previous = await sandboxRead(target)
					} catch {
						previous = ''
					}
				}
				return await sandboxWrite(target, previous + (previous ? '\n' : '') + text)
			}
			return text
		}
		case 'touch': {
			if (!parts[0]) throw new Error('touch: укажите файл')
			const target = relWithCwd(parts[0])
			if (await pathExists(target)) return `${parts[0]} уже есть`
			return await sandboxWrite(target, '')
		}
		case 'mkdir': {
			const target = parts.filter((a) => !a.startsWith('-'))[0] ?? ''
			if (!target) throw new Error('mkdir: укажите папку')
			const abs = await resolveWithCwd(target)
			await fs.mkdir(abs, { recursive: true })
			return `папка создана: ${relWithCwd(target)}`
		}
		case 'rm': {
			const target = parts.filter((a) => !a.startsWith('-'))[0] ?? ''
			if (!target) throw new Error('rm: укажите путь')
			return await sandboxDelete(relWithCwd(target))
		}
		case 'cp':
		case 'mv': {
			const from = parts[0] ?? ''
			const to = parts[1] ?? ''
			if (!from || !to) throw new Error(`${cmd}: укажите откуда и куда`)
			const fromAbs = await resolveWithCwd(from)
			const toRel = relWithCwd(to)
			const toAbs = await resolveWithCwd(to)
			if (await isDir(toAbs)) throw new Error(`${cmd}: цель - папка, укажите имя файла`)
			if (cmd === 'cp') {
				await fs.copyFile(fromAbs, toAbs)
				return `скопировано: ${relWithCwd(from)} → ${toRel}`
			}
			await fs.rename(fromAbs, toAbs)
			return `перемещено: ${relWithCwd(from)} → ${toRel}`
		}
		case 'find':
		case 'tree':
			return await treeOf(parts.filter((a) => !a.startsWith('-'))[0] ?? '', cmd === 'tree' ? 4 : 8)
		case 'grep': {
			const pattern = parts.filter((a) => !a.startsWith('-'))[0] ?? ''
			const file = parts.filter((a) => !a.startsWith('-'))[1] ?? ''
			if (!pattern || !file) throw new Error('grep: укажите образец и файл')
			const insensitive = parts.includes('-i')
			const regex = new RegExp(
				pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
				insensitive ? 'i' : '',
			)
			const text = await sandboxRead(relWithCwd(file))
			const hits = text.split('\n').filter((row) => regex.test(row))
			return hits.length > 0 ? hits.slice(0, 40).join('\n') : 'grep: совпадений нет'
		}
		default:
			throw new Error(
				`${cmd}: такой команды нет (умею: pwd, cd, ls, cat, head, tail, wc, echo, touch, mkdir, rm, cp, mv, find, tree, grep)`,
			)
	}
}

/**
 * Runs one shell line over the sandbox. `&&` chains commands; a failed
 * command stops the chain and reports why.
 */
export async function sandboxBash(command: string): Promise<string> {
	countCommand()
	const input = command.trim()
	if (!input) return 'Пустая команда'
	const segments = input
		.split('&&')
		.map((part) => part.trim())
		.filter(Boolean)
	const outputs: string[] = []
	try {
		for (const segment of segments) {
			outputs.push(await runOne(segment))
		}
	} catch (error) {
		outputs.push(`ошибка: ${String(error instanceof Error ? error.message : error).slice(0, 300)}`)
	}
	return outputs.join('\n')
}

// ---- The inbox -------------------------------------------------------------

const FORBIDDEN_ATTACHMENTS = /\.(exe|msi|bat|cmd|com|scr|sh|dll|so|apk|app|ps1|vbs|jar\.exe)$/i

/** What the inbox did with the player's attachments. */
export interface InboxResult {
	/** Exact sandbox paths of everything that made it into the inbox. */
	saved: string[]
	/** Names of files that stayed chat-only: no path, no bytes to copy. */
	chatOnly: string[]
	/** Executables refused, as everywhere else in the sandbox. */
	skipped: string[]
}

/** Decodes the base64 part of a data: url into raw bytes. */
function dataUrlToBytes(dataUrl: string): Uint8Array {
	const comma = dataUrl.indexOf(',')
	const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
	const binary = atob(base64)
	const bytes = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
	return bytes
}

/**
 * Copies the files the player attached into the sandbox's inbox folder, so
 * the assistant can read, unpack and rework them on every later turn - not
 * just the moment they arrived. Executables stay out, as everywhere else.
 * Files picked through the dialog carry a real path; pasted and dropped
 * ones only carry bytes - those are decoded straight into the inbox, so a
 * pasted screenshot lands in the sandbox just like a picked one.
 */
export async function inboxSave(files: AttachedFile[]): Promise<InboxResult> {
	const result: InboxResult = { saved: [], chatOnly: [], skipped: [] }
	for (const file of files) {
		if (FORBIDDEN_ATTACHMENTS.test(file.name)) {
			result.skipped.push(file.name)
			continue
		}
		const base = file.name
			.replace(/[^\p{L}\p{N}._ -]/gu, '_')
			.replace(/\s+/g, ' ')
			.trim()
		if (!base) continue
		const dot = base.lastIndexOf('.')
		const stem = dot > 0 ? base.slice(0, dot) : base
		const extension = dot > 0 ? base.slice(dot) : ''
		let rel = `inbox/${base}`
		let counter = 2
		while (await pathExists(rel)) {
			rel = `inbox/${stem} (${counter})${extension}`
			counter++
		}
		try {
			if (file.path) {
				const bytes = await fs.readFile(file.path)
				await sandboxWriteBinary(rel, bytes)
				result.saved.push(rel)
			} else if (file.dataUrl) {
				await sandboxWriteBinary(rel, dataUrlToBytes(file.dataUrl))
				result.saved.push(rel)
			} else if (file.text !== undefined) {
				await sandboxWrite(rel, file.text)
				result.saved.push(rel)
			} else {
				result.chatOnly.push(file.name)
			}
		} catch {
			/* outside the file scope or unreadable - the chat copy is still there */
			result.chatOnly.push(file.name)
		}
	}
	return result
}

async function pathExists(rel: string): Promise<boolean> {
	try {
		return await fs.exists(await resolveIn(rel, root()))
	} catch {
		return false
	}
}

// ---- Sessions --------------------------------------------------------------

export interface StoredSession {
	id: string
	started: number
	updated: number
	messages: unknown[]
}

const SESSION_KEY = 'portalrinth-ai-session'

function storedSessionId(): string | null {
	try {
		return localStorage.getItem(SESSION_KEY)
	} catch {
		return null
	}
}

/** The open chat's id survives a restart together with its messages: a
    fresh id over the old messages used to save them as a second copy, and a
    chat deleted from history came back on the next message. */
export const currentSessionId = ref<string>(
	storedSessionId() ?? `session-${new Date().toISOString().replace(/[:.]/g, '-')}`,
)

watch(currentSessionId, (id) => {
	try {
		localStorage.setItem(SESSION_KEY, id)
	} catch {
		/* a full quota only costs the id after a restart */
	}
})

export function startNewSession(): void {
	currentSessionId.value = `session-${new Date().toISOString().replace(/[:.]/g, '-')}`
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
/** Chats erased this run: a save already in flight must not bring them back. */
const erasedSessions = new Set<string>()

/** Persists the conversation into the sessions folder, debounced. */
export function saveSession(messages: unknown[]): void {
	clearTimeout(saveTimer)
	const id = currentSessionId.value
	if (erasedSessions.has(id)) return
	try {
		localStorage.setItem(SESSION_KEY, id)
	} catch {
		/* see currentSessionId */
	}
	saveTimer = setTimeout(async () => {
		try {
			const dir = await sessionsRoot()
			await fs.mkdir(dir, { recursive: true }).catch(() => {})
			if (erasedSessions.has(id)) return
			const session: StoredSession = {
				id,
				started: Date.now(),
				updated: Date.now(),
				messages,
			}
			await fs.writeTextFile(joinPath(dir, `${id}.json`), JSON.stringify(session, null, '\t'))
		} catch {
			/* a lost save is never worth a crash */
		}
	}, 800)
}

export async function readLatestSession(): Promise<StoredSession | null> {
	try {
		const dir = await sessionsRoot()
		const entries = (await fs.readDir(dir))
			.filter(
				(entry) => entry.name?.endsWith('.json') && !erasedSessions.has(entry.name.slice(0, -5)),
			)
			.sort((a, b) => (b.name ?? '').localeCompare(a.name ?? ''))
		if (entries.length === 0) return null
		const text = await fs.readTextFile(joinPath(dir, entries[0].name ?? ''))
		return JSON.parse(text) as StoredSession
	} catch {
		return null
	}
}

export async function readSessionsOverview(limit = 8): Promise<string> {
	try {
		const dir = await sessionsRoot()
		const entries = (await fs.readDir(dir))
			.filter((entry) => entry.name?.endsWith('.json'))
			.sort((a, b) => (b.name ?? '').localeCompare(a.name ?? ''))
			.slice(0, limit)
		if (entries.length === 0) return 'Прошлых сессий пока нет'
		const lines: string[] = []
		for (const entry of entries) {
			try {
				const session = JSON.parse(
					await fs.readTextFile(joinPath(dir, entry.name ?? '')),
				) as StoredSession
				const firstUser = session.messages?.find(
					(message) =>
						typeof message === 'object' &&
						message !== null &&
						(message as { role?: string }).role === 'user',
				) as { content?: string } | undefined
				lines.push(
					`${session.id}: ${session.messages?.length ?? 0} сообщений; началось с «${(firstUser?.content ?? '').slice(0, 80)}»`,
				)
			} catch {
				lines.push(`${entry.name}: файл повреждён`)
			}
		}
		return lines.join('\n')
	} catch {
		return 'Прошлых сессий пока нет'
	}
}

/** Marks the current conversation read on disk and opens a fresh one. */
export function forgetSessions(): void {
	startNewSession()
}

/** One row of the chat-history picker: newest first. */
export interface SessionMeta {
	id: string
	updated: number
	count: number
	preview: string
}

/** Lists saved conversations for the history panel, newest first. */
export async function listSessions(limit = 30): Promise<SessionMeta[]> {
	try {
		const dir = await sessionsRoot()
		const entries = (await fs.readDir(dir))
			.filter(
				(entry) => entry.name?.endsWith('.json') && !erasedSessions.has(entry.name.slice(0, -5)),
			)
			.sort((a, b) => (b.name ?? '').localeCompare(a.name ?? ''))
			.slice(0, limit)
		const found: SessionMeta[] = []
		for (const entry of entries) {
			try {
				const session = JSON.parse(
					await fs.readTextFile(joinPath(dir, entry.name ?? '')),
				) as StoredSession
				const firstUser = session.messages?.find(
					(message) =>
						typeof message === 'object' &&
						message !== null &&
						(message as { role?: string }).role === 'user',
				) as { content?: string } | undefined
				found.push({
					id: session.id,
					updated: session.updated ?? session.started ?? 0,
					count: session.messages?.length ?? 0,
					preview: (firstUser?.content ?? '').replace(/\s+/g, ' ').slice(0, 90),
				})
			} catch {
				/* a broken file simply does not get listed */
			}
		}
		return found
	} catch {
		return []
	}
}

/** Reads one saved conversation back by id. */
export async function readSession(id: string): Promise<StoredSession | null> {
	try {
		const dir = await sessionsRoot()
		const text = await fs.readTextFile(joinPath(dir, `${id}.json`))
		return JSON.parse(text) as StoredSession
	} catch {
		return null
	}
}

// ---- Deleting a chat --------------------------------------------------------
//
// One press of the trash icon and the conversation is gone: the file is
// erased (with any trash-folder leftover from older versions), no recycling
// step, no second confirmation press.

/** Erases a saved conversation for good. Idempotent; deleting the current
    conversation also cancels its pending debounced save, so the file does
    not come back a second later. */
export async function deleteSessionForever(id: string): Promise<void> {
	erasedSessions.add(id)
	if (currentSessionId.value === id) clearTimeout(saveTimer)
	const dir = await sessionsRoot()
	const file = joinPath(dir, `${id}.json`)
	await fs.remove(file, { recursive: true }).catch(() => {})
	// A write that was already on its way lands a moment later: sweep again.
	setTimeout(() => void fs.remove(file, { recursive: true }).catch(() => {}), 1500)
	// Leftovers of the old recycle-bin flow are cleaned out too.
	await fs.remove(joinPath(dir, 'trash', `${id}.json`), { recursive: true }).catch(() => {})
}

// ---- Attached files --------------------------------------------------------

export interface AttachedFile {
	name: string
	size: number
	/** 'image' previews inline and can be sent to a vision model. */
	kind: 'image' | 'text' | 'file'
	dataUrl?: string
	text?: string
	/** Where the file came from, so the inbox can copy it into the sandbox. */
	path?: string
}

const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp']
const TEXT_EXTENSIONS = [
	'txt',
	'log',
	'json',
	'js',
	'ts',
	'vue',
	'css',
	'scss',
	'html',
	'md',
	'py',
	'java',
	'kt',
	'gradle',
	'toml',
	'yaml',
	'yml',
	'cfg',
	'ini',
	'csv',
	'mcmeta',
]

export async function attachFromPaths(paths: string[]): Promise<AttachedFile[]> {
	const attached: AttachedFile[] = []
	for (const path of paths) {
		const name = path.split(/[\\/]/).pop() ?? path
		const extension = (name.split('.').pop() ?? '').toLowerCase()
		try {
			const info = await fs.stat(path)
			const size = info.size ?? 0
			if (IMAGE_EXTENSIONS.includes(extension)) {
				const bytes = await fs.readFile(path)
				attached.push({
					name,
					size,
					kind: 'image',
					path,
					dataUrl: `data:image/${extension === 'jpg' ? 'jpeg' : extension};base64,${bytesToBase64(bytes)}`,
				})
			} else if (TEXT_EXTENSIONS.includes(extension) || size < 2000000) {
				const text = await fs.readTextFile(path)
				attached.push({
					name,
					size,
					kind: 'text',
					path,
					text: text.length > 120000 ? `${text.slice(0, 120000)}\n…` : text,
				})
			} else {
				attached.push({ name, size, kind: 'file', path })
			}
		} catch (error) {
			attached.push({ name, size: 0, kind: 'file' })
			void error
		}
	}
	return attached
}

export function bytesToBase64(bytes: Uint8Array): string {
	let binary = ''
	const chunk = 0x8000
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
	}
	return btoa(binary)
}

export function formatSize(size: number): string {
	if (size < 1024) return `${size} Б`
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} КБ`
	return `${(size / 1024 / 1024).toFixed(1)} МБ`
}
