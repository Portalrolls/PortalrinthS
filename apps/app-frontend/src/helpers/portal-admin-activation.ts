import { computed, ref } from 'vue'
import { useStorage } from '@vueuse/core'

const API_URL = 'https://mljkiiuxkimgmrdjdctm.supabase.co/functions/v1/portal-admin-activation'
const API_KEY = 'sb_publishable_bElcN2CrXejyx491WiODUg_wdbFpomp'

const deviceId = useStorage('portalrinth-admin-device-id', crypto.randomUUID())
const activated = useStorage<boolean>('portalrinth-admin-activated', false)
const checked = ref(false)
const busy = ref(false)
const error = ref('')

export const adminSectionsEnabled = computed(() => __PORTALRINTH_ADMIN_BUILD__ || activated.value)
export const adminActivationBusy = computed(() => busy.value)
export const adminActivationError = computed(() => error.value)

async function request(payload: Record<string, string>) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: API_KEY },
    body: JSON.stringify({ ...payload, deviceId: deviceId.value }),
  })
  const result = await response.json()
  if (!response.ok || !result.ok) throw new Error(result.error === 'invalid_or_used' || result.error === 'KEY_ALREADY_USED' ? 'used' : 'invalid')
  return result
}

export async function refreshAdminActivation() {
  // A previously confirmed activation is cached in the app config. Avoid a network
  // round-trip on every launch and keep admin UI available while offline.
  if (activated.value) {
    checked.value = true
    return
  }
  try {
    const result = await request({ action: 'status' })
    if (result.activated) activated.value = true
  } catch {
    // Keep the last confirmed state while offline; route gates remain local UI only.
  } finally {
    checked.value = true
  }
}

export async function activateAdminKey(key: string) {
  busy.value = true
  error.value = ''
  try {
    const result = await request({ action: 'activate', key: key.trim() })
    activated.value = !!result.activated
    return true
  } catch (cause) {
    error.value = cause instanceof TypeError ? 'network' : cause instanceof Error ? cause.message : 'generic'
    return false
  } finally {
    busy.value = false
  }
}

void refreshAdminActivation()
