<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue'
import { elementBox, unionBox, type Box } from '@/lib/geometry'
import { resolveColor } from '@/lib/elements'
import { useBoardStore } from '@/stores/board'
import { useUiStore } from '@/stores/ui'

const W = 192
const H = 128

const board = useBoardStore()
const ui = useUiStore()
const canvas = ref<HTMLCanvasElement | null>(null)

const view = computed<Box>(() => {
  const { x, y, scale } = ui.viewport
  return { x: -x / scale, y: -y / scale, width: ui.size.width / scale, height: ui.size.height / scale }
})

const boxes = computed(() => board.ordered.map((el) => ({ el, box: elementBox(el, board.display) })))

/** frozen while dragging, otherwise the map would rescale under the finger */
const frozen = ref<{ k: number; ox: number; oy: number } | null>(null)

const mapping = computed(() => {
  if (frozen.value) return frozen.value
  const all = unionBox([view.value, ...boxes.value.map((b) => b.box)])!
  const k = Math.min(W / all.width, H / all.height) * 0.92
  return { k, ox: (W - all.width * k) / 2 - all.x * k, oy: (H - all.height * k) / 2 - all.y * k }
})

watchPostEffect(() => {
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  const dpr = window.devicePixelRatio || 1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  const { k, ox, oy } = mapping.value
  for (const { el, box } of boxes.value) {
    const color = el.fill !== 'transparent' && el.fill !== 'auto' ? el.fill : resolveColor(el.type === 'text' ? el.textColor : el.stroke, ui.isDark)
    const x = box.x * k + ox
    const y = box.y * k + oy
    const w = Math.max(box.width * k, 2)
    const h = Math.max(box.height * k, 2)
    ctx.globalAlpha = el.type === 'frame' ? 0.5 : 0.8
    if (el.type === 'frame' || el.type === 'connector') {
      ctx.strokeStyle = resolveColor(el.stroke, ui.isDark)
      ctx.strokeRect(x, y, w, h)
    } else {
      ctx.fillStyle = color === 'transparent' ? '#94a3b8' : color
      ctx.fillRect(x, y, w, h)
    }
  }
  ctx.globalAlpha = 1
  const v = view.value
  ctx.fillStyle = '#6366f11f'
  ctx.strokeStyle = '#6366f1'
  ctx.lineWidth = 1.5
  ctx.fillRect(v.x * k + ox, v.y * k + oy, v.width * k, v.height * k)
  ctx.strokeRect(v.x * k + ox, v.y * k + oy, v.width * k, v.height * k)
})

let grab = { x: 0, y: 0 }

function pointer(e: PointerEvent) {
  const rect = canvas.value!.getBoundingClientRect()
  const { k, ox, oy } = mapping.value
  return { x: (e.clientX - rect.left - ox) / k, y: (e.clientY - rect.top - oy) / k }
}

function moveTo(cx: number, cy: number) {
  const { scale } = ui.viewport
  ui.setViewport({ scale, x: ui.size.width / 2 - cx * scale, y: ui.size.height / 2 - cy * scale })
}

function down(e: PointerEvent) {
  frozen.value = mapping.value
  canvas.value!.setPointerCapture(e.pointerId)
  const p = pointer(e)
  const v = view.value
  const inside = p.x >= v.x && p.x <= v.x + v.width && p.y >= v.y && p.y <= v.y + v.height
  grab = inside ? { x: p.x - (v.x + v.width / 2), y: p.y - (v.y + v.height / 2) } : { x: 0, y: 0 }
  moveTo(p.x - grab.x, p.y - grab.y)
}

function move(e: PointerEvent) {
  if (!frozen.value) return
  const p = pointer(e)
  moveTo(p.x - grab.x, p.y - grab.y)
}

const dpr = window.devicePixelRatio || 1
</script>

<template>
  <canvas
    ref="canvas"
    class="hud block cursor-move touch-none"
    :width="W * dpr"
    :height="H * dpr"
    :style="{ width: `${W}px`, height: `${H}px` }"
    aria-label="Minimap: drag to move the viewport"
    @pointerdown="down"
    @pointermove="move"
    @pointerup="frozen = null"
    @pointercancel="frozen = null"
    @lostpointercapture="frozen = null"
  />
</template>
