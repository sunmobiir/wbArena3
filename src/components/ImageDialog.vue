<script setup lang="ts">
import { ref, watch } from 'vue'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const editor = useEditorStore()
const url = ref('')
const loading = ref(false)
const error = ref('')

watch(
  () => ui.imageDialog.open,
  (open) => {
    if (!open) return
    url.value = ''
    error.value = ''
  },
)

async function submit() {
  if (loading.value || !url.value.trim()) return
  loading.value = true
  error.value = ''
  const ok = await editor.addImage(url.value.trim(), ui.imageDialog.x, ui.imageDialog.y)
  loading.value = false
  if (ok) ui.imageDialog.open = false
  else error.value = 'Could not load an image from that address.'
}
</script>

<template>
  <UModal v-model:open="ui.imageDialog.open" title="Add image" description="Paste the web address of a picture.">
    <template #body>
      <form class="flex flex-col gap-3" @submit.prevent="submit">
        <UInput v-model="url" type="url" placeholder="https://example.com/photo.jpg" autofocus class="w-full" aria-label="Image URL" />
        <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="ui.imageDialog.open = false">Cancel</UButton>
          <UButton type="submit" :loading="loading" :disabled="!url.trim()">Add image</UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>
