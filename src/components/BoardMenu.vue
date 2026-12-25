<script setup lang="ts">
import { computed, ref } from 'vue'
import { ClipboardPaste, FileDown, FileImage, FileUp, Menu, SquareDashedMousePointer, Trash2 } from '@lucide/vue'
import { exportJson, exportPng, readBoardFile } from '@/lib/io'
import { useBoardStore } from '@/stores/board'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const board = useBoardStore()
const ui = useUiStore()
const editor = useEditorStore()
const toast = useToast()
const file = ref<HTMLInputElement | null>(null)

function png() {
  editor.finishEditing()
  if (!board.ordered.length) return toast.add({ title: 'The board is empty', color: 'warning' })
  try {
    const skipped = exportPng(board.ordered, ui.isDark)
    if (skipped) toast.add({ title: `${skipped} image(s) left out`, description: 'Their host does not allow export (CORS).', color: 'warning' })
  } catch {
    toast.add({ title: 'PNG export failed', color: 'error' })
  }
}

function json() {
  editor.finishEditing()
  exportJson(board.ordered)
}

async function importFile(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = input.files?.[0]
  input.value = ''
  if (!picked || ui.readOnly) return
  try {
    const list = readBoardFile(await picked.text())
    editor.finishEditing()
    // one transaction: a single undo brings the previous board back
    board.commit({ remove: Object.keys(board.elements), add: list })
    ui.selection = []
    editor.fitToScreen()
    toast.add({ title: `Imported ${list.length} element(s)`, description: 'Undo restores the previous board.', color: 'success' })
  } catch {
    toast.add({ title: 'Import failed', description: 'That file is not a valid board JSON.', color: 'error' })
  }
}

function clear() {
  editor.finishEditing()
  board.removeElements(Object.keys(board.elements))
  ui.selection = []
}

const items = computed(() => [
  [
    { label: 'Export as PNG', icon: FileImage, onSelect: png },
    { label: 'Export as JSON', icon: FileDown, onSelect: json },
    { label: 'Import JSON…', icon: FileUp, disabled: ui.readOnly, onSelect: () => file.value?.click() },
  ],
  [
    { label: 'Paste', icon: ClipboardPaste, disabled: ui.readOnly, onSelect: () => void editor.paste() },
    { label: 'Select all', icon: SquareDashedMousePointer, disabled: ui.readOnly, onSelect: () => editor.selectAll() },
    { label: 'Clear board', icon: Trash2, color: 'error' as const, disabled: ui.readOnly, onSelect: clear },
  ],
])
</script>

<template>
  <div class="hud pointer-events-auto flex items-center gap-1 p-1">
    <UDropdownMenu :items="items" :content="{ align: 'start' }">
      <UButton color="neutral" variant="ghost" :icon="Menu" aria-label="Board menu" title="Export, import and more" />
    </UDropdownMenu>
    <span class="pr-2 text-sm font-semibold">Boardly</span>
    <input ref="file" type="file" accept="application/json,.json" class="hidden" @change="importFile" />
  </div>
</template>
