<script setup lang="ts">
/** Laser pointer effects on a dedicated canvas: comet tail, glowing head, sparks and press ripple. */
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { TRAIL_LIFE, useUiStore, type Trail } from '@/stores/ui'

interface Sample { x: number; y: number; life: number }
interface Spark { x: number; y: number; vx: number; vy: number; born: number; ttl: number; color: string }
interface Ripple { x: number; y: number; born: number; color: string; size: number }

const RIPPLE_LIFE = 550
const MAX_SPARKS = 160

const ui = useUiStore()
const canvas = ref<HTMLCanvasElement | null>(null)
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

// sparks and ripples live in world coordinates so they stay put while panning / zooming
let sparks: Spark[] = []
let ripples: Ripple[] = []
const heads = new Map<string, { x: number; y: number }>()
let frame = 0
let last = 0

const clamp = (v: number) => Math.max(0, Math.min(1, v))

/** Catmull-Rom smoothing, so fast strokes stay curved instead of turning into polygons */
function smooth(points: Sample[]): Sample[] {
  if (points.length < 2) return points
  const out: Sample[] = [points[0]]
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] ?? p2
    const steps = Math.max(1, Math.min(24, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4)))
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
      out.push({ x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y), life: p1.life + (p2.life - p1.life) * t })
    }
  }
  return out
}

/** A tapered stroke filled as one shape, so translucent layers never show overlapping joints */
function ribbon(ctx: CanvasRenderingContext2D, points: Sample[], width: number) {
  ctx.beginPath()
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    const ra = (width / 2) * a.life ** 0.8
    const rb = (width / 2) * b.life ** 0.8
    if (!length || rb <= 0) continue
    const nx = -(b.y - a.y) / length
    const ny = (b.x - a.x) / length
    ctx.moveTo(a.x - nx * ra, a.y - ny * ra)
    ctx.lineTo(b.x - nx * rb, b.y - ny * rb)
    ctx.lineTo(b.x + nx * rb, b.y + ny * rb)
    ctx.lineTo(a.x + nx * ra, a.y + ny * ra)
    ctx.closePath()
    ctx.moveTo(b.x + rb, b.y)
    ctx.arc(b.x, b.y, rb, 0, Math.PI * 2)
  }
  ctx.fill()
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fill()
}

function drawHead(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, color: string, life: number, held: boolean, now: number) {
  const pulse = held && !calm ? 1 + Math.sin(now / 110) * 0.12 : 1
  const radius = width * 3.2 * pulse

  // soft halo: a radial gradient that fades the laser color to nothing
  ctx.save()
  ctx.translate(x, y)
  ctx.globalAlpha = 0.55 * life
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
  halo.addColorStop(0, color)
  halo.addColorStop(1, 'transparent')
  ctx.fillStyle = halo
  dot(ctx, 0, 0, radius)

  // slowly rotating four-point lens flare
  if (!calm) {
    ctx.rotate(now / 700)
    ctx.globalAlpha = 0.7 * life
    ctx.fillStyle = color
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2)
      ctx.beginPath()
      ctx.moveTo(0, -width * 0.22)
      ctx.lineTo(radius * (i % 2 ? 0.95 : 0.7), 0)
      ctx.lineTo(0, width * 0.22)
      ctx.fill()
    }
  }
  ctx.restore()

  ctx.globalAlpha = life
  ctx.fillStyle = color
  dot(ctx, x, y, width * 0.95 * pulse)
  ctx.fillStyle = '#ffffff'
  dot(ctx, x, y, width * 0.48 * pulse)

  if (held && !calm) {
    const wave = (now % 900) / 900
    ctx.globalAlpha = 0.6 * (1 - wave)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x, y, width * (1.2 + wave * 3), 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function emit(trail: Trail, x: number, y: number, moved: number, now: number) {
  const count = Math.min(3, Math.floor(moved / 14 + Math.random()))
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = (30 + Math.random() * 90) / ui.viewport.scale
    sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, born: now, ttl: 300 + Math.random() * 350, color: trail.color })
  }
  if (sparks.length > MAX_SPARKS) sparks = sparks.slice(-MAX_SPARKS)
}

function render(now: number) {
  frame = 0
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return

  const dt = Math.min(0.05, last ? (now - last) / 1000 : 0)
  last = now

  const dpr = window.devicePixelRatio || 1
  const { width: w, height: h } = ui.size
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  // additive light looks great on dark boards but washes out to white on light ones
  ctx.globalCompositeOperation = ui.isDark ? 'lighter' : 'source-over'

  const { x: vx, y: vy, scale } = ui.viewport
  const sx = (x: number) => x * scale + vx
  const sy = (y: number) => y * scale + vy

  const lasers = ui.trails.filter((t) => t.kind === 'laser' && t.points.length)
  for (const trail of lasers) {
    const size = Math.max(2, trail.width * scale)
    const head = trail.points[trail.points.length - 1]
    const previous = heads.get(trail.id)
    if (!previous) ripples.push({ x: trail.points[0].x, y: trail.points[0].y, born: now, color: trail.color, size })
    else if (!calm) emit(trail, head.x, head.y, Math.hypot(head.x - previous.x, head.y - previous.y) * scale, now)
    heads.set(trail.id, { x: head.x, y: head.y })

    const life = (t: number) => clamp(1 - (now - t) / TRAIL_LIFE.laser)
    const points = smooth(trail.points.map((p) => ({ x: sx(p.x), y: sy(p.y), life: life(p.t) })))

    ctx.fillStyle = ctx.shadowColor = trail.color
    ctx.globalAlpha = 0.28
    ctx.shadowBlur = 22 * dpr
    ribbon(ctx, points, size * 2.4)
    ctx.globalAlpha = 0.92
    ctx.shadowBlur = 10 * dpr
    ribbon(ctx, points, size * 1.25)
    ctx.shadowBlur = 0
    ctx.fillStyle = '#ffffff'
    ctx.globalAlpha = 0.95
    ribbon(ctx, points, size * 0.45)

    drawHead(ctx, sx(head.x), sy(head.y), size, trail.color, trail.held ? 1 : life(head.t), !!trail.held, now)
  }
  for (const id of heads.keys()) if (!lasers.some((t) => t.id === id)) heads.delete(id)

  sparks = sparks.filter((s) => now - s.born < s.ttl)
  for (const s of sparks) {
    s.x += s.vx * dt
    s.y += s.vy * dt
    s.vx *= 0.93
    s.vy *= 0.93
    const left = clamp(1 - (now - s.born) / s.ttl)
    ctx.globalAlpha = left
    ctx.fillStyle = s.color
    dot(ctx, sx(s.x), sy(s.y), 0.8 + left * 1.8)
  }

  ripples = ripples.filter((r) => now - r.born < RIPPLE_LIFE)
  for (const r of ripples) {
    const t = clamp((now - r.born) / RIPPLE_LIFE)
    const eased = 1 - (1 - t) ** 3
    ctx.globalAlpha = 1 - t
    ctx.strokeStyle = r.color
    ctx.lineWidth = 3 * (1 - t) + 0.5
    ctx.beginPath()
    ctx.arc(sx(r.x), sy(r.y), r.size * (1 + eased * 6), 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  if (lasers.length || sparks.length || ripples.length) schedule()
  else last = 0
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(render)
}

watch(() => ui.trails, schedule)
onMounted(schedule)
onUnmounted(() => cancelAnimationFrame(frame))
</script>

<template>
  <canvas ref="canvas" class="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
</template>
