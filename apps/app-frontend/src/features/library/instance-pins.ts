import { useStorage } from '@vueuse/core'
import { watchEffect } from 'vue'

import { trackEvent } from '@/helpers/analytics'
import type { GameInstance } from '@/helpers/types'

/**
 * Portalrinth's own: pinned instances.
 *
 * The pin is only a badge on the card — nothing is lifted out of its group.
 * Pins live in local storage and are cleaned up when their instance disappears.
 */
export const PINNED_GROUP_ID = 'group:pinned'

const pinnedInstanceIds = useStorage<string[]>('portalrinth-pinned-instances', [])

export function isInstancePinned(instanceId: string): boolean {
	return pinnedInstanceIds.value.includes(instanceId)
}

export function toggleInstancePinned(instanceId: string): void {
	const wasPinned = pinnedInstanceIds.value.includes(instanceId)
	pinnedInstanceIds.value = wasPinned
		? pinnedInstanceIds.value.filter((id) => id !== instanceId)
		: [...pinnedInstanceIds.value, instanceId]
	trackEvent(wasPinned ? 'InstanceUnpin' : 'InstancePin')
}

/** Forget the pins of instances that no longer exist. Call from the library page. */
export function useInstancePins(instances: () => GameInstance[]): void {
	watchEffect(() => {
		const knownIds = new Set(instances().map((instance) => instance.id))
		if (pinnedInstanceIds.value.every((id) => knownIds.has(id))) return
		pinnedInstanceIds.value = pinnedInstanceIds.value.filter((id) => knownIds.has(id))
	})
}
