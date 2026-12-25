<script setup lang="ts">
import { computed } from 'vue'
import { resolveColor } from '@/lib/elements'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ modelValue: string; colors: string[]; label: string; variant: 'stroke' | 'fill' | 'text' }>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()
const ui = useUiStore()

const css = (c: string) =>
  c === 'transparent' ? 'repeating-conic-gradient(#cbd5e1 0 25%, #fff 0 50%) 0 0 / 8px 8px' : resolveColor(c, ui.isDark)
const hex = computed(() => (props.modelValue.startsWith('#') ? props.modelValue : '#6366f1'))
</script>

<template>
  <UPopover :content="{ sideOffset: 8 }">
    <UButton color="neutral" variant="ghost" size="sm" square :aria-label="label" :title="label">
      <span v-if="variant === 'text'" class="flex size-4 flex-col items-center justify-center text-xs leading-3 font-bold">
        A<span class="mt-px h-1 w-4 rounded-sm" :style="{ background: css(modelValue) }" />
      </span>
      <span
        v-else
        class="block size-4 rounded-full"
        :class="variant === 'stroke' ? 'border-4 !bg-transparent' : 'border border-default'"
        :style="variant === 'stroke' ? { borderColor: resolveColor(modelValue === 'transparent' ? '#cbd5e1' : modelValue, ui.isDark) } : { background: css(modelValue) }"
      />
    </UButton>
    <template #content>
      <div class="grid grid-cols-6 gap-1.5 p-2" data-keep-editing @mousedown.prevent>
        <button
          v-for="c in colors"
          :key="c"
          type="button"
          class="size-6 cursor-pointer rounded-full border border-default"
          :class="c === modelValue && 'ring-2 ring-primary ring-offset-2 ring-offset-(--ui-bg)'"
          :style="{ background: css(c) }"
          :aria-label="`${label}: ${c}`"
          :title="c"
          @click="emit('update:modelValue', c)"
        />
        <label class="col-span-6 mt-1 flex cursor-pointer items-center justify-between text-xs text-muted" @mousedown.stop>
          Custom
          <input type="color" class="h-6 w-10 cursor-pointer" :value="hex" @change="emit('update:modelValue', ($event.target as HTMLInputElement).value)" />
        </label>
      </div>
    </template>
  </UPopover>
</template>
