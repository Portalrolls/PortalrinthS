<script setup lang="ts">
import { ref } from 'vue'
import { activateAdminKey, adminActivationBusy, adminActivationError, adminSectionsEnabled } from '@/helpers/portal-admin-activation'

const key = ref('')
async function activate() {
  if (await activateAdminKey(key.value)) key.value = ''
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <div>
      <h2 class="m-0 text-lg font-semibold text-contrast">Portalrinth admin access</h2>
      <p class="mt-1 text-sm text-secondary">One-time key activation for this installation. The key is checked by the Portalrinth server.</p>
    </div>
    <p v-if="adminSectionsEnabled" class="text-sm text-brand">Admin access is active on this device.</p>
    <template v-else>
      <input v-model="key" type="password" autocomplete="off" spellcheck="false" placeholder="PortalR…"
        class="w-full rounded-lg border border-button-border bg-bg p-3 text-contrast" />
      <button type="button" :disabled="adminActivationBusy || !key.trim()" @click="activate"
        class="w-fit rounded-lg bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
        {{ adminActivationBusy ? 'Checking…' : 'Activate' }}
      </button>
      <p v-if="adminActivationError" class="text-sm text-red">{{ adminActivationError }}</p>
    </template>
  </section>
</template>
