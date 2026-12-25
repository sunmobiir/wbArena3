<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { captionBox, measureText, toWorld, LINE_HEIGHT } from '@/lib/geometry'
import { resolveColor } from '@/lib/elements'
import { useBoardStore } from '@/stores/board'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const board = useBoardStore()
const ui = useUiStore()
const editor = useEditorStore()
const input = ref<HTMLTextAreaElement | null>(null)

const el = computed(() => (ui.editingId ? board.display[ui.editingId] : undefined))

const style = computed(() => {
  const e = el.value
  if (!e) return {}
  const box =
    e.type === 'text'
      ? { x: 0, y: 0, width: e.width + 6, height: e.height + 4 }
      : e.type === 'frame'
        ? { x: 12, y: 10, width: Math.max(e.width - 24, 40), height: e.fontSize * LINE_HEIGHT }
        : captionBox(e)
  const origin = toWorld(e, box.x, box.y)
  const v = ui.viewport
  const centered = e.type !== 'text' && e.type !== 'frame'
  const free = centered ? box.height - measureText(e, e.text, box.width).height : 0
  const top = e.verticalAlign === 'middle' ? free / 2 : e.verticalAlign === 'bottom' ? free : 0
  return {
    left: `${origin.x * v.scale + v.x}px`,
    top: `${origin.y * v.scale + v.y}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    paddingTop: `${Math.max(0, top)}px`,
    transform: `scale(${v.scale}) rotate(${e.rotation}deg)`,
    fontSize: `${e.fontSize}px`,
    fontFamily: e.fontFamily,
    fontWeight: e.bold ? 700 : 400,
    fontStyle: e.italic ? 'italic' : 'normal',
    textDecoration: [e.underline ? 'underline' : '', e.strike ? 'line-through' : ''].join(' '),
    textAlign: e.align,
    lineHeight: LINE_HEIGHT,
    color: resolveColor(e.textColor, ui.isDark, e.fill),
  }
})

watch(
  () => ui.editingId,
  async (id) => {
    if (!id) return
    await nextTick()
    input.value?.focus()
    input.value?.select()
  },
)

function keydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || el.value?.type === 'frame'))) {
    e.preventDefault()
    editor.finishEditing()
  }
}
</script>

<template>
  <textarea
    v-if="el"
    ref="input"
    data-keep-editing
    aria-label="Element text"
    class="absolute z-10 m-0 resize-none overflow-hidden border-0 bg-transparent p-0 whitespace-pre-wrap break-words outline-1 outline-dashed outline-indigo-400"
    style="transform-origin: 0 0"
    :style="style"
    :value="el.text"
    :placeholder="el.type === 'text' ? 'Type something' : ''"
    @input="editor.typeText(($event.target as HTMLTextAreaElement).value)"
    @keydown="keydown"
  />
</template>
