import {
	Select,
	SelectContent,
	SelectItem,
	SelectLabel,
	SelectList,
	SelectTrigger,
	SelectValue,
} from '@ui-sdk/vue/select'
import { defineComponent, h, type PropType, type VNodeChild } from 'vue'
import type { GlassTempo } from './engine'
import { GlassPopupAnchor, GlassPopupSurface, useGlassPopup } from './glass-popup'

export type GlassSelectOption = { value: string; label: VNodeChild; disabled?: boolean }
export type GlassSelectProps = {
	label?: VNodeChild
	options: GlassSelectOption[]
	value?: string | null
	modelValue?: string | null
	defaultValue?: string | null
	onValueChange?: (value: string | null) => void
	placeholder?: string
	disabled?: boolean
	name?: string
	tempo?: GlassTempo
	className?: string
}

const nullable = String as PropType<string | null>
export const GlassSelect = defineComponent({
	name: 'GlassSelect',
	inheritAttrs: false,
	props: {
		label: null as unknown as PropType<VNodeChild>,
		options: { type: Array as PropType<GlassSelectOption[]>, required: true },
		value: nullable,
		modelValue: nullable,
		defaultValue: nullable,
		placeholder: String,
		disabled: Boolean,
		name: String,
		tempo: String as PropType<GlassTempo>,
		className: String,
	},
	emits: ['update:modelValue', 'update:value', 'valueChange'],
	setup(props, { slots, attrs, emit }) {
		const popup = useGlassPopup({ matchWidth: true, tempo: () => props.tempo })
		return () => {
			const { class: classes, style, ...rest } = attrs
			return h(
				Select,
				{
					...rest,
					value: props.modelValue === undefined ? props.value : props.modelValue,
					defaultValue: props.defaultValue,
					placeholder: props.placeholder,
					disabled: props.disabled,
					name: props.name,
					onValueChange: (next: unknown) => emit('valueChange', next ?? null),
					'onUpdate:modelValue': (next: unknown) => {
						emit('update:modelValue', next ?? null)
						emit('update:value', next ?? null)
					},
				},
				() => [
					h('div', { class: ['flex w-64 flex-col gap-2', classes, props.className], style }, [
						h(
							SelectLabel,
							{ class: 'text-sm font-medium text-neutral-900 dark:text-white' },
							() => slots.label?.() ?? props.label,
						),
						h(
							SelectTrigger,
							{
								'data-glass-host': '',
								class:
									'flex h-12 w-full cursor-pointer items-center justify-between rounded-full border border-black/10 bg-white/60 pr-4 pl-5 text-[15px] font-medium text-neutral-900 outline-none select-none focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/15 dark:bg-white/10 dark:text-white data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
							},
							() => [
								h(GlassPopupAnchor, { popup }),
								h(SelectValue, {}, slots.value ? { default: slots.value } : {}),
								h(
									'svg',
									{
										'aria-hidden': true,
										viewBox: '0 0 24 24',
										fill: 'none',
										stroke: 'currentColor',
										'stroke-width': 2,
										'stroke-linecap': 'round',
										'stroke-linejoin': 'round',
										class: 'size-4 shrink-0 opacity-60',
									},
									[h('path', { d: 'm6 9 6 6 6-6' })],
								),
							],
						),
					]),
					h(
						SelectContent,
						{
							'data-glass-popup': '',
							'data-glass-skip': '',
							sideOffset: 12,
							class:
								'w-(--anchor-width) rounded-3xl p-1.5 text-[15px] text-neutral-900 outline-none data-[glass-tone=dark]:text-white data-[glass-tone=light]:text-neutral-900',
						},
						() => [
							h(GlassPopupSurface, { popup }),
							h(SelectList, { class: 'max-h-72 overflow-y-auto rounded-[18px] outline-none' }, () =>
								props.options.map((option, index) =>
									h(
										SelectItem,
										{
											key: option.value,
											value: option.value,
											disabled: option.disabled,
											label: typeof option.label === 'string' ? option.label : undefined,
											style: { '--glass-i': index },
											class:
												'relative flex h-10 cursor-pointer items-center rounded-2xl px-3.5 font-medium outline-none select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-black/8 data-[selected]:font-semibold dark:data-[highlighted]:bg-white/12',
										},
										() => slots.option?.({ option, index }) ?? option.label,
									),
								),
							),
						],
					),
				],
			)
		}
	},
})

export default GlassSelect
