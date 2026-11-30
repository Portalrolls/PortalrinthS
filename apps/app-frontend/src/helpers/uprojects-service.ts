/**
 * Клиент сервиса Undefined Client (uprojects.site) — тот же бэкенд, на котором
 * у них работают MC Messenger и социальная лента. Portalrinth входит тем же
 * способом: сессия создаётся из токена аккаунта Microsoft или Ely.by, поэтому
 * посты и чаты одни и те же и у их игроков, и у наших — «посты всех, у нас в
 * лаунчере». Сервис обновят позже, наш клиент к этому готов: все адреса идут
 * от одного базового, а ответы разбираются мягко (неизвестные поля не ломают).
 */
import { invoke } from '@tauri-apps/api/core'

import { ACTIVE_ACCOUNT_EVENT, readActiveAccount, sameUuid } from './active-account'
import { get_default_user, users } from './auth'
import { ely_get_default_user, ely_get_users, type ElyCredentials } from './ely_auth'
import { offline_users } from './offline_auth'
import { proxiedFetch } from './proxy-fetch'

/** Прод-адрес API лаунчера Undefined Client. */
export const UPROJECTS_BASE = 'https://uprojects.site/client'
/** Запасной вход того же сайта (Европа). */
export const UPROJECTS_BASE_EU = 'https://eu.uprojects.site/client'

const MESSENGER_API = `${UPROJECTS_BASE}/api/messenger`

/** Свободный ответ сервиса: сетевые поля меняются, разбираем мягко. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LooseRecord = Record<string, any>

export type ServiceAccount = {
	provider: 'msa' | 'ely'
	uuid: string
	name: string
	accessToken: string
}

export type ServiceUser = {
	id?: string | number
	username?: string
	name?: string
	uuid?: string
	provider?: string
	skinUrl?: string | null
	avatar?: string | null
	verified?: boolean
	followerCount?: number
	postCount?: number
	friendsCount?: number
}

export type ServiceSession = {
	token: string
	user: ServiceUser
	accountKey: string
}

const SESSION_KEY = 'portalrinth-uprojects-session'
const SESSION_TTL = 12 * 60 * 60 * 1000

type StoredSession = ServiceSession & { savedAt: number }

let sessionPromise: Promise<ServiceSession | null> | null = null

export type AccountState =
	| { kind: 'ready'; account: ServiceAccount }
	| { kind: 'offline'; name: string }
	| { kind: 'none' }

type MsaCredential = { profile?: { id?: string; name?: string }; access_token?: string }

async function pickElyAccount(id?: string | null): Promise<ServiceAccount | null> {
	const ely: ElyCredentials[] = (await ely_get_users().catch(() => [])) ?? []
	const hit =
		(id ? ely.find((account) => sameUuid(account.profile?.id, id)) : undefined) ??
		ely.find((account) => account.active)
	if (!hit?.access_token || !hit.profile?.id) return null
	return {
		provider: 'ely',
		uuid: hit.profile.id,
		name: hit.profile.name,
		accessToken: hit.access_token,
	}
}

async function pickMsaAccount(id?: string | null): Promise<ServiceAccount | null> {
	const msa = ((await users().catch(() => [])) ?? []) as MsaCredential[]
	const wanted = id || ((await get_default_user().catch(() => null)) as string | null)
	if (!wanted) return null
	const hit = msa.find((account) => sameUuid(account.profile?.id, wanted))
	if (!hit?.access_token || !hit.profile?.id) return null
	return {
		provider: 'msa',
		uuid: hit.profile.id,
		name: hit.profile.name || '',
		accessToken: hit.access_token,
	}
}

/**
 * Тот аккаунт, что выбран в карточке аккаунтов. Офлайн-аккаунт в сервис не
 * пускают — у него нет токена, поэтому о нём сообщаем отдельно.
 */
export async function readAccountState(): Promise<AccountState> {
	const chosen = readActiveAccount()
	if (chosen?.provider === 'offline') {
		const list = await offline_users().catch(() => [])
		const hit = list.find((account) => sameUuid(account.profile?.id, chosen.id))
		return { kind: 'offline', name: hit?.profile?.name || '' }
	}
	if (chosen?.provider === 'ely_by') {
		const account = await pickElyAccount(chosen.id)
		if (account) return { kind: 'ready', account }
	}
	if (chosen?.provider === 'microsoft') {
		const account = await pickMsaAccount(chosen.id)
		if (account) return { kind: 'ready', account }
	}
	const elyId = await ely_get_default_user().catch(() => null)
	if (elyId) {
		const account = await pickElyAccount(elyId)
		if (account) return { kind: 'ready', account }
	}
	const msa = await pickMsaAccount()
	if (msa) return { kind: 'ready', account: msa }
	return { kind: 'none' }
}

async function readServiceAccount(): Promise<ServiceAccount | null> {
	const state = await readAccountState()
	return state.kind === 'ready' ? state.account : null
}

function accountKeyOf(account: ServiceAccount): string {
	return `${account.provider}:${String(account.uuid).replace(/-/g, '').toLowerCase()}`
}

/**
 * Через какой вход сейчас ходим. Если основной не отвечает (в РФ его бывает
 * душат), пробуем европейский и запоминаем, какой ответил.
 */
const MESSENGER_API_EU = `${UPROJECTS_BASE_EU}/api/messenger`

/** Рабочий вход запоминаем в localStorage: после перезапуска не начинаем
    снова с домена, который у игрока не открывается (иначе каждый запрос
    сначала висит 12–20 секунд на мёртвом адресе). */
const BASE_STORAGE_KEY = 'portalrinth.serviceBase'

function readStoredBase(): string | null {
	try {
		const value = localStorage.getItem(BASE_STORAGE_KEY)
		return value === MESSENGER_API || value === MESSENGER_API_EU ? value : null
	} catch {
		return null
	}
}

function rememberBase(base: string): void {
	try {
		localStorage.setItem(BASE_STORAGE_KEY, base)
	} catch {
		/* приватный режим — переживём без памяти */
	}
}

let preferredApi = readStoredBase() ?? MESSENGER_API

/** Базовый адрес текущего рабочего входа («…/client») — от него растут
    вложения, стикеры, новости и прочие файлы сервиса. */
export function serviceBase(): string {
	const index = preferredApi.indexOf('/api/messenger')
	return index > 0 ? preferredApi.slice(0, index) : UPROJECTS_BASE
}

/** Абсолютный URL сервиса перекидываем на текущий рабочий вход: в кэше и в
    старых сообщениях могут лежать ссылки на основной домен, который у игрока
    заблокирован. Чужие домены не трогаем. */
export function rebaseServiceUrl(url: string | null | undefined): string {
	const value = String(url || '')
	if (!value) return value
	const base = serviceBase()
	if (value.startsWith(base)) return value
	for (const known of [UPROJECTS_BASE, UPROJECTS_BASE_EU]) {
		if (value.startsWith(known)) return base + value.slice(known.length)
	}
	return value
}

/** Запрос к сервису не висит дольше этого — иначе экраны навсегда застревают на «Загружаем…». */
const REQUEST_TIMEOUT = 15000

/** Коды, которыми на запрошенный домен отвечает не сам сервис, а чужой шлюз
 *  на пути к нему: у провайдеров в РФ 403 и 504 — обычное дело, когда домен
 *  душат (DPI отдаёт свой код вместо сайта). Такой ответ значит «вход
 *  недоступен»: запоминать его рабочим нельзя, а запасной вход — стоит. */
const DEAD_ENTRY_STATUSES = new Set([403, 502, 504, 521, 522, 523, 525])

/** Вход мёртв? Статус 0 — сеть молчит; шлюзовые коды — домен заблокирован
 *  на пути к нему. */
function deadEntryStatus(status: number): boolean {
	return status === 0 || DEAD_ENTRY_STATUSES.has(status)
}

/** Запасной транспорт: тот же запрос через HTTP-клиент лаунчера (Rust), где
    работает DoH-фолбэк — при сетевом отказе адрес хоста уточняется через
    Quad9/Cloudflare/Google, и запрос идёт прямо на полученные адреса, с
    правильным SNI и Host. Тот же «Quad9-трюк», что чинит вход сменой
    системного DNS, — только встроенный в лаунчер, без прокси и VPN.
    Включается, только когда прямой путь уже отказал. */
let launcherTransportCooldownUntil = 0

function base64FromUtf8(text: string): string {
	const bytes = new TextEncoder().encode(text)
	let binary = ''
	for (const byte of bytes) binary += String.fromCharCode(byte)
	return btoa(binary)
}

function responseFromNet(raw: {
	status: number
	headers: [string, string][]
	body: string
}): Response {
	const bytes = Uint8Array.from(atob(raw.body), (char) => char.charCodeAt(0))
	const headers = new Headers()
	for (const [name, value] of raw.headers) {
		try {
			headers.set(name, value)
		} catch {
			/* кривое имя заголовка не должно ломать ответ */
		}
	}
	return new Response(bytes, { status: raw.status, headers })
}

/** Тот же запрос запасным транспортом лаунчера. null — транспорт тоже не
    ответил: тогда он уходит в паузу на минуту, чтобы не дёргаться на каждый
    запрос, пока и он не работает. */
async function tryLauncherFetch(
	url: string,
	opts: {
		method?: string
		headers?: Record<string, string>
		body?: string
		timeoutMs?: number
	},
): Promise<Response | null> {
	if (Date.now() < launcherTransportCooldownUntil) return null
	try {
		const response = await invoke<{
			status: number
			headers: [string, string][]
			body: string
		}>('plugin:portalrinth-net|net_fetch', {
			method: opts.method || 'GET',
			url,
			headers: opts.headers || {},
			bodyBase64: opts.body ? base64FromUtf8(opts.body) : null,
			timeoutMs: opts.timeoutMs ?? null,
		})
		launcherTransportCooldownUntil = 0
		return responseFromNet(response)
	} catch {
		launcherTransportCooldownUntil = Date.now() + 60000
		return null
	}
}

/** Что именно сломалось при последнем входе в сервис: показываем игроку
    честную причину вместо «не ответил». */
export type ServiceFailure = 'no_account' | 'network' | 'auth' | 'rate_limited' | 'service'

let lastFailure: ServiceFailure | null = null

/** Причина провала последнего ensureServiceSession (null — провала не было). */
export function lastServiceFailure(): ServiceFailure | null {
	return lastFailure
}

/** Забыть причину провала: следующий вход считается чистым. */
export function resetServiceFailure(): void {
	lastFailure = null
}

/** Результат диагностики: какие входы сервиса отвечают из сети игрока. */
export type ServiceHealth = { main: boolean; eu: boolean; checkedAt: number }

let lastHealth: ServiceHealth | null = null

/** Диагностика последней проверки входов (null — ещё не проверяли). */
export function serviceHealth(): ServiceHealth | null {
	return lastHealth
}

const HEALTH_TTL = 60000

/** Транспорт жив? Любой HTTP-ответ (хоть 401) значит «домен доступен»;
    ошибка сети или таймаут значит «нет». */
async function probeEntry(base: string): Promise<boolean> {
	try {
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(), 8000)
		const response = await proxiedFetch(`${base}/api/messenger/me`, {
			headers: { 'User-Agent': 'Undefined-Client' },
			connectTimeout: 5000,
			signal: controller.signal,
		})
		clearTimeout(timer)
		return !deadEntryStatus(response.status)
	} catch {
		// Прямой путь отказал — пробуем запасной транспорт лаунчера,
		// чтобы диагностика не хоронила вход, который ещё жив
		const rescued = await tryLauncherFetch(`${base}/api/messenger/me`, {
			headers: { 'User-Agent': 'Undefined-Client' },
			timeoutMs: 8000,
		})
		return rescued ? !deadEntryStatus(rescued.status) : false
	}
}

/** Параллельная проба обоих входов (короткий таймаут) и переключение на
    живой. Не чаще раза в минуту — чтобы не долбить сервис при каждом
    запросе. Вызывается перед входом в аккаунт, чтобы не висеть 12–20 секунд
    на входе, который из сети игрока всё равно не отвечает. */
export async function ensureBestEntry(): Promise<ServiceHealth> {
	if (lastHealth && Date.now() - lastHealth.checkedAt < HEALTH_TTL) return lastHealth
	const [main, eu] = await Promise.all([probeEntry(UPROJECTS_BASE), probeEntry(UPROJECTS_BASE_EU)])
	lastHealth = { main, eu, checkedAt: Date.now() }
	if (!main && eu && preferredApi !== MESSENGER_API_EU) {
		preferredApi = MESSENGER_API_EU
		rememberBase(preferredApi)
	} else if (main && !eu && preferredApi !== MESSENGER_API) {
		preferredApi = MESSENGER_API
		rememberBase(preferredApi)
	}
	return lastHealth
}

async function serviceFetch(
	path: string,
	opts: { method?: string; body?: unknown; token?: string; base?: string } = {},
): Promise<{ ok: boolean; status: number; data: LooseRecord }> {
	if (opts.base) return serviceFetchOnce(path, opts, opts.base)
	const first = await serviceFetchOnce(path, opts, preferredApi)
	if (!deadEntryStatus(first.status)) return first
	// Запрос, который успел уйти и завис на ответе, второй раз не шлём: сообщение задвоилось бы.
	const writes = Boolean(opts.method && opts.method.toUpperCase() !== 'GET')
	// POST после шлюзового кода тоже не повторяем — он мог дойти до сервиса,
	// и второй такой же задвоил бы его. GET после любого мёртвого ответа
	// повторяем: запрос безопасен, а шлюз его точно не выполнил.
	if (writes && (first.data.error === 'timeout' || DEAD_ENTRY_STATUSES.has(first.status)))
		return first
	const other = preferredApi === MESSENGER_API ? MESSENGER_API_EU : MESSENGER_API
	const second = await serviceFetchOnce(path, opts, other)
	// Основной вход не ответил или ответил чужим шлюзом, запасной жив —
	// переходим на него (и запоминаем). Оба мертвы — отдаём ошибку запасного,
	// вход не меняем.
	if (deadEntryStatus(second.status)) return second
	preferredApi = other
	rememberBase(other)
	return second
}

/** Сырой запрос к сервису с тем же фолбэком на рабочий вход: для новостей,
    AI и прочих endpoints, которые разбирают Response сами. Путь ведётся от
    базового адреса («/api/news…»). */
export async function serviceFetchRaw(
	path: string,
	opts: {
		method?: string
		headers?: Record<string, string>
		body?: string
		connectTimeout?: number
	} = {},
): Promise<Response> {
	let first: Response | null = null
	try {
		first = await proxiedFetch(`${serviceBase()}${path}`, { ...opts })
	} catch {
		// Сеть молчит — тот же запрос через клиент лаунчера (DoH-фолбэк);
		// если и он не ответил, дальше пробуется запасной вход
		first = await tryLauncherFetch(`${serviceBase()}${path}`, {
			method: opts.method,
			headers: opts.headers,
			body: opts.body,
			timeoutMs: REQUEST_TIMEOUT,
		})
	}
	if (first) {
		const idempotent = !opts.method || ['GET', 'HEAD'].includes(opts.method.toUpperCase())
		// Шлюзовой ответ (403/504) у POST на запасном входе не повторяем:
		// запрос мог дойти до сервиса, и второй такой же задвоил бы его.
		if (!deadEntryStatus(first.status) || !idempotent) return first
	}
	// Основной вход не отвечает или ответил чужим шлюзом — пробуем запасной
	// и переходим на него, когда тот жив.
	const fallback = serviceBase() === UPROJECTS_BASE ? UPROJECTS_BASE_EU : UPROJECTS_BASE
	let response: Response
	try {
		response = await proxiedFetch(`${fallback}${path}`, { ...opts })
	} catch (error) {
		const rescued = await tryLauncherFetch(`${fallback}${path}`, {
			method: opts.method,
			headers: opts.headers,
			body: opts.body,
			timeoutMs: REQUEST_TIMEOUT,
		})
		if (rescued) {
			preferredApi = `${fallback}/api/messenger`
			rememberBase(preferredApi)
			return rescued
		}
		throw error
	}
	if (!deadEntryStatus(response.status)) {
		preferredApi = `${fallback}/api/messenger`
		rememberBase(preferredApi)
	}
	return response
}

async function serviceFetchOnce(
	path: string,
	opts: { method?: string; body?: unknown; token?: string },
	base: string,
): Promise<{ ok: boolean; status: number; data: LooseRecord }> {
	const headers: Record<string, string> = {
		'User-Agent': 'Undefined-Client',
		Accept: 'application/json',
	}
	if (opts.token) headers.Authorization = `Bearer ${opts.token}`
	let bodyText: string | undefined
	if (opts.body !== undefined) {
		headers['Content-Type'] = 'application/json'
		bodyText = JSON.stringify(opts.body)
	}
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
	try {
		const response = await proxiedFetch(`${base}${path}`, {
			method: opts.method || 'GET',
			headers,
			body: bodyText,
			connectTimeout: 12000,
			signal: controller.signal,
		})
		const data = (await response.json().catch(() => ({}))) as LooseRecord
		return { ok: response.ok, status: response.status, data }
	} catch (error) {
		// Прямой путь отказал, и соединение даже не установилось — повтор
		// безопасен даже для POST: запрос до сервиса не дошёл. Сначала
		// запасной транспорт лаунчера (DoH-фолбэк), потом честный отказ.
		if (!controller.signal.aborted) {
			const rescued = await tryLauncherFetch(`${base}${path}`, {
				method: opts.method || 'GET',
				headers,
				body: bodyText,
				timeoutMs: REQUEST_TIMEOUT,
			})
			if (rescued) {
				const data = (await rescued.json().catch(() => ({}))) as LooseRecord
				return { ok: rescued.ok, status: rescued.status, data }
			}
		}
		return {
			ok: false,
			status: 0,
			data: {
				error: controller.signal.aborted
					? 'timeout'
					: error instanceof Error
						? error.message
						: 'network',
			},
		}
	} finally {
		clearTimeout(timer)
	}
}

async function accountSkinUrl(account: ServiceAccount): Promise<string | null> {
	try {
		if (account.provider === 'ely') {
			const res = await proxiedFetch(
				`https://skinsystem.ely.by/textures/${encodeURIComponent(account.name)}`,
				{ connectTimeout: 8000 },
			)
			if (!res.ok || res.status === 204) return null
			const data = (await res.json()) as { SKIN?: { url?: string } }
			const url = data?.SKIN?.url || null
			return url ? url.replace(/^http:\/\//, 'https://') : null
		}
		const id = account.uuid.replace(/-/g, '')
		const res = await proxiedFetch(
			`https://sessionserver.mojang.com/session/minecraft/profile/${id}`,
			{ connectTimeout: 8000 },
		)
		if (!res.ok) return null
		const data = (await res.json()) as { properties?: { name: string; value: string }[] }
		const raw = data?.properties?.find((prop) => prop.name === 'textures')?.value
		if (!raw) return null
		const textures = JSON.parse(atob(raw)) as { textures?: { SKIN?: { url?: string } } }
		const url = textures?.textures?.SKIN?.url || null
		return url ? url.replace(/^http:\/\//, 'https://') : null
	} catch {
		return null
	}
}

async function createSession(account: ServiceAccount): Promise<ServiceSession | null> {
	const response = await serviceFetch('/session', {
		method: 'POST',
		body: {
			provider: account.provider,
			accessToken: account.accessToken,
			skinUrl: await accountSkinUrl(account),
		},
	})
	if (!response.ok || !response.data?.token) {
		lastFailure =
			response.status === 0
				? 'network'
				: response.status === 429
					? 'rate_limited'
					: response.status === 401 || response.status === 403
						? 'auth'
						: 'service'
		return null
	}
	return {
		token: String(response.data.token),
		user: response.data.user || {},
		accountKey: accountKeyOf(account),
	}
}

/**
 * Сессия сервиса: берётся из кэша, иначе создаётся из активного аккаунта.
 * Возвращает null, когда аккаунта Microsoft/Ely.by нет (это решение игрока,
 * а не поломка) или когда сервис недоступен.
 */
export async function ensureServiceSession(force = false): Promise<ServiceSession | null> {
	if (!force && sessionPromise) return sessionPromise
	const attempt = (async () => {
		lastFailure = null
		await ensureBestEntry()
		const account = await readServiceAccount()
		if (!account) {
			lastFailure = 'no_account'
			return null
		}
		const key = accountKeyOf(account)
		if (!force) {
			try {
				const raw = localStorage.getItem(SESSION_KEY)
				if (raw) {
					const saved = JSON.parse(raw) as StoredSession
					const fresh = Date.now() - (saved?.savedAt || 0) < SESSION_TTL
					if (saved?.token && saved.accountKey === key && fresh) {
						const probe = await serviceFetch('/me', { token: saved.token })
						if (probe.ok) {
							return {
								token: saved.token,
								user: probe.data?.user || saved.user,
								accountKey: saved.accountKey,
							}
						}
					}
				}
			} catch {
				localStorage.removeItem(SESSION_KEY)
			}
		}
		const created = await createSession(account)
		if (created) {
			try {
				localStorage.setItem(
					SESSION_KEY,
					JSON.stringify({ ...created, savedAt: Date.now() } satisfies StoredSession),
				)
			} catch {
				/* нет места — сессия просто не переживёт перезапуск */
			}
		}
		return created
	})()
	sessionPromise = attempt
	// Провалившийся вход не оставляем в кэше: иначе после краткого сбоя
	// сети мессенджер до перезапуска молча возвращал бы старый null, даже
	// когда связь уже вернулась.
	void attempt
		.then((result) => {
			if (sessionPromise === attempt && !result) sessionPromise = null
		})
		.catch(() => {
			if (sessionPromise === attempt) sessionPromise = null
		})
	return attempt
}

const sessionListeners = new Set<() => void>()

/** Подписка на смену аккаунта: страницы пересоздают сессию и перерисовываются. */
export function onServiceAccountChange(listener: () => void): () => void {
	sessionListeners.add(listener)
	return () => sessionListeners.delete(listener)
}

if (typeof window !== 'undefined') {
	window.addEventListener(ACTIVE_ACCOUNT_EVENT, () => {
		forgetServiceSession()
		for (const listener of sessionListeners) listener()
	})
}

export function forgetServiceSession(): void {
	sessionPromise = null
	try {
		localStorage.removeItem(SESSION_KEY)
	} catch {
		/* ignore */
	}
}

/** Запрос к API мессенджера с токеном сессии; 401 один раз обновляет сессию. */
export async function serviceRequest(
	path: string,
	opts: {
		method?: string
		body?: unknown
		query?: Record<string, string | number | undefined>
	} = {},
): Promise<{ ok: boolean; status: number; data: LooseRecord; error?: string; code?: string }> {
	let session = await ensureServiceSession()
	if (!session) return { ok: false, status: 0, data: {}, error: 'no_account', code: 'no_account' }
	let target = path.startsWith('/') ? path : `/${path}`
	if (opts.query) {
		const search = new URLSearchParams()
		for (const [key, value] of Object.entries(opts.query)) {
			if (value === undefined || value === null || value === '') continue
			search.set(key, String(value))
		}
		const qs = search.toString()
		if (qs) target += `?${qs}`
	}
	let response = await serviceFetch(target, {
		method: opts.method,
		body: opts.body,
		token: session.token,
	})
	if (response.status === 401) {
		forgetServiceSession()
		session = await ensureServiceSession(true)
		if (!session)
			return { ok: false, status: 401, data: {}, error: 'no_account', code: 'no_account' }
		response = await serviceFetch(target, {
			method: opts.method,
			body: opts.body,
			token: session.token,
		})
	}
	return {
		ok: response.ok,
		status: response.status,
		data: response.data,
		error: response.data?.error,
		code: response.data?.code,
	}
}

/** Последний выдох активности: лаунчер закрывается — «Открыл мир по сети» и
    «Играет в Minecraft» гаснут и на сервисе, а не остаются висеть у друзей до
    их перезапуска. Таймеры мессенджера в этот момент уже мертвы, поэтому
    статус снимается keepalive-запросом — единственным, который переживает
    закрытие webview. Best-effort: токен берётся из кэша сессии, ответа никто
    не ждёт, провал просто игнорируется (свежесть активностей страхует остаток). */
export function clearActivityOnUnload(): void {
	try {
		const raw = localStorage.getItem(SESSION_KEY)
		const token = raw ? ((JSON.parse(raw) as StoredSession | null)?.token ?? null) : null
		if (!token) return
		void fetch(`${preferredApi}/activity`, {
			method: 'POST',
			headers: {
				'User-Agent': 'Undefined-Client',
				Accept: 'application/json',
				'Content-Type': 'application/json',
				Authorization: `Bearer ${token}`,
			},
			body: JSON.stringify({ playing: false }),
			keepalive: true,
		}).catch(() => null)
	} catch {
		/* при закрытии уже ничего не исправить */
	}
}

/** Адрес SSE-потока живых событий мессенджера. */
export function serviceStreamUrl(token: string): string {
	return `${preferredApi}/stream?token=${encodeURIComponent(token)}`
}

/** Ссылка на файл из сервиса: относительные пути растут от базового адреса
    текущего рабочего входа (основной домен может быть заблокирован). */
export function resolveServiceMedia(url: string | null | undefined): string {
	const value = String(url || '').trim()
	if (!value) return ''
	if (/^(data:)/.test(value)) return value
	if (/^https?:/.test(value)) return rebaseServiceUrl(value)
	const base = serviceBase()
	if (value.startsWith('/api/messenger/')) return `${base}${value}`
	if (value.startsWith('/client/')) return base.replace(/\/client$/, '') + value
	if (value.startsWith('/')) return `${base}${value}`
	return value
}

/**
 * Голова игрока для аватарки: сервис отдаёт skinUrl — лист текстуры скина,
 * а не готовую голову. Рисуем голову сами (лицо 8,8 + шляпа 40,8), как в
 * оригинальном клиенте. Пустой skinUrl закрываем по uuid/нику.
 */
const avatarCache = new Map<string, string>()
const avatarInflight = new Map<string, Promise<string>>()

/**
 * Хосты скинов, которые сервис отдаёт через себя. Из РФ mc-heads, текстуры
 * Mojang и CDN Modrinth напрямую часто не открываются (блокировка
 * Cloudflare), а uprojects доступен — поэтому картинки идут через него.
 */
const SKIN_RELAY_HOSTS =
	/^https:\/\/(mc-heads\.net|mineskin\.eu|textures\.minecraft\.net|skinsystem\.ely\.by|ely\.by|s\.namemc\.com)\//i
const MODRINTH_CDN = /^https:\/\/cdn\.modrinth\.com\//i

export function relayImageUrl(url: string): string {
	if (!url || url.startsWith(serviceBase())) return url
	if (SKIN_RELAY_HOSTS.test(url))
		return `${serviceBase()}/api/skin/image?url=${encodeURIComponent(url)}`
	if (MODRINTH_CDN.test(url))
		return `${serviceBase()}/api/catalog/image?url=${encodeURIComponent(url)}`
	return url
}

const STEVE_HEAD = relayImageUrl('https://mc-heads.net/avatar/MHF_Steve/64')

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image()
		image.onload = () => resolve(image)
		image.onerror = () => reject(new Error('decode'))
		image.src = src
	})
}

/**
 * Скины качаем не больше чем по десять сразу: у сервера сотни участников, и
 * если запросить все головы разом, сеть лаунчера захлёбывается — Modrinth и
 * загрузка файлов сборок встают в очередь за ними.
 */
const SKIN_SLOTS = 10
/** Скин весит пару килобайт: если за это время не пришёл — запрос завис, слот освобождаем. */
const SKIN_TIMEOUT = 9000
let skinBusy = 0
const skinWaiting: (() => void)[] = []

async function withSkinSlot<T>(task: () => Promise<T>): Promise<T> {
	if (skinBusy >= SKIN_SLOTS) await new Promise<void>((resolve) => skinWaiting.push(resolve))
	skinBusy += 1
	try {
		return await task()
	} finally {
		skinBusy -= 1
		skinWaiting.shift()?.()
	}
}

/** Кроп головы из листа скина 64×32/64×64 (и кратных ему HD-вариантов). */
async function cropSkinHead(src: string, size = 64): Promise<string> {
	try {
		const probe = await withSkinSlot(async () => {
			const controller = new AbortController()
			const timer = setTimeout(() => controller.abort(), SKIN_TIMEOUT)
			try {
				const response = await proxiedFetch(src, {
					connectTimeout: 6000,
					signal: controller.signal,
				})
				return { ok: response.ok, blob: response.ok ? await response.blob() : null }
			} catch {
				return { ok: false, blob: null }
			} finally {
				clearTimeout(timer)
			}
		})
		if (!probe.ok || !probe.blob) return ''
		const blob = probe.blob
		const objectUrl = URL.createObjectURL(blob)
		try {
			const image = await loadImage(objectUrl)
			const width = image.naturalWidth || image.width
			const height = image.naturalHeight || image.height
			if (width < 64 || width % 64 !== 0) return ''
			const scale = width / 64
			const rows = height / scale
			if (Math.abs(rows - 64) > 0.5 && Math.abs(rows - 32) > 0.5) return ''
			const canvas = document.createElement('canvas')
			canvas.width = size
			canvas.height = size
			const context = canvas.getContext('2d')
			if (!context) return ''
			context.imageSmoothingEnabled = false
			const face = 8 * scale
			context.drawImage(image, 8 * scale, 8 * scale, face, face, 0, 0, size, size)
			context.drawImage(image, 40 * scale, 8 * scale, face, face, 0, 0, size, size)
			return canvas.toDataURL('image/png')
		} finally {
			URL.revokeObjectURL(objectUrl)
		}
	} catch {
		return ''
	}
}

/** Готовая голова от сервисов рендера — кропать не нужно. */
function isFinishedHeadUrl(raw: string): boolean {
	return (
		/crafatar\.com\/(avatars|renders)\//i.test(raw) ||
		/mc-heads\.net\/(avatar|helm|head)\//i.test(raw) ||
		/minotar\.net\/(avatar|helm|cube)\//i.test(raw) ||
		/mineatar\.io\/(face|body)\//i.test(raw) ||
		/\/api\/messenger\/avatars\//i.test(raw) ||
		/\/avatar\//i.test(raw)
	)
}

/** Внешняя голова по uuid/нику — когда своего скина нет. */
function serviceHead(key: string, size: number): string {
	const trimmed = key.replace(/-/g, '').toLowerCase()
	if (trimmed.length >= 32) {
		return relayImageUrl(`https://mc-heads.net/avatar/${trimmed}/${size}`)
	}
	if (key) {
		return relayImageUrl(`https://mc-heads.net/avatar/${encodeURIComponent(key)}/${size}`)
	}
	return STEVE_HEAD
}

/**
 * Лист скина для 3D-превью профиля. Качаем через прокси в blob: three.js
 * грузит текстуру с CORS, а из РФ часть сервисов скинов напрямую не
 * открывается. Перебираем источники по очереди, пока не найдём настоящий
 * лист 64×64/64×32.
 */
const skinTextureCache = new Map<string, Promise<string>>()

async function fetchSkinSheet(src: string): Promise<string> {
	const probe = await withSkinSlot(async () => {
		const controller = new AbortController()
		const timer = setTimeout(() => controller.abort(), SKIN_TIMEOUT)
		try {
			const response = await proxiedFetch(src, { connectTimeout: 6000, signal: controller.signal })
			return response.ok ? await response.blob() : null
		} catch {
			return null
		} finally {
			clearTimeout(timer)
		}
	})
	if (!probe) return ''
	const objectUrl = URL.createObjectURL(probe)
	try {
		const image = await loadImage(objectUrl)
		const width = image.naturalWidth || image.width
		const height = image.naturalHeight || image.height
		if (width < 64 || width % 64 !== 0) throw new Error('not_a_skin')
		const rows = height / (width / 64)
		if (Math.abs(rows - 64) > 0.5 && Math.abs(rows - 32) > 0.5) throw new Error('not_a_skin')
		return objectUrl
	} catch {
		URL.revokeObjectURL(objectUrl)
		return ''
	}
}

export function loadSkinTexture(user: {
	skinUrl?: string | null
	uuid?: string | null
	username?: string | null
	provider?: string | null
}): Promise<string> {
	const uuid = String(user.uuid || '')
		.replace(/-/g, '')
		.toLowerCase()
	const name = String(user.username || '').trim()
	const own = relayImageUrl(resolveServiceMedia(user.skinUrl))
	const key = `${own}|${uuid}|${name}`
	const cached = skinTextureCache.get(key)
	if (cached) return cached
	const sources: string[] = []
	if (own) sources.push(own)
	if (user.provider === 'ely' && name) {
		sources.push(relayImageUrl(`https://skinsystem.ely.by/skins/${encodeURIComponent(name)}.png`))
	}
	if (uuid.length >= 32) {
		sources.push(
			relayImageUrl(`https://mc-heads.net/skin/${uuid}`),
			`https://crafatar.com/skins/${uuid}`,
		)
	} else if (name) {
		sources.push(relayImageUrl(`https://mc-heads.net/skin/${encodeURIComponent(name)}`))
	}
	const job = (async () => {
		for (const src of sources) {
			const url = await fetchSkinSheet(src)
			if (url) return url
		}
		return ''
	})()
	skinTextureCache.set(key, job)
	job.then((url) => {
		if (!url) skinTextureCache.delete(key)
	})
	return job
}

const AVATAR_STORE_KEY = 'portalrinth-uprojects-avatar-cache'

/** Головы переживают перезапуск: сотни участников не качаются заново каждый день. */
const AVATAR_TTL_MS = 7 * 24 * 60 * 60 * 1000

type StoredAvatar = { url: string; at: number }

/**
 * Головы переживают перезапуск: сотни участников не качаются заново каждый
 * день. Запись протухает через неделю — сменённый скин не залипает навсегда.
 */
function readStoredAvatar(key: string): string | null {
	try {
		const store: Record<string, StoredAvatar> = JSON.parse(
			localStorage.getItem(AVATAR_STORE_KEY) ?? '{}',
		)
		const hit = store[key]
		return hit && Date.now() - hit.at < AVATAR_TTL_MS ? hit.url : null
	} catch {
		return null
	}
}

function storeAvatar(key: string, url: string): void {
	if (!key || !url) return
	try {
		const store: Record<string, StoredAvatar> = JSON.parse(
			localStorage.getItem(AVATAR_STORE_KEY) ?? '{}',
		)
		store[key] = { url, at: Date.now() }
		const keys = Object.keys(store)
		if (keys.length > 300) {
			for (const drop of keys.slice(0, keys.length - 300)) Reflect.deleteProperty(store, drop)
		}
		localStorage.setItem(AVATAR_STORE_KEY, JSON.stringify(store))
	} catch {
		/* хранилище переполнено — живём без персистентного кэша */
	}
}

export async function resolveAvatar(
	user: {
		skinUrl?: string | null
		avatar?: string | null
		uuid?: string
		username?: string
		name?: string
	},
	size = 64,
): Promise<string> {
	const key = String(user.uuid || user.username || user.name || '')
	const inflight = avatarInflight.get(key)
	if (inflight) return inflight
	const stored = readStoredAvatar(key)
	if (stored) {
		avatarCache.set(key, stored)
		return stored
	}
	const task = buildAvatar(user, key, size).then((url) => {
		if (key && url) {
			avatarCache.set(key, url)
			storeAvatar(key, url)
		}
		avatarInflight.delete(key)
		return url
	})
	if (key) avatarInflight.set(key, task)
	return task
}

async function buildAvatar(
	user: { skinUrl?: string | null; avatar?: string | null },
	key: string,
	size: number,
): Promise<string> {
	if (key) {
		const cached = avatarCache.get(key)
		if (cached) return cached
	}
	// avatar бывает уже готовой головой (иконка клана, загруженный файл) —
	// тогда кроп не сработает и картинка уйдёт как есть.
	const direct = String(user.avatar || '').trim()
	if (direct) {
		const resolved = relayImageUrl(resolveServiceMedia(direct))
		if (isFinishedHeadUrl(resolved) || isFinishedHeadUrl(direct)) return resolved
		const cropped = await cropSkinHead(resolved, size)
		if (cropped) return cropped
		if (resolved) return resolved
	}
	const skin = String(user.skinUrl || '').trim()
	if (skin) {
		const resolved = relayImageUrl(resolveServiceMedia(skin))
		const cropped = await cropSkinHead(resolved, size)
		if (cropped) return cropped
	}
	if (!key) return ''
	return serviceHead(key, size)
}

/** Сжимает картинку в JPEG нужного размера (base64) — так сервис принимает вложения постов. */
export function compressImageFile(file: File, maxSide = 1600, quality = 0.85): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onerror = () => reject(new Error('read_failed'))
		reader.onload = () => {
			const image = new Image()
			image.onerror = () => reject(new Error('decode_failed'))
			image.onload = () => {
				const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
				const canvas = document.createElement('canvas')
				canvas.width = Math.max(1, Math.round(image.width * scale))
				canvas.height = Math.max(1, Math.round(image.height * scale))
				const context = canvas.getContext('2d')
				if (!context) {
					reject(new Error('canvas_failed'))
					return
				}
				context.fillStyle = '#000'
				context.fillRect(0, 0, canvas.width, canvas.height)
				context.drawImage(image, 0, 0, canvas.width, canvas.height)
				resolve(canvas.toDataURL('image/jpeg', quality))
			}
			image.src = String(reader.result)
		}
		reader.readAsDataURL(file)
	})
}
