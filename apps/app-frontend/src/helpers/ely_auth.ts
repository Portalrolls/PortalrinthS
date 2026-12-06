import { invoke } from '@tauri-apps/api/core'

export type ElyCredentials = {
	profile: {
		id: string
		name: string
		skins: unknown[]
		capes: unknown[]
	}
	access_token: string
	active: boolean
	auth_provider: 'ely_by'
}

export async function ely_login(username: string, password: string): Promise<ElyCredentials> {
	return await invoke('plugin:ely-auth|ely_login', { username, password })
}

/**
 * Signs in on Ely.by's own page, in a window of its own.
 *
 * Resolves with the account once it is signed in and saved, or with `null` if
 * the player closed the window — that is a decision, not a failure, and there
 * is nothing to apologise for. It rejects only when Ely.by refused or something
 * genuinely went wrong. Nothing is passed in because nothing about the sign-in
 * belongs to this side any more.
 */
export async function ely_oauth_login(): Promise<ElyCredentials | null> {
	return await invoke('plugin:ely-auth|ely_oauth_login')
}

/**
 * Signs in on Ely.by's code page, in a window like the Microsoft one, the way
 * AstralRinth does. Null is the window closed, the sign-in declined, or the
 * code run out.
 */
export async function ely_device_login(): Promise<ElyCredentials | null> {
	return await invoke('plugin:ely-auth|ely_device_login')
}

export async function ely_logout(user: string): Promise<void> {
	await invoke('plugin:ely-auth|ely_logout', { user })
}

export async function ely_get_users(): Promise<ElyCredentials[]> {
	return await invoke('plugin:ely-auth|ely_get_users')
}

export async function ely_get_default_user(): Promise<string | null> {
	return await invoke('plugin:ely-auth|ely_get_default_user')
}

export async function ely_set_default_user(user: string): Promise<void> {
	await invoke('plugin:ely-auth|ely_set_default_user', { user })
}

/**
 * Opens (or focuses) the embedded Ely.by skin-management window. Listen for
 * the `ely-skin-window-closed` Tauri event to refresh skin previews after the
 * user closes it. With `login` the window opens straight at Ely.by's
 * sign-in form, which is where a session-less skin write sends the player
 * anyway.
 */
export async function ely_open_skin_window(login = false): Promise<void> {
	await invoke('plugin:ely-auth|ely_open_skin_window', { login })
}

/**
 * Who the embedded skin window's Ely.by site session belongs to, or null
 * when nobody is signed in there. The launcher's account token says
 * nothing about the website session: Ely.by decides that on its own
 * cookies, and every skin write the launcher makes goes through them.
 */
export type ElySiteSessionReport = {
	/** `user` — the window's site session is `user`'s; `guest` — nobody is
	 * signed in; `unknown` — the site would not say (page shape changed, the
	 * fetch failed): the interface keeps its banner out of the way. */
	state: 'user' | 'guest' | 'unknown'
	user: string | null
}

export async function ely_site_session_user(): Promise<ElySiteSessionReport> {
	return await invoke('plugin:ely-auth|ely_site_session_user')
}
