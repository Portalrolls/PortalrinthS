<template>
        <button
                :id="id"
                type="button"
                :role="indeterminate ? 'checkbox' : 'switch'"
                :aria-checked="indeterminate ? 'mixed' : modelValue"
                :disabled="disabled"
                :data-glass-host="liquidGlassActive ? '' : undefined"
                :data-glass-kind="liquidGlassActive ? 'toggle' : undefined"
                class="group relative inline-flex shrink-0 touch-manipulation items-center rounded-full m-0 p-1 transition-[background-color,border-color,opacity] duration-200 cursor-pointer border border-solid border-surface-5"
                :class="[
                        small ? 'h-5 !w-[40px]' : 'h-6 !w-[48px]',
                        indeterminate || modelValue ? 'bg-brand' : 'bg-button-bg',
                        disabled ? 'opacity-50 cursor-not-allowed' : '',
                ]"
                @click="toggle"
        >
                <GlassLayer v-if="liquidGlassActive" material="clear" :tint="0.12" :blur="0.8" :optics="{ dispersion: 0.2, frostMix: 0.72, saturation: 1.35 }" :swell="false" :pull="false" />
                <span
                        class="rounded-full transition-[transform,background-color,width,height,margin] duration-200"
                        :class="[
                                indeterminate
                                        ? small
                                                ? 'h-0.5 w-2.5 translate-x-[11px] bg-brand-inverted'
                                                : 'h-0.5 w-3 translate-x-[14px] bg-brand-inverted'
                                        : modelValue
                                                ? small
                                                        ? 'h-3 w-3 translate-x-[20px] bg-brand-inverted'
                                                        : 'h-4 w-4 translate-x-[24px] bg-brand-inverted'
                                                : small
                                                        ? 'h-3 w-3 '
                                                        : 'h-4 w-4 ',
                                disabled
                                        ? ''
                                        : indeterminate
                                                ? 'group-hover:scale-x-110 group-active:scale-x-75'
                                                : small
                                                        ? 'group-hover:w-[14px] group-hover:h-[14px] group-hover:m-[-1px] group-active:w-[10px] group-active:h-[10px] group-active:m-[1px]'
                                                        : 'group-hover:w-[18px] group-hover:h-[18px] group-hover:m-[-1px] group-active:w-[14px] group-active:h-[14px] group-active:m-[1px]',
                        ]"
                        :style="{ backgroundColor: indeterminate || modelValue ? 'var(--color-accent-contrast, #fff)' : 'var(--color-contrast, #202124)' }"
                />
        </button>
</template>

<script setup lang="ts">
import { GlassLayer } from '../../vendor/liquid-glass/glass-layer'
import { liquidGlassActive } from '../../vendor/liquid-glass/glass-mode'

const props = defineProps<{
        id?: string
        disabled?: boolean
        small?: boolean
        indeterminate?: boolean
}>()

const modelValue = defineModel<boolean>()

function toggle() {
        if (!props.disabled) {
                modelValue.value = !modelValue.value
        }
}
</script>
