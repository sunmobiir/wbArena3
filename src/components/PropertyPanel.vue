<script setup lang="ts">
import { computed, ref } from 'vue'
import { useElementSize } from '@vueuse/core'
import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart,
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Blend, Bold, BringToFront, ClipboardPaste, Copy, CopyPlus,
  CornerDownRight, Ellipsis, Italic, Layers, Minus, SendToBack, Slash, Spline, Strikethrough, Trash2, Underline,
} from '@lucide/vue'
import type { ElementType, Patch, Tool } from '@/types'
import ColorPicker from './ColorPicker.vue'
import { COLORS, FILLS, FONT_SIZES, FONTS, SHAPES, STROKE_SIZES } from '@/lib/elements'
import { elementBox, unionBox } from '@/lib/geometry'
import { useBoardStore } from '@/stores/board'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const board = useBoardStore()
const ui = useUiStore()
const editor = useEditorStore()

const TOOLS_WITH_OPTIONS: Tool[] = [...SHAPES, 'line', 'text', 'pen', 'brush', 'frame', 'note', 'image', 'connector', 'eraser', 'laser']

const hasSelection = computed(() => editor.selected.length > 0 && !ui.readOnly)
const visible = computed(() => !ui.busy && (hasSelection.value || TOOLS_WITH_OPTIONS.includes(ui.tool)))

/** Which element types (or tool) the controls apply to */
const kinds = computed<(ElementType | Tool)[]>(() =>
  hasSelection.value ? [...new Set(editor.selected.map((e) => e.type))] : [ui.tool],
)
const any = (...list: (ElementType | Tool)[]) => kinds.value.some((k) => list.includes(k))

const values = computed<Required<Patch>>(
  () => (hasSelection.value ? editor.selected[0] : ui.styleFor(ui.tool)) as Required<Patch>,
)

function set(patch: Patch) {
  if (hasSelection.value) editor.applyStyle(patch)
  else ui.setStyle(ui.tool, patch)
}

const show = computed(() => ({
  stroke: any(...SHAPES, 'line', 'pen', 'brush', 'frame', 'note', 'connector', 'laser'),
  fill: any(...SHAPES, 'frame', 'note'),
  width: any(...SHAPES, 'line', 'pen', 'brush', 'frame', 'note', 'connector', 'laser', 'eraser'),
  dash: any(...SHAPES, 'line', 'connector', 'frame'),
  opacity: !any('eraser', 'laser'),
  connector: any('connector'),
  text: any('text', 'note', 'frame') || (hasSelection.value && any(...SHAPES)),
  align: any('text', 'note') || (hasSelection.value && any(...SHAPES)),
  valign: any('note') || (hasSelection.value && any(...SHAPES)),
}))

const option = <T,>(label: string, current: T, value: T, apply: (v: T) => void, icon?: unknown) => ({
  label,
  icon: icon as never,
  type: 'checkbox' as const,
  checked: current === value,
  onUpdateChecked: () => apply(value),
})

const widthItems = computed(() =>
  STROKE_SIZES.map((n) => option(`${n}px`, values.value.strokeWidth, n, (strokeWidth) => set({ strokeWidth }))),
)
const dashItems = computed(() =>
  (['solid', 'dashed', 'dotted'] as const).map((s) =>
    option(s[0].toUpperCase() + s.slice(1), values.value.lineStyle, s, (lineStyle) => set({ lineStyle })),
  ),
)
const opacityItems = computed(() =>
  [1, 0.75, 0.5, 0.25, 0.1].map((n) => option(`${n * 100}%`, values.value.opacity, n, (opacity) => set({ opacity }))),
)
const routingItems = computed(() => [
  option('Elbow', values.value.routing, 'elbow' as const, (routing) => set({ routing }), CornerDownRight),
  option('Straight', values.value.routing, 'straight' as const, (routing) => set({ routing }), Slash),
  option('Curved', values.value.routing, 'curved' as const, (routing) => set({ routing }), Spline),
])
const sizeItems = computed(() =>
  FONT_SIZES.map((n) => option(`${n}`, values.value.fontSize, n, (fontSize) => set({ fontSize }))),
)
const fontItems = computed(() =>
  FONTS.map((f) => option(f.label, values.value.fontFamily, f.value, (fontFamily) => set({ fontFamily }))),
)
const alignIcons = { left: AlignLeft, center: AlignCenter, right: AlignRight }
const alignItems = computed(() =>
  (['left', 'center', 'right'] as const).map((a) =>
    option(a[0].toUpperCase() + a.slice(1), values.value.align, a, (align) => set({ align }), alignIcons[a]),
  ),
)
const valignIcons = { top: AlignVerticalJustifyStart, middle: AlignVerticalJustifyCenter, bottom: AlignVerticalJustifyEnd }
const valignItems = computed(() =>
  (['top', 'middle', 'bottom'] as const).map((a) =>
    option(a[0].toUpperCase() + a.slice(1), values.value.verticalAlign, a, (verticalAlign) => set({ verticalAlign }), valignIcons[a]),
  ),
)
const toggles = [
  { key: 'bold', label: 'Bold', icon: Bold },
  { key: 'italic', label: 'Italic', icon: Italic },
  { key: 'underline', label: 'Underline', icon: Underline },
  { key: 'strike', label: 'Strikethrough', icon: Strikethrough },
] as const

const moreItems = computed(() => [
  [
    { label: 'Duplicate', icon: CopyPlus, kbds: ['meta', 'D'], onSelect: () => editor.duplicate() },
    { label: 'Copy', icon: Copy, kbds: ['meta', 'C'], onSelect: () => void editor.copy() },
    { label: 'Paste', icon: ClipboardPaste, kbds: ['meta', 'V'], onSelect: () => void editor.paste() },
    {
      label: 'Layers',
      icon: Layers,
      children: [
        { label: 'Bring to front', icon: BringToFront, onSelect: () => editor.zOrder('front') },
        { label: 'Bring forward', icon: ArrowUp, kbds: [']'], onSelect: () => editor.zOrder('forward') },
        { label: 'Send backward', icon: ArrowDown, kbds: ['['], onSelect: () => editor.zOrder('backward') },
        { label: 'Send to back', icon: SendToBack, onSelect: () => editor.zOrder('back') },
      ],
    },
  ],
  [{ label: 'Delete', icon: Trash2, color: 'error' as const, kbds: ['delete'], onSelect: () => editor.remove() }],
])

// ───────── placement: above the selection, else below it ─────────

const panel = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(panel, undefined, { box: 'border-box' })

const position = computed(() => {
  const screen = ui.size
  const header = ui.headerHeight
  const w = width.value || 320
  const h = height.value || 44
  const clampX = (x: number) => Math.max(8, Math.min(screen.width - w - 8, x))
  const box = hasSelection.value ? unionBox(editor.selected.map((e) => elementBox(e, board.display))) : null
  if (!box) return { left: `${clampX((screen.width - w) / 2)}px`, top: `${header}px` }
  const v = ui.viewport
  const top = box.y * v.scale + v.y
  const bottom = (box.y + box.height) * v.scale + v.y
  // leave room for the rotate handle
  let y = top - h - 48
  if (y < header) y = bottom + 20
  y = Math.max(header, Math.min(screen.height - h - 64, y))
  return { left: `${clampX(box.x * v.scale + v.x + (box.width * v.scale - w) / 2)}px`, top: `${y}px` }
})
</script>

<template>
  <div
    v-if="visible"
    ref="panel"
    class="hud absolute z-20 flex w-max max-w-[calc(100vw-1rem)] flex-wrap items-center gap-0.5 p-1"
    :style="position"
    data-keep-editing
    role="toolbar"
    aria-label="Properties"
    @mousedown.prevent
  >
    <ColorPicker v-if="show.stroke" label="Stroke color" variant="stroke" :colors="COLORS" :model-value="values.stroke" @update:model-value="set({ stroke: $event })" />
    <ColorPicker v-if="show.fill" label="Fill color" variant="fill" :colors="FILLS" :model-value="values.fill" @update:model-value="set({ fill: $event })" />

    <UDropdownMenu v-if="show.width" :items="widthItems">
      <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" title="Stroke size" aria-label="Stroke size">
        {{ values.strokeWidth }}px
      </UButton>
    </UDropdownMenu>
    <UDropdownMenu v-if="show.dash" :items="dashItems">
      <UButton color="neutral" variant="ghost" size="sm" square :icon="Minus" title="Line style" aria-label="Line style" />
    </UDropdownMenu>
    <UDropdownMenu v-if="show.opacity" :items="opacityItems">
      <UButton color="neutral" variant="ghost" size="sm" :icon="Blend" title="Opacity" aria-label="Opacity">
        {{ Math.round(values.opacity * 100) }}%
      </UButton>
    </UDropdownMenu>

    <template v-if="show.connector">
      <span class="mx-0.5 h-5 w-px bg-accented" />
      <UDropdownMenu :items="routingItems">
        <UButton color="neutral" variant="ghost" size="sm" square :icon="Spline" title="Connector routing" aria-label="Connector routing" />
      </UDropdownMenu>
      <UButton
        size="sm"
        square
        :icon="ArrowLeft"
        :color="values.pointerAtBeginning ? 'primary' : 'neutral'"
        :variant="values.pointerAtBeginning ? 'soft' : 'ghost'"
        :aria-pressed="values.pointerAtBeginning"
        title="pointerAtBeginning"
        aria-label="Pointer at beginning"
        @click="set({ pointerAtBeginning: !values.pointerAtBeginning })"
      />
      <UButton
        size="sm"
        square
        :icon="ArrowRight"
        :color="values.pointerAtEnding ? 'primary' : 'neutral'"
        :variant="values.pointerAtEnding ? 'soft' : 'ghost'"
        :aria-pressed="values.pointerAtEnding"
        title="pointerAtEnding"
        aria-label="Pointer at ending"
        @click="set({ pointerAtEnding: !values.pointerAtEnding })"
      />
    </template>

    <template v-if="show.text">
      <span class="mx-0.5 h-5 w-px bg-accented" />
      <ColorPicker label="Text color" variant="text" :colors="COLORS" :model-value="values.textColor" @update:model-value="set({ textColor: $event })" />
      <UDropdownMenu :items="fontItems">
        <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" title="Font" aria-label="Font">
          {{ FONTS.find((f) => f.value === values.fontFamily)?.label ?? 'Font' }}
        </UButton>
      </UDropdownMenu>
      <UDropdownMenu :items="sizeItems">
        <UButton color="neutral" variant="ghost" size="sm" trailing-icon="i-lucide-chevron-down" title="Font size" aria-label="Font size">
          {{ Math.round(values.fontSize) }}
        </UButton>
      </UDropdownMenu>
      <UButton
        v-for="t in toggles"
        :key="t.key"
        size="sm"
        square
        :icon="t.icon"
        :color="values[t.key] ? 'primary' : 'neutral'"
        :variant="values[t.key] ? 'soft' : 'ghost'"
        :aria-pressed="values[t.key]"
        :title="t.label"
        :aria-label="t.label"
        @click="set({ [t.key]: !values[t.key] })"
      />
      <UDropdownMenu v-if="show.align" :items="alignItems">
        <UButton color="neutral" variant="ghost" size="sm" square :icon="alignIcons[values.align]" title="Text align" aria-label="Text align" />
      </UDropdownMenu>
      <UDropdownMenu v-if="show.valign" :items="valignItems">
        <UButton color="neutral" variant="ghost" size="sm" square :icon="valignIcons[values.verticalAlign]" title="Vertical align" aria-label="Vertical align" />
      </UDropdownMenu>
    </template>

    <template v-if="hasSelection">
      <span class="mx-0.5 h-5 w-px bg-accented" />
      <UDropdownMenu :items="moreItems">
        <UButton color="neutral" variant="ghost" size="sm" square :icon="Ellipsis" title="More actions" aria-label="More actions" />
      </UDropdownMenu>
    </template>
  </div>
</template>
