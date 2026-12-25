<script setup lang="ts">
import { onMounted, onUnmounted, ref, watchEffect } from 'vue'
import { useElementSize } from '@vueuse/core'
import BoardMenu from './components/BoardMenu.vue'
import BottomControls from './components/BottomControls.vue'
import CollabBar from './components/CollabBar.vue'
import ImageDialog from './components/ImageDialog.vue'
import PropertyPanel from './components/PropertyPanel.vue'
import WhiteboardCanvas from './components/WhiteboardCanvas.vue'
import WhiteboardToolbar from './components/WhiteboardToolbar.vue'
import { useKeyboard } from './composables/useKeyboard'
import { useEditorStore } from './stores/editor'
import { useUiStore } from './stores/ui'

const editor = useEditorStore()
useKeyboard()

const ui = useUiStore()
const header = ref<HTMLElement | null>(null)
const { height: headerHeight } = useElementSize(header, undefined, { box: 'border-box' })
watchEffect(() => headerHeight.value && (ui.headerHeight = headerHeight.value))

// pressing anything outside the text box, panel or menus ends text editing
function outside(e: PointerEvent) {
  const target = e.target as Element
  if (!target.closest('.board-surface, [data-keep-editing], [data-reka-popper-content-wrapper]')) editor.finishEditing()
}
onMounted(() => window.addEventListener('pointerdown', outside, true))
onUnmounted(() => window.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <UApp :toaster="{ position: 'bottom-center' }" :tooltip="{ delayDuration: 250 }">
    <main class="fixed inset-0 overflow-hidden text-default">
      <WhiteboardCanvas />

      <header ref="header" class="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-wrap items-start justify-between gap-2 p-2">
        <BoardMenu class="order-2 lg:order-1" />
        <div class="order-1 flex w-full min-w-0 justify-center lg:order-2 lg:w-auto lg:flex-1">
          <WhiteboardToolbar />
        </div>
        <CollabBar class="order-3" />
      </header>

      <PropertyPanel />
      <BottomControls />
      <ImageDialog />
    </main>
  </UApp>
</template>
