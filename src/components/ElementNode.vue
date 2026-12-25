<script setup lang="ts">
import { computed } from 'vue'
import type { BoardElement } from '@/types'
import { captionBox, connectorPoints, decoration, fontStyle, LINE_HEIGHT, type ElementMap } from '@/lib/geometry'
import { CAPTIONABLE, resolveColor } from '@/lib/elements'
import { getImage } from '@/lib/images'

const props = defineProps<{ el: BoardElement; map: ElementMap; dark: boolean; editing: boolean }>()

const group = computed(() => {
  const connector = props.el.type === 'connector'
  return {
    id: props.el.id,
    name: 'element',
    x: connector ? 0 : props.el.x,
    y: connector ? 0 : props.el.y,
    rotation: connector ? 0 : props.el.rotation,
    opacity: props.el.opacity,
  }
})

const stroke = computed(() => resolveColor(props.el.stroke, props.dark))

const paint = computed(() => {
  const { strokeWidth: sw, lineStyle, fill } = props.el
  return {
    stroke: stroke.value,
    strokeWidth: sw,
    fill: fill === 'auto' ? stroke.value : fill,
    dash: lineStyle === 'dashed' ? [sw * 3 + 4, sw * 2 + 4] : lineStyle === 'dotted' ? [0.1, sw * 2 + 2] : [],
    lineCap: 'round' as const,
    lineJoin: 'round' as const,
  }
})

const shape = computed(() => {
  const el = props.el
  const { width: w, height: h } = el
  const hit = Math.max(el.strokeWidth, 18)
  switch (el.type) {
    case 'rectangle':
      return { ...paint.value, width: w, height: h, cornerRadius: Math.min(8, w / 4, h / 4) }
    case 'ellipse':
      return { ...paint.value, x: w / 2, y: h / 2, radiusX: w / 2, radiusY: h / 2 }
    case 'diamond':
      return { ...paint.value, points: [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2], closed: true }
    case 'triangle':
      return { ...paint.value, points: [w / 2, 0, w, h, 0, h], closed: true }
    case 'line':
      return { ...paint.value, fill: undefined, points: el.points, hitStrokeWidth: hit }
    case 'pen':
      return { ...paint.value, fill: undefined, points: el.points, tension: 0.4, hitStrokeWidth: hit }
    case 'brush':
      return {
        ...paint.value,
        fill: undefined,
        points: el.points,
        tension: 0.5,
        shadowColor: stroke.value,
        shadowBlur: el.strokeWidth * 0.6,
        shadowForStrokeEnabled: true,
        hitStrokeWidth: hit,
      }
    case 'frame':
      return { ...paint.value, width: w, height: h, cornerRadius: 6, fill: el.fill }
    case 'note':
      return {
        ...paint.value,
        width: w,
        height: h,
        cornerRadius: 4,
        shadowColor: '#000000',
        shadowBlur: 14,
        shadowOffsetY: 6,
        shadowOpacity: 0.18,
      }
    case 'connector':
      return {
        ...paint.value,
        fill: stroke.value,
        points: connectorPoints(el, props.map),
        bezier: el.routing === 'curved',
        pointerAtBeginning: !!el.pointerAtBeginning,
        pointerAtEnding: !!el.pointerAtEnding,
        pointerLength: 8 + el.strokeWidth * 1.5,
        pointerWidth: 8 + el.strokeWidth * 1.5,
        hitStrokeWidth: hit,
      }
    default:
      return { width: w, height: h, fill: 'transparent' }
  }
})

const textConfig = computed(() => {
  const el = props.el
  const base = {
    fontSize: el.fontSize,
    fontFamily: el.fontFamily,
    fontStyle: fontStyle(el),
    textDecoration: decoration(el),
    lineHeight: LINE_HEIGHT,
    align: el.align,
    fill: resolveColor(el.textColor, props.dark, el.fill),
    visible: !props.editing,
    listening: false,
  }
  if (el.type === 'text') return { ...base, text: el.text, width: el.width, listening: true }
  if (el.type === 'frame') {
    return { ...base, text: el.text, x: 12, y: 10, width: Math.max(el.width - 24, 10), wrap: 'none', ellipsis: true }
  }
  return { ...base, ...captionBox(el), text: el.text, verticalAlign: el.verticalAlign, ellipsis: true }
})

const picture = computed(() => (props.el.type === 'image' && props.el.src ? getImage(props.el.src) : undefined))
</script>

<template>
  <v-group :config="group">
    <v-rect v-if="el.type === 'rectangle' || el.type === 'frame' || el.type === 'note'" :config="shape" />
    <v-ellipse v-else-if="el.type === 'ellipse'" :config="shape" />
    <v-line v-else-if="['diamond', 'triangle', 'line', 'pen', 'brush'].includes(el.type)" :config="shape" />
    <v-arrow v-else-if="el.type === 'connector'" :config="shape" />
    <template v-else-if="el.type === 'image'">
      <v-image
        v-if="picture?.image"
        :config="{ image: picture.image, width: el.width, height: el.height, name: picture.tainted ? 'tainted' : '' }"
      />
      <v-rect v-else :config="{ width: el.width, height: el.height, fill: '#94a3b833', stroke: '#94a3b8', dash: [6, 6] }" />
      <v-text
        v-if="!picture?.image"
        :config="{ width: el.width, height: el.height, text: picture?.failed ? 'Image unavailable' : 'Loading…', align: 'center', verticalAlign: 'middle', fill: '#64748b', listening: false }"
      />
    </template>
    <v-rect v-else-if="el.type === 'text'" :config="shape" />

    <v-text v-if="el.type === 'text' || el.type === 'frame' || CAPTIONABLE.includes(el.type)" :config="textConfig" />
  </v-group>
</template>
