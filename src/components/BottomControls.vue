<script setup lang="ts">
import { ref } from 'vue'
import { Map as MapIcon, Maximize, Minus, Plus, Redo2, Undo2 } from '@lucide/vue'
import Minimap from './Minimap.vue'
import { useBoardStore } from '@/stores/board'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const board = useBoardStore()
const ui = useUiStore()
const editor = useEditorStore()
const showMap = ref(window.innerWidth >= 768)

function history(direction: 'undo' | 'redo') {
  editor.finishEditing()
  board[direction]()
}
</script>

<template>
  <div class="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-wrap-reverse items-end justify-between gap-2 p-2">
    <div class="flex flex-wrap gap-2">
      <div v-if="!ui.readOnly" class="hud pointer-events-auto flex p-1" data-keep-editing>
        <UButton color="neutral" variant="ghost" :icon="Undo2" :disabled="!board.undoStack.length" title="Undo my change (Ctrl+Z)" aria-label="Undo" @click="history('undo')" />
        <UButton color="neutral" variant="ghost" :icon="Redo2" :disabled="!board.redoStack.length" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" @click="history('redo')" />
      </div>
      <div class="hud pointer-events-auto flex items-center p-1">
        <UButton color="neutral" variant="ghost" :icon="Minus" title="Zoom out" aria-label="Zoom out" @click="ui.zoomAt(ui.viewport.scale / 1.25)" />
        <button type="button" class="w-13 cursor-pointer text-center text-xs font-medium tabular-nums" title="Reset to 100%" @click="ui.zoomAt(1)">
          {{ Math.round(ui.viewport.scale * 100) }}%
        </button>
        <UButton color="neutral" variant="ghost" :icon="Plus" title="Zoom in" aria-label="Zoom in" @click="ui.zoomAt(ui.viewport.scale * 1.25)" />
        <UButton color="neutral" variant="ghost" :icon="Maximize" title="Fit to screen (Shift+1)" aria-label="Fit to screen" @click="editor.fitToScreen()" />
        <UButton
          :color="showMap ? 'primary' : 'neutral'"
          :variant="showMap ? 'soft' : 'ghost'"
          :icon="MapIcon"
          title="Toggle minimap"
          aria-label="Toggle minimap"
          @click="showMap = !showMap"
        />
      </div>
    </div>
    <Minimap v-if="showMap" class="pointer-events-auto ml-auto" />
  </div>
</template>
