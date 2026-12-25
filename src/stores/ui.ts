import { computed, reactive, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import { useDark } from '@vueuse/core'
import type { Patch, Tool, TrailKind, Viewport } from '@/types'
import { send } from '@/lib/channel'
import { createElement, toolDefaults } from '@/lib/elements'
import type { Box, Point } from '@/lib/geometry'

export interface Trail {
  id: string
  kind: TrailKind
  color: string
  width: number
  points: { x: number; y: number; t: number }[]
  /** the laser button is still down, so the dot stays lit */
  held?: boolean
  /** peer that owns a remote trail */
  from?: string
}

export interface Particle {
  id: number
  x: number
  y: number
  dx: number
  dy: number
  color: string
}

export const TRAIL_LIFE: Record<TrailKind, number> = { laser: 1100, eraser: 280 }
export const MIN_SCALE = 0.05
export const MAX_SCALE = 8

export const useUiStore = defineStore('ui', () => {
  const isDark = useDark()
  const tool = ref<Tool>('select')
  const mode = ref<'edit' | 'view'>('edit')
  const selection = shallowRef<string[]>([])
  const viewport = shallowRef<Viewport>({ x: 0, y: 0, scale: 1 })
  const size = shallowRef({ width: window.innerWidth, height: window.innerHeight })
  const syncView = ref(true)
  /** bottom edge of the top bar, so floating panels stay clear of it */
  const headerHeight = ref(64)
  /** id of the element whose text is being edited */
  const editingId = ref<string | null>(null)
  /** true while dragging / drawing / transforming: floating UI hides */
  const busy = ref(false)
  const spaceHeld = ref(false)
  const pointerWorld = shallowRef<Point | null>(null)

  const marquee = shallowRef<Box | null>(null)
  /** element whose connector anchors are shown */
  const anchorTarget = ref<string | null>(null)
  const trails = shallowRef<Trail[]>([])
  const particles = shallowRef<Particle[]>([])
  const imageDialog = reactive({ open: false, x: 0, y: 0 })

  const readOnly = computed(() => mode.value === 'view')

  // ───────── tool styles ─────────

  const overrides = reactive<Record<string, Patch>>({})
  const styleFor = (t: Tool): Patch => ({
    ...createElement('rectangle'),
    ...toolDefaults(t),
    ...overrides[t],
  })
  function setStyle(t: Tool, patch: Patch) {
    overrides[t] = { ...overrides[t], ...patch }
  }
  /** only the properties a new element should inherit from the panel */
  const newProps = (t: Tool): Patch => ({ ...toolDefaults(t), ...overrides[t] })

  // ───────── viewport ─────────

  const toWorld = (sx: number, sy: number): Point => {
    const v = viewport.value
    return { x: (sx - v.x) / v.scale, y: (sy - v.y) / v.scale }
  }

  function setViewport(next: Viewport, broadcast = true) {
    viewport.value = next
    if (broadcast && syncView.value) {
      const { width, height } = size.value
      send({
        kind: 'live',
        type: 'viewport',
        cx: (width / 2 - next.x) / next.scale,
        cy: (height / 2 - next.y) / next.scale,
        scale: next.scale,
      })
    }
  }

  const panBy = (dx: number, dy: number) => {
    const v = viewport.value
    setViewport({ ...v, x: v.x + dx, y: v.y + dy })
  }

  function zoomAt(scale: number, sx = size.value.width / 2, sy = size.value.height / 2) {
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
    const w = toWorld(sx, sy)
    setViewport({ scale: next, x: sx - w.x * next, y: sy - w.y * next })
  }

  // ───────── effects ─────────

  let frame = 0
  const prune = () => {
    const now = performance.now()
    trails.value = trails.value
      .map((t) => ({
        ...t,
        // a held laser keeps its newest point, so the dot doesn't vanish while standing still
        points: t.points.filter((p, i) => now - p.t < TRAIL_LIFE[t.kind] || (t.held && i === t.points.length - 1)),
      }))
      .filter((t) => t.points.length)
    frame = trails.value.length ? requestAnimationFrame(prune) : 0
  }

  function addTrailPoint(id: string, kind: TrailKind, p: Point, width: number, color: string, from?: string) {
    const point = { ...p, t: performance.now() }
    const existing = trails.value.find((t) => t.id === id)
    trails.value = existing
      ? trails.value.map((t) => (t.id === id ? { ...t, points: [...t.points, point] } : t))
      : [...trails.value, { id, kind, color, width, from, held: kind === 'laser', points: [point] }]
    if (!frame) frame = requestAnimationFrame(prune)
  }

  /** Release held trails; the dot then fades out from this moment */
  function endTrails(match: (t: Trail) => boolean) {
    const now = performance.now()
    trails.value = trails.value.map((t) =>
      t.held && match(t)
        ? { ...t, held: false, points: t.points.map((p, i) => (i === t.points.length - 1 ? { ...p, t: now } : p)) }
        : t,
    )
  }

  let particleId = 0
  function burst(x: number, y: number) {
    const palette = ['#6366f1', '#f43f5e', '#f59e0b', '#94a3b8']
    const fresh = Array.from({ length: 14 }, (_, i) => {
      const angle = (i / 14) * Math.PI * 2
      const reach = 24 + Math.random() * 36
      return { id: ++particleId, x, y, dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, color: palette[i % 4] }
    })
    particles.value = [...particles.value, ...fresh]
    const ids = new Set(fresh.map((p) => p.id))
    setTimeout(() => (particles.value = particles.value.filter((p) => !ids.has(p.id))), 600)
  }

  return {
    isDark,
    tool,
    mode,
    readOnly,
    selection,
    viewport,
    size,
    syncView,
    headerHeight,
    editingId,
    busy,
    spaceHeld,
    pointerWorld,
    marquee,
    anchorTarget,
    trails,
    particles,
    imageDialog,
    styleFor,
    setStyle,
    newProps,
    toWorld,
    setViewport,
    panBy,
    zoomAt,
    addTrailPoint,
    endTrails,
    burst,
  }
})
