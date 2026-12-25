<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import {
  Brush, Circle, Diamond, Eraser, Frame, Hand, Image, MousePointer2, Pencil,
  Slash, Spline, Square, StickyNote, Triangle, Type, WandSparkles,
} from '@lucide/vue'
import type { Tool } from '@/types'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const editor = useEditorStore()

interface Item { tool: Tool; label: string; key: string; icon: Component }

const shapes: Item[] = [
  { tool: 'line', label: 'Line', key: 'L', icon: Slash },
  { tool: 'rectangle', label: 'Rectangle', key: 'R', icon: Square },
  { tool: 'ellipse', label: 'Ellipse', key: 'O', icon: Circle },
  { tool: 'diamond', label: 'Diamond', key: 'D', icon: Diamond },
  { tool: 'triangle', label: 'Triangle', key: 'G', icon: Triangle },
]

const before: Item[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: MousePointer2 },
  { tool: 'hand', label: 'Hand', key: 'H', icon: Hand },
]
const after: Item[] = [
  { tool: 'connector', label: 'Smart connector', key: 'C', icon: Spline },
  { tool: 'text', label: 'Text', key: 'T', icon: Type },
  { tool: 'pen', label: 'Pen', key: 'P', icon: Pencil },
  { tool: 'brush', label: 'Brush', key: 'B', icon: Brush },
  { tool: 'note', label: 'Sticky note', key: 'N', icon: StickyNote },
  { tool: 'frame', label: 'Frame', key: 'F', icon: Frame },
  { tool: 'image', label: 'Image from URL', key: 'I', icon: Image },
  { tool: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
  { tool: 'laser', label: 'Laser pointer', key: 'K', icon: WandSparkles },
]

const lastShape = ref<Item>(shapes[1])
watch(
  () => ui.tool,
  (tool) => (lastShape.value = shapes.find((s) => s.tool === tool) ?? lastShape.value),
)
const shapeActive = computed(() => shapes.some((s) => s.tool === ui.tool))

const shapeItems = computed(() =>
  shapes.map((s) => ({
    label: s.label,
    icon: s.icon,
    kbds: [s.key],
    color: ui.tool === s.tool ? ('primary' as const) : ('neutral' as const),
    onSelect: () => editor.setTool(s.tool),
  })),
)

const viewTools = computed(() => [before[1], after[after.length - 1]])
const leading = computed(() => (ui.readOnly ? viewTools.value : before))
</script>

<template>
  <nav class="hud pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 p-1" aria-label="Whiteboard tools" data-keep-editing>
    <UTooltip v-for="item in leading" :key="item.tool" :text="item.label" :kbds="[item.key]">
      <UButton
        :icon="item.icon"
        :color="ui.tool === item.tool ? 'primary' : 'neutral'"
        :variant="ui.tool === item.tool ? 'solid' : 'ghost'"
        :aria-label="item.label"
        :aria-pressed="ui.tool === item.tool"
        class="shrink-0"
        @click="editor.setTool(item.tool)"
      />
    </UTooltip>

    <template v-if="!ui.readOnly">
      <UDropdownMenu :items="shapeItems" :content="{ align: 'start' }">
        <UButton
          :icon="lastShape.icon"
          trailing-icon="i-lucide-chevron-down"
          :color="shapeActive ? 'primary' : 'neutral'"
          :variant="shapeActive ? 'solid' : 'ghost'"
          :ui="{ trailingIcon: 'size-3 -ml-1' }"
          aria-label="Shapes"
          title="Shapes"
          class="shrink-0"
        />
      </UDropdownMenu>

      <UTooltip v-for="item in after" :key="item.tool" :text="item.label" :kbds="[item.key]">
        <UButton
          :icon="item.icon"
          :color="ui.tool === item.tool ? 'primary' : 'neutral'"
          :variant="ui.tool === item.tool ? 'solid' : 'ghost'"
          :aria-label="item.label"
          :aria-pressed="ui.tool === item.tool"
          class="shrink-0"
          @click="editor.setTool(item.tool)"
        />
      </UTooltip>
    </template>
  </nav>
</template>
