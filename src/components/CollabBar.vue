<script setup lang="ts">
import { computed } from 'vue'
import { Eye, Link2, Link2Off, Moon, SquarePen, Sun } from '@lucide/vue'
import { useCollabStore } from '@/stores/collab'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const collab = useCollabStore()
const ui = useUiStore()
const editor = useEditorStore()

const users = computed(() => [{ ...collab.me, name: `${collab.me.name} (you)` }, ...collab.peerList])
const initials = (name: string) => name.split(' ').slice(0, 2).map((w) => w[0]).join('')

/** Show the whole board to someone who has been looking elsewhere */
function toggleSync() {
  ui.syncView = !ui.syncView
  if (ui.syncView) ui.setViewport(ui.viewport)
}
</script>

<template>
  <div class="hud pointer-events-auto flex items-center gap-1 p-1">
    <div class="flex -space-x-2 px-1">
      <UTooltip v-for="u in users.slice(0, 4)" :key="u.id" :text="u.name">
        <span class="flex size-7 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-(--ui-bg)" :style="{ background: u.color }" :aria-label="u.name">
          {{ initials(u.name) }}
        </span>
      </UTooltip>
      <span v-if="users.length > 4" class="flex size-7 items-center justify-center rounded-full bg-elevated text-[10px] font-bold ring-2 ring-(--ui-bg)">
        +{{ users.length - 4 }}
      </span>
    </div>

    <UButton
      :icon="ui.syncView ? Link2 : Link2Off"
      :color="ui.syncView ? 'primary' : 'neutral'"
      :variant="ui.syncView ? 'soft' : 'ghost'"
      :aria-pressed="ui.syncView"
      :title="ui.syncView ? 'Viewport sync is on: pan and zoom are shared' : 'Viewport sync is off'"
      aria-label="Sync viewport"
      @click="toggleSync"
    />
    <UButton
      :icon="ui.readOnly ? Eye : SquarePen"
      :color="ui.readOnly ? 'warning' : 'neutral'"
      :variant="ui.readOnly ? 'soft' : 'ghost'"
      :title="ui.readOnly ? 'View mode: switch to edit' : 'Edit mode: switch to view only'"
      aria-label="Toggle view or edit mode"
      @click="editor.setMode(ui.readOnly ? 'edit' : 'view')"
    >
      {{ ui.readOnly ? 'View' : 'Edit' }}
    </UButton>
    <UButton color="neutral" variant="ghost" :icon="ui.isDark ? Sun : Moon" title="Toggle dark mode" aria-label="Toggle dark mode" @click="ui.isDark = !ui.isDark" />
  </div>
</template>
