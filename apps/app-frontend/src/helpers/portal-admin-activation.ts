import { computed, ref } from 'vue'
import { useStorage } from '@vueuse/core'

const API_URL = 'https://mljkiiuxkimgmrdjdctm.supabase.co/functions/v1/portal-admin-activation'
const API_KEY = 'sb_publishable_bElcN2CrXejyx491WiODUg_wdbFpomp'

const deviceId = useStorage('portalrinth-admin-device-id', crypto.randomUUID())
const activated = useStorage('portalrinth-admin-activated', false)
const checked = ref(false)
const busy = ref(false)
const error = ref('')

export const adminSectionsEnabled = computed(() => activated.value)
export const adminActivationBusy = computed(() => busy.value)
export const adminActivationError = computed(() => error.value)

async function request(payload: Record<string, string>) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: API_KEY },
    body: JSON.stringify({ ...payload, deviceId: deviceId.value }),
  })
  const result = await response.json()
  if (!response.ok || !result.ok) throw new Error(result.error ?? 'Activation failed')
  return result
}

export async function refreshAdminActivation() {
  try {
    const result = await request({ action: 'status' })
    activated.value = !!result.activated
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
    error.value = cause instanceof Error ? cause.message : 'Activation failed'
    return false
  } finally {
    busy.value = false
  }
}

void refreshAdminActivation()
