<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import type Konva from 'konva'
import { MousePointer2 } from '@lucide/vue'
import type { Patch } from '@/types'
import ElementNode from './ElementNode.vue'
import TextEditor from './TextEditor.vue'
import { useInteraction } from '@/composables/useInteraction'
import { anchorPoint, connectorPoints, elementBox, measureText, SIDES } from '@/lib/geometry'
import { contentLayerRef, stageRef } from '@/lib/stage'
import { useBoardStore } from '@/stores/board'
import { useCollabStore } from '@/stores/collab'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const board = useBoardStore()
const ui = useUiStore()
const editor = useEditorStore()
const collab = useCollabStore()

const root = ref<HTMLDivElement | null>(null)
const surface = ref<HTMLDivElement | null>(null)
const stage = ref<{ getStage(): Konva.Stage } | null>(null)
const layer = ref<{ getNode(): Konva.Layer } | null>(null)
const transformer = ref<{ getNode(): Konva.Transformer } | null>(null)
const coarse = window.matchMedia('(pointer: coarse)').matches

useInteraction(surface)

// suppress the emulated mouse events, which would steal focus from a newly opened text box
const onTouchEnd = (e: TouchEvent) => e.cancelable && e.preventDefault()

useResizeObserver(root, ([entry]) => {
  const { width, height } = entry.contentRect
  const old = ui.size
  ui.size = { width, height }
  // keep the same world point in the middle
  ui.setViewport({ ...ui.viewport, x: ui.viewport.x + (width - old.width) / 2, y: ui.viewport.y + (height - old.height) / 2 }, false)
})

onMounted(() => {
  stageRef.value = stage.value!.getStage()
  contentLayerRef.value = layer.value!.getNode()
  const rect = root.value!.getBoundingClientRect()
  ui.size = { width: rect.width, height: rect.height }
  ui.viewport = { x: rect.width / 2, y: rect.height / 2, scale: 1 }
  if (board.ordered.length) editor.fitToScreen()
})

const stageConfig = computed(() => ({
  width: ui.size.width,
  height: ui.size.height,
  x: ui.viewport.x,
  y: ui.viewport.y,
  scaleX: ui.viewport.scale,
  scaleY: ui.viewport.scale,
}))

const gridStyle = computed(() => {
  const { x, y, scale } = ui.viewport
  let gap = 24 * scale
  while (gap < 14) gap *= 4
  return {
    backgroundImage: `radial-gradient(circle, ${ui.isDark ? '#334155' : '#cbd5e1'} 1.2px, transparent 1.3px)`,
    backgroundSize: `${gap}px ${gap}px`,
    backgroundPosition: `${x - gap / 2}px ${y - gap / 2}px`,
  }
})

const cursorClass = computed(() => {
  if (ui.tool === 'hand' || ui.spaceHeld || (ui.readOnly && ui.tool !== 'laser')) return 'cursor-grab active:cursor-grabbing'
  if (ui.tool === 'select') return 'cursor-default'
  if (ui.tool === 'text') return 'cursor-text'
  return 'cursor-crosshair'
})

// ───────── transformer ─────────

const transformable = computed(() =>
  ui.readOnly || ui.editingId ? [] : editor.selected.filter((el) => el.type !== 'connector'),
)

const transformerConfig = computed(() => {
  const types = new Set(transformable.value.map((e) => e.type))
  const single = transformable.value.length === 1 ? transformable.value[0] : undefined
  const corners = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
  const sides = ['middle-left', 'middle-right', 'top-center', 'bottom-center']
  return {
    anchorSize: coarse ? 18 : 9,
    anchorCornerRadius: coarse ? 9 : 2,
    rotateAnchorOffset: coarse ? 36 : 26,
    anchorStroke: '#6366f1',
    anchorFill: '#ffffff',
    borderStroke: '#6366f1',
    ignoreStroke: true,
    flipEnabled: false,
    rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315],
    keepRatio: types.has('text') || types.has('image') || types.has('pen') || types.has('brush'),
    enabledAnchors: single?.type === 'text' ? [...corners, 'middle-left', 'middle-right'] : [...corners, ...sides],
  }
})

watch(
  [() => board.ordered, transformable],
  async () => {
    await nextTick()
    const content = contentLayerRef.value
    const tr = transformer.value?.getNode()
    if (!content || !tr) return
    const nodes = new Map(content.getChildren().map((n) => [n.id(), n]))
    board.ordered.forEach((el, index) => {
      const node = nodes.get(el.id)
      if (node && node.zIndex() !== index) node.zIndex(index)
    })
    tr.nodes(transformable.value.map((el) => nodes.get(el.id)).filter((n): n is Konva.Group => !!n))
    tr.forceUpdate()
  },
  { flush: 'post', immediate: true },
)

/** Turn Konva's scale into real geometry on every step so text and strokes never stretch */
function onTransform() {
  const tr = transformer.value!.getNode()
  const changes = tr.nodes().flatMap((node) => {
    const el = board.display[node.id()]
    if (!el) return []
    const sx = node.scaleX()
    const sy = node.scaleY()
    const patch: Patch = { x: node.x(), y: node.y(), rotation: node.rotation() }
    if (Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6) {
      if (el.type === 'text') {
        const uniform = Math.abs(sx - sy) < 0.01
        const fontSize = uniform ? Math.max(6, el.fontSize * sx) : el.fontSize
        const width = Math.max(20, el.width * sx)
        Object.assign(patch, { fontSize, width, autoWidth: false, height: measureText({ ...el, fontSize }, el.text, width).height })
      } else {
        const stroked = !!el.points
        patch.width = Math.max(stroked ? 0 : 8, el.width * sx)
        patch.height = Math.max(stroked ? 0 : 8, el.height * sy)
        if (el.points) patch.points = el.points.map((v, i) => v * (i % 2 ? sy : sx))
      }
      node.scale({ x: 1, y: 1 })
    }
    return [{ id: el.id, patch }]
  })
  board.preview(changes)
}

function onTransformEnd() {
  ui.busy = false
  const update = Object.entries(board.localPreview).map(([id, patch]) => ({ id, patch }))
  if (update.length) board.commit({ update })
}

// ───────── overlays ─────────

const px = computed(() => 1 / ui.viewport.scale)

const connectorSelection = computed(() =>
  editor.selected
    .filter((el) => el.type === 'connector')
    .map((el) => {
      const points = connectorPoints(el, board.display)
      return { id: el.id, points, bezier: el.routing === 'curved', ends: [points.slice(0, 2), points.slice(-2)] }
    }),
)

const anchors = computed(() => {
  const el = ui.anchorTarget ? board.display[ui.anchorTarget] : undefined
  return el ? SIDES.map((side) => anchorPoint(el, side)) : []
})

const remoteSelections = computed(() =>
  collab.peerList.flatMap((peer) =>
    peer.selection.flatMap((id) => {
      const el = board.display[id]
      return el ? [{ key: peer.id + id, color: peer.color, box: elementBox(el, board.display) }] : []
    }),
  ),
)

const trails = computed(() =>
  ui.trails.map((t) => ({ ...t, flat: t.points.flatMap((p) => [p.x, p.y]) })).map((t) => ({
    ...t,
    // a lone point still needs a segment to be visible
    flat: t.flat.length === 2 ? [...t.flat, t.flat[0] + 0.1, t.flat[1]] : t.flat,
  })),
)

const cursors = computed(() =>
  collab.peerList
    .filter((p) => p.cursor)
    .map((p) => ({ ...p, x: p.cursor!.x * ui.viewport.scale + ui.viewport.x, y: p.cursor!.y * ui.viewport.scale + ui.viewport.y })),
)
</script>

<template>
  <div ref="root" class="absolute inset-0 overflow-hidden" :class="ui.isDark ? 'bg-slate-900' : 'bg-slate-50'">
    <div ref="surface" class="board-surface absolute inset-0" :class="cursorClass" :style="gridStyle" @touchend="onTouchEnd" @contextmenu.prevent>
      <v-stage ref="stage" :config="stageConfig">
        <v-layer ref="layer">
          <ElementNode
            v-for="el in board.ordered"
            :key="el.id"
            :el="el"
            :map="board.display"
            :dark="ui.isDark"
            :editing="ui.editingId === el.id"
          />
        </v-layer>

        <v-layer>
          <v-rect
            v-for="s in remoteSelections"
            :key="s.key"
            :config="{ ...s.box, stroke: s.color, strokeWidth: 1.5 * px, dash: [6 * px, 4 * px], listening: false }"
          />
          <template v-for="c in connectorSelection" :key="c.id">
            <v-line :config="{ points: c.points, bezier: c.bezier, stroke: '#6366f1', strokeWidth: 1.5 * px, dash: [5 * px, 4 * px], listening: false }" />
            <template v-if="!ui.readOnly && ui.selection.length === 1">
              <v-circle
                v-for="(end, i) in c.ends"
                :key="i"
                :config="{ x: end[0], y: end[1], radius: (coarse ? 11 : 6) * px, fill: '#ffffff', stroke: '#6366f1', strokeWidth: 2 * px, listening: false }"
              />
            </template>
          </template>
          <v-circle
            v-for="(a, i) in anchors"
            :key="'anchor' + i"
            :config="{ x: a.x, y: a.y, radius: 5 * px, fill: '#6366f1', stroke: '#ffffff', strokeWidth: 2 * px, listening: false }"
          />
          <v-rect
            v-if="ui.marquee"
            :config="{ ...ui.marquee, fill: '#6366f11a', stroke: '#6366f1', strokeWidth: px, listening: false }"
          />
          <template v-for="t in trails" :key="t.id">
            <v-line
              :config="{ points: t.flat, stroke: t.color, strokeWidth: t.width, opacity: t.kind === 'laser' ? 0.85 : 0.4, lineCap: 'round', lineJoin: 'round', tension: 0.4, shadowColor: t.color, shadowBlur: t.kind === 'laser' ? 16 : 0, listening: false }"
            />
            <v-line
              v-if="t.kind === 'laser'"
              :config="{ points: t.flat, stroke: '#ffffff', strokeWidth: t.width * 0.3, lineCap: 'round', lineJoin: 'round', tension: 0.4, listening: false }"
            />
          </template>
          <v-transformer
            ref="transformer"
            :config="transformerConfig"
            @transformstart="ui.busy = true"
            @transform="onTransform"
            @transformend="onTransformEnd"
          />
        </v-layer>
      </v-stage>
    </div>

    <TextEditor />

    <div class="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        v-for="c in cursors"
        :key="c.id"
        class="absolute top-0 left-0 transition-transform duration-75 ease-linear"
        :style="{ transform: `translate(${c.x}px, ${c.y}px)` }"
      >
        <MousePointer2 class="-mt-0.5 -ml-0.5 size-5 drop-shadow" :color="c.color" :fill="c.color" />
        <span class="ml-4 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-white shadow" :style="{ background: c.color }">
          {{ c.name }}
        </span>
      </div>
      <span
        v-for="p in ui.particles"
        :key="p.id"
        class="poof"
        :style="{ left: `${p.x}px`, top: `${p.y}px`, background: p.color, '--dx': `${p.dx}px`, '--dy': `${p.dy}px` }"
      />
    </div>
  </div>
</template>
