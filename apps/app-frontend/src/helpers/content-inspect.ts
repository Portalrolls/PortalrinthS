/**
 * What a content file really is, read straight out of its archive: the same
 * picture Modrinth draws for a project, but assembled locally from the bytes
 * the player already has. A .jar says its name and Minecraft range through
 * fabric.mod.json / mods.toml; a pack says it through pack.mcmeta; a shader
 * pack says it through shaders/. The launcher never guessed before - it
 * dropped files into folders by extension. This module is the difference
 * between "installing" and "installing correctly, with a warning first".
 */
import { invoke } from '@tauri-apps/api/core'
import { appDataDir } from '@tauri-apps/api/path'

import { readFolder } from './ai-portalus-tools'

export type LauncherContentKind =
	| 'mod'
	| 'shaderpack'
	| 'resourcepack'
	| 'datapack'
	| 'build'
	| 'unknown'

export interface ContentInspection {
	kind: LauncherContentKind
	title: string
	version: string
	iconDataUrl?: string
	/** The Minecraft range the file itself claims, e.g. ">=1.21.1" or "[1.20.1,)". */
	mcRange?: string
	/** pack.mcmeta format number, for packs. */
	packFormat?: number
	/** Human phrase of what versions a pack format covers, if we know it. */
	packFormatNote?: string
	/** Mod loader of a mod (fabric/forge/quilt/neoforge), or shader engine guess. */
	loader?: string
	/** Shader engines the pack claims (Iris / OptiFine). */
	engine?: string
	/** Modrinth/CurseForge build summary: how many files the pack installs. */
	buildFiles?: number
	issues?: string[]
}

const TEXT_DECODER = new TextDecoder()

/** pack.mcmeta format number → Minecraft releases, resource packs.
 * Sourced from minecraft.wiki/w/Pack_format. */
const RESOURCE_FORMATS: Record<number, string> = {
	6: '1.16.2–1.16.5',
	7: '1.17–1.17.1',
	8: '1.18–1.18.2',
	9: '1.19–1.19.2',
	12: '1.19.3',
	13: '1.19.4',
	15: '1.20–1.20.1',
	18: '1.20.2',
	22: '1.20.3–1.20.4',
	32: '1.20.5–1.20.6',
	34: '1.21–1.21.1',
	42: '1.21.2–1.21.3',
	46: '1.21.4',
	55: '1.21.5',
	63: '1.21.6',
	64: '1.21.7–1.21.8',
	69: '1.21.9–1.21.10',
	75: '1.21.11',
}

/** pack.mcmeta format number → Minecraft releases, data packs. */
const DATA_FORMATS: Record<number, string> = {
	6: '1.16.2–1.16.5',
	7: '1.17–1.17.1',
	8: '1.18–1.18.1',
	9: '1.18.2',
	10: '1.19–1.19.3',
	12: '1.19.4',
	15: '1.20–1.20.1',
	18: '1.20.2',
	26: '1.20.3–1.20.4',
	41: '1.20.5–1.20.6',
	48: '1.21–1.21.1',
	57: '1.21.2–1.21.3',
	61: '1.21.4',
	71: '1.21.5',
	80: '1.21.6',
	81: '1.21.7–1.21.8',
	88: '1.21.9–1.21.10',
	94: '1.21.11',
}

/** Concrete Minecraft versions a pack_format covers, for the honest
 * green/red version chip in the install picker. */
export function packFormatCover(
	format: number | undefined,
	kind: 'resourcepack' | 'datapack',
): string[] | null {
	if (format === undefined) return null
	const table = kind === 'datapack' ? DATA_FORMAT_VERSIONS : RESOURCE_FORMAT_VERSIONS
	return table[format] ?? null
}

const RESOURCE_FORMAT_VERSIONS: Record<number, string[]> = {
	6: ['1.16.2', '1.16.3', '1.16.4', '1.16.5'],
	7: ['1.17', '1.17.1'],
	8: ['1.18', '1.18.1', '1.18.2'],
	9: ['1.19', '1.19.1', '1.19.2'],
	12: ['1.19.3'],
	13: ['1.19.4'],
	15: ['1.20', '1.20.1'],
	18: ['1.20.2'],
	22: ['1.20.3', '1.20.4'],
	32: ['1.20.5', '1.20.6'],
	34: ['1.21', '1.21.1'],
	42: ['1.21.2', '1.21.3'],
	46: ['1.21.4'],
	55: ['1.21.5'],
	63: ['1.21.6'],
	64: ['1.21.7', '1.21.8'],
	69: ['1.21.9', '1.21.10'],
	75: ['1.21.11'],
}

const DATA_FORMAT_VERSIONS: Record<number, string[]> = {
	6: ['1.16.2', '1.16.3', '1.16.4', '1.16.5'],
	7: ['1.17', '1.17.1'],
	8: ['1.18', '1.18.1'],
	9: ['1.18.2'],
	10: ['1.19', '1.19.1', '1.19.2', '1.19.3'],
	12: ['1.19.4'],
	15: ['1.20', '1.20.1'],
	18: ['1.20.2'],
	26: ['1.20.3', '1.20.4'],
	41: ['1.20.5', '1.20.6'],
	48: ['1.21', '1.21.1'],
	57: ['1.21.2', '1.21.3'],
	61: ['1.21.4'],
	71: ['1.21.5'],
	80: ['1.21.6'],
	81: ['1.21.7', '1.21.8'],
	88: ['1.21.9', '1.21.10'],
	94: ['1.21.11'],
}

/** A sandbox-relative zip read back as plain entries, so the validator and
 * the icon reader see the same files the pack actually carries. */
async function readUnpackedDir(dir: string): Promise<{ name: string; data: Uint8Array }[]> {
	try {
		return await readFolder(dir)
	} catch {
		return []
	}
}

/** Unpacks an archive into a scratch folder inside the sandbox and returns
 * that folder (sandbox-relative), or null when the archive would not open. */
export async function unzipForInspection(
	absolutePath: string,
	tag: string,
): Promise<string | null> {
	const base = (await appDataDir()).replace(/[\\/]+$/, '')
	const sep = base.includes('\\') ? '\\' : '/'
	const dest = `${base}${sep}portalrinth-sandbox${sep}unpacked${sep}inspect-${tag}-${Date.now()}`
	try {
		await invoke('plugin:portalrinth-archiver|archiver_unpack', {
			archive: absolutePath,
			destDir: dest,
		})
	} catch {
		return null
	}
	const sandboxRoot = `${base}${sep}portalrinth-sandbox${sep}`
	return dest.startsWith(sandboxRoot) ? dest.slice(sandboxRoot.length).replace(/\\/g, '/') : null
}

function readJson<T>(entries: { name: string; data: Uint8Array }[], name: string): T | null {
	const entry = entries.find((e) => e.name.replace(/^\/+/, '') === name)
	if (!entry) return null
	try {
		return JSON.parse(TEXT_DECODER.decode(entry.data)) as T
	} catch {
		return null
	}
}

function readEntryText(
	entries: { name: string; data: Uint8Array }[],
	suffix: RegExp,
): string | null {
	const entry = entries.find((e) => suffix.test(e.name))
	if (!entry) return null
	return TEXT_DECODER.decode(entry.data)
}

async function entryIcon(
	entries: { name: string; data: Uint8Array }[],
	rel?: string,
): Promise<string | undefined> {
	if (!rel) return undefined
	const clean = rel.replace(/^\.\//, '').replace(/^\/+/, '')
	const entry = entries.find((e) => e.name.replace(/^\/+/, '') === clean)
	if (!entry) return undefined
	try {
		let binary = ''
		const bytes = entry.data
		const chunk = 0x8000
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
		}
		const ext = clean.split('.').pop()?.toLowerCase() ?? 'png'
		const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`
		return `data:${mime};base64,${btoa(binary)}`
	} catch {
		return undefined
	}
}

// ---- Minecraft version ranges ---------------------------------------------
//
// Fabric ranges ("~1.21.1", ">=1.20", "1.20.x", "*") and Forge intervals
// ("[1.20.1,)", "[1.20,1.21)") both arrive here; both are answered with a
// plain yes/no, because a warning the player cannot read is no warning.

function versionParts(version: string): number[] {
	return version
		.split(/[.+-]/)
		.map((part) => Number.parseInt(part, 10))
		.map((part) => (Number.isFinite(part) ? part : 0))
}

function compareVersions(a: string, b: string): number {
	const pa = versionParts(a)
	const pb = versionParts(b)
	const length = Math.max(pa.length, pb.length)
	for (let i = 0; i < length; i++) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
		if (diff !== 0) return diff
	}
	return 0
}

interface VersionInterval {
	min?: string
	max?: string
	minInclusive: boolean
	maxInclusive: boolean
}

function parseIntervals(range: string): VersionInterval[] {
	const text = range.trim()
	const intervals: VersionInterval[] = []
	// Maven-style intervals may be joined by commas; a plain "1.20.x" is one
	// loose interval. Split only on bracket boundaries, not inner commas.
	const chunks = text.split(/(?<=\])\s*(?:\|\||&&)?\s*(?=\[|\()/g).filter(Boolean)
	for (const chunk of chunks.length > 0 ? chunks : [text]) {
		const bracket = /^[[\](]([^\])]+)[\])]$/.exec(chunk.trim())
		if (bracket) {
			const [rawMin = '', rawMax = ''] = bracket[1].split(',')
			const openMin = chunk.trim().startsWith('(')
			const openMax = chunk.trim().endsWith(')')
			intervals.push({
				min: rawMin.trim() || undefined,
				max: rawMax.trim() || undefined,
				minInclusive: !openMin,
				maxInclusive: !openMax,
			})
			continue
		}
		// Fabric-style: a bare version means "exactly this"; prefix operators
		// widen it; "1.20.x" and "*" read as any version in that line.
		const loose = chunk.trim()
		if (!loose || loose === '*' || /[x*]$/.test(loose)) {
			intervals.push({ minInclusive: true, maxInclusive: true })
			continue
		}
		const op = /^(>=|<=|>|<|=|~|\^)?\s*(.+)$/.exec(loose)
		const operator = op?.[1] ?? ''
		const version = (op?.[2] ?? loose).trim()
		if (operator === '>=' || operator === '>') {
			intervals.push({
				min: version,
				minInclusive: operator === '>=',
				maxInclusive: true,
			})
		} else if (operator === '<=' || operator === '<') {
			intervals.push({ max: version, maxInclusive: operator === '<=', minInclusive: true })
		} else if (operator === '~') {
			// ~1.21.1: same major.minor, patch may drift.
			const parts = version.split('.')
			intervals.push({
				min: version,
				minInclusive: true,
				max: parts.length >= 2 ? `${parts[0]}.${Number(parts[1]) + 1}` : undefined,
				maxInclusive: false,
			})
		} else if (operator === '^') {
			const parts = version.split('.')
			intervals.push({
				min: version,
				minInclusive: true,
				max: parts.length >= 1 ? `${Number(parts[0]) + 1}` : undefined,
				maxInclusive: false,
			})
		} else {
			intervals.push({ min: version, max: version, minInclusive: true, maxInclusive: true })
		}
	}
	return intervals
}

/** True when `version` satisfies the range a mod metadata carries. */
export function mcVersionSatisfied(range: string, version: string): boolean {
	const intervals = parseIntervals(range)
	if (intervals.length === 0) return true
	return intervals.some((interval) => {
		if (interval.min && compareVersions(version, interval.min) < (interval.minInclusive ? 0 : 1))
			return false
		if (interval.max && compareVersions(version, interval.max) > (interval.maxInclusive ? 0 : -1))
			return false
		return true
	})
}

function extractMcRange(range: unknown): string | undefined {
	if (typeof range === 'string') return range
	if (Array.isArray(range) && range.length > 0) {
		return range.map((item) => String(item)).join(' || ')
	}
	return undefined
}

interface FabricModJson {
	name?: string
	version?: string
	icon?: string
	depends?: Record<string, unknown>
}
interface QuiltModJson {
	loader?: { metadata?: { name?: string; version?: string; icon?: string } }
	schema_version?: number
	quilt_loader?: {
		id?: string
		version?: string
		metadata?: { name?: string; icon?: string }
		depends?: { id?: string }[]
	}
}
function parseTomlTop(text: string, section: string): Record<string, string>[] {
	// A minimal TOML reader for the two array-of-tables blocks mods need:
	// lines of `key = "value"` inside [[section]] groups.
	const blocks: Record<string, string>[] = []
	const heading = new RegExp(`\\[\\[${section}\\]\\]`)
	const lines = text.split(/\r?\n/)
	let current: Record<string, string> | null = null
	for (const line of lines) {
		const trimmed = line.trim()
		if (trimmed.startsWith('[[') && heading.test(trimmed)) {
			current = {}
			blocks.push(current)
			continue
		}
		if (trimmed.startsWith('[[')) {
			current = null
			continue
		}
		if (!current || !trimmed || trimmed.startsWith('#')) continue
		const pair = /^([\w.]+)\s*=\s*(.+)$/.exec(trimmed)
		if (!pair) continue
		const value = pair[2]
			.replace(/^["']|["'],?$/g, '')
			.replace(/['"]$/, '')
			.trim()
		current[pair[1]] = value
	}
	return blocks
}

/** The one entry point: read the file on disk and say what it is. */
export async function inspectContentFile(
	absolutePath: string,
	fileName: string,
): Promise<ContentInspection> {
	const lower = fileName.toLowerCase()
	const base: ContentInspection = { kind: 'unknown', title: fileName, version: '' }
	if (!/\.(jar|zip|mrpack|litematic|schem|nbt)$/i.test(lower)) return base
	if (/\.(litematic|schem|nbt)$/i.test(lower)) {
		return {
			...base,
			kind: 'unknown',
			issues: [
				'структуры (.litematic/.schem/.nbt) ставятся в игру через WorldEdit, а не в лаунчер',
			],
		}
	}
	const folder = await unzipForInspection(absolutePath, 'file')
	if (!folder) return { ...base, issues: ['архив не читается или повреждён'] }
	const entries = await readUnpackedDir(folder)
	const names = entries.map((entry) => entry.name)
	try {
		if (lower.endsWith('.mrpack') || names.includes('modrinth.index.json')) {
			const index = readJson<{
				name?: string
				versionId?: string
				files?: unknown[]
			}>(entries, 'modrinth.index.json')
			return {
				kind: 'build',
				title: index?.name || fileName.replace(/\.mrpack$/i, ''),
				version: index?.versionId ?? '',
				buildFiles: index?.files?.length ?? names.length,
				issues: undefined,
			}
		}
		if (names.includes('fabric.mod.json')) {
			const fabric = readJson<FabricModJson>(entries, 'fabric.mod.json')
			return {
				kind: 'mod',
				title: fabric?.name || fileName.replace(/\.jar$/i, ''),
				version: fabric?.version ?? '',
				iconDataUrl: await entryIcon(entries, fabric?.icon),
				mcRange: extractMcRange(fabric?.depends?.minecraft),
				loader: 'fabric',
			}
		}
		if (names.includes('quilt.mod.json')) {
			const quilt = readJson<QuiltModJson>(entries, 'quilt.mod.json')
			const meta = quilt?.quilt_loader
			return {
				kind: 'mod',
				title: meta?.metadata?.name || fileName.replace(/\.jar$/i, ''),
				version: meta?.version ?? '',
				iconDataUrl: await entryIcon(entries, meta?.metadata?.icon),
				mcRange: extractMcRange(meta?.depends?.find((dep) => dep.id === 'minecraft')?.id),
				loader: 'quilt',
			}
		}
		const modsTomlName = names.find((name) => /META-INF\/(neoforge\.)?mods\.toml$/.test(name))
		if (modsTomlName) {
			const text = readEntryText(entries, /META-INF\/(neoforge\.)?mods\.toml$/) ?? ''
			const mod = parseTomlTop(text, 'mods')[0] ?? {}
			const deps = parseTomlTop(text, 'dependencies')
			const mcDep = deps.find((dep) => dep.modId === 'minecraft')
			return {
				kind: 'mod',
				title: mod.displayName || mod.modId || fileName.replace(/\.jar$/i, ''),
				version: mod.version ?? '',
				iconDataUrl: await entryIcon(entries, mod.logoFile),
				mcRange: mcDep?.versionRange,
				loader: /neoforge/.test(modsTomlName) ? 'neoforge' : 'forge',
			}
		}
		if (names.includes('pack.mcmeta')) {
			const meta = readJson<{ pack?: { pack_format?: number; description?: string } }>(
				entries,
				'pack.mcmeta',
			)
			const format = meta?.pack?.pack_format
			const hasData = names.some((name) => /^data\//.test(name))
			const table = hasData ? DATA_FORMATS : RESOURCE_FORMATS
			return {
				kind: hasData ? 'datapack' : 'resourcepack',
				title: fileName.replace(/\.zip$/i, ''),
				version: '',
				packFormat: format,
				packFormatNote: format !== undefined ? table[format] : undefined,
			}
		}
		if (names.some((name) => /^shaders\//.test(name))) {
			const text = readEntryText(entries, /shaders\/shaders\.properties$/) ?? ''
			const engineHits = new Set<string>()
			if (/iris/i.test(text)) engineHits.add('Iris')
			if (/optifine/i.test(text)) engineHits.add('OptiFine')
			if (names.some((name) => /^shaders\/(entity|callable)\.properties$/.test(name)))
				engineHits.add('Iris')
			return {
				kind: 'shaderpack',
				title: fileName.replace(/\.zip$/i, ''),
				version: '',
				engine:
					engineHits.size > 0
						? [...engineHits].join(' + ')
						: 'Iris / OptiFine (в файле не заявлено)',
			}
		}
		if (lower.endsWith('.jar')) {
			return {
				kind: 'mod',
				title: fileName.replace(/\.jar$/i, ''),
				version: '',
				issues: [
					'метаданных мода внутри нет (fabric.mod.json / mods.toml) — тип определён по расширению',
				],
			}
		}
		return {
			...base,
			issues: ['в архиве нет признаков мода, шейдера, ресурс-пака, датапака или сборки'],
		}
	} finally {
		// The scratch copy stays in the sandbox's unpacked/ corner; harmless,
		// and deleting it races nothing - it is disposable either way.
	}
}

/** Absolute path of the instance folder, for datapack world installs. */
export async function instanceFolderPath(instanceId: string): Promise<string | null> {
	try {
		const { get_full_path } = await import('./instance')
		return await get_full_path(instanceId)
	} catch {
		return null
	}
}
