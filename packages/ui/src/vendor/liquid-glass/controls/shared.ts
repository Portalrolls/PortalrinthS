import { h, ref, shallowRef, watch, watchPostEffect, type PropType, type VNodeChild } from 'vue'

export type Theme = 'light' | 'dark'

/** Keep controls usable with an initial value alone, while still accepting parent updates. */
export function useSyncedState<T>(read: () => T, notify: (value: T) => void) {
	const state = shallowRef<T>(read())
	watch(read, (next) => {
		state.value = next
	})
	return [
		state,
		(next: T) => {
			if (Object.is(state.value, next)) return
			state.value = next
			notify(next)
		},
	] as const
}

export const focusRing =
	'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]'

export const optionalBoolean = { type: Boolean, default: undefined }
export const toggleProps = {
	modelValue: optionalBoolean,
	checked: optionalBoolean,
	defaultChecked: optionalBoolean,
	description: String,
	theme: String as PropType<Theme>,
	color: String,
	size: { type: String as PropType<'sm' | 'md' | 'lg'>, default: 'md' as const },
	disabled: Boolean,
	name: String,
}

export function toggleLabel(id: string, label: VNodeChild, description?: string, box?: number) {
	return (
		label &&
		h(
			'label',
			{
				for: id,
				class: 'relative flex cursor-pointer flex-col justify-center select-none',
				style: box ? { minHeight: box + 'px' } : undefined,
			},
			[
				h(
					'span',
					{
						class: ['text-[13px] font-medium text-neutral-900 dark:text-white', box && 'leading-5'],
					},
					[label],
				),
				description && h('span', { class: 'text-[12px] text-neutral-500' }, description),
			],
		)
	)
}

export function useElementSize() {
	const element = ref<HTMLElement | null>(null)
	const width = ref(0)
	watchPostEffect((cleanup) => {
		const el = element.value
		if (!el) return
		const update = () => {
			width.value = el.offsetWidth
		}
		update()
		if (typeof ResizeObserver === 'undefined') return
		const observer = new ResizeObserver(update)
		observer.observe(el)
		cleanup(() => observer.disconnect())
	})
	return [element, width] as const
}
