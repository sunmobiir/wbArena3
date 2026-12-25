import Konva from 'konva'
import type { Anchor, BoardElement } from '@/types'

export interface Point {
  x: number
  y: number
}
export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export type ElementMap = Record<string, BoardElement>

export const rotate = (x: number, y: number, deg: number): Point => {
  const r = (deg * Math.PI) / 180
  return { x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) }
}

/** local element coordinates -> world */
export const toWorld = (el: BoardElement, lx: number, ly: number): Point => {
  const p = rotate(lx, ly, el.rotation)
  return { x: el.x + p.x, y: el.y + p.y }
}

export const toLocal = (el: BoardElement, p: Point): Point => rotate(p.x - el.x, p.y - el.y, -el.rotation)

export function boxFromPoints(pts: Point[]): Box {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export function elementBox(el: BoardElement, map: ElementMap): Box {
  if (el.type === 'connector') {
    const pts = connectorPoints(el, map)
    const list: Point[] = []
    for (let i = 0; i < pts.length; i += 2) list.push({ x: pts[i], y: pts[i + 1] })
    return boxFromPoints(list)
  }
  return boxFromPoints([
    toWorld(el, 0, 0),
    toWorld(el, el.width, 0),
    toWorld(el, el.width, el.height),
    toWorld(el, 0, el.height),
  ])
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  return boxFromPoints(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]))
}

export const intersects = (a: Box, b: Box) =>
  a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y

export const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

// ───────────── smart connector ─────────────

export const SIDES: Exclude<Anchor, 'auto'>[] = ['top', 'right', 'bottom', 'left']

export function anchorPoint(el: BoardElement, side: Exclude<Anchor, 'auto'>) {
  const { width: w, height: h, type } = el
  // triangle sides are slanted, so attach to the edge midpoint instead of the box
  const inset = type === 'triangle' ? w / 4 : 0
  const local = {
    top: [w / 2, 0, 0, -1],
    right: [w - inset, h / 2, 1, 0],
    bottom: [w / 2, h, 0, 1],
    left: [inset, h / 2, -1, 0],
  }[side]
  const d = rotate(local[2], local[3], el.rotation)
  // snap direction to an axis so elbow routing stays orthogonal
  const dir = Math.abs(d.x) >= Math.abs(d.y) ? { x: Math.sign(d.x), y: 0 } : { x: 0, y: Math.sign(d.y) }
  return { ...toWorld(el, local[0], local[1]), dir }
}

function bestAnchor(el: BoardElement, toward: Point) {
  const center = toWorld(el, el.width / 2, el.height / 2)
  const dx = toward.x - center.x
  const dy = toward.y - center.y
  let best = anchorPoint(el, 'top')
  let bestScore = Infinity
  for (const side of SIDES) {
    const a = anchorPoint(el, side)
    // prefer the side facing the target, then the shortest distance
    const facing = a.dir.x * dx + a.dir.y * dy
    const score = Math.hypot(toward.x - a.x, toward.y - a.y) - (facing > 0 ? 20 : 0)
    if (score < bestScore) {
      best = a
      bestScore = score
    }
  }
  return best
}

export function connectorEnds(el: BoardElement, map: ElementMap) {
  const a = el.startId ? map[el.startId] : undefined
  const b = el.endId ? map[el.endId] : undefined
  const roughA = a ? toWorld(a, a.width / 2, a.height / 2) : { x: el.x1 ?? 0, y: el.y1 ?? 0 }
  const roughB = b ? toWorld(b, b.width / 2, b.height / 2) : { x: el.x2 ?? 0, y: el.y2 ?? 0 }
  const resolve = (node: BoardElement | undefined, anchor: Anchor | undefined, own: Point, other: Point) => {
    if (node) return anchor && anchor !== 'auto' ? anchorPoint(node, anchor) : bestAnchor(node, other)
    const dx = other.x - own.x
    const dy = other.y - own.y
    const dir = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) }
    return { ...own, dir }
  }
  const start = resolve(a, el.startAnchor, roughA, roughB)
  const end = resolve(b, el.endAnchor, roughB, start)
  return { start, end }
}

/** Flat point list. Curved routing returns 4 bezier points. */
export function connectorPoints(el: BoardElement, map: ElementMap): number[] {
  const { start: s, end: e } = connectorEnds(el, map)
  if (el.routing === 'straight') return [s.x, s.y, e.x, e.y]
  if (el.routing === 'curved') {
    const k = Math.max(40, Math.hypot(e.x - s.x, e.y - s.y) * 0.45)
    return [s.x, s.y, s.x + s.dir.x * k, s.y + s.dir.y * k, e.x + e.dir.x * k, e.y + e.dir.y * k, e.x, e.y]
  }
  const gap = 24
  const a = el.startId ? { x: s.x + s.dir.x * gap, y: s.y + s.dir.y * gap } : s
  const b = el.endId ? { x: e.x + e.dir.x * gap, y: e.y + e.dir.y * gap } : e
  const horizA = s.dir.x !== 0
  const horizB = e.dir.x !== 0
  let mid: number[]
  if (horizA && horizB) {
    if (s.dir.x === e.dir.x) {
      const x = s.dir.x > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x)
      mid = [x, a.y, x, b.y]
    } else if ((b.x - a.x) * s.dir.x >= 0) {
      const x = (a.x + b.x) / 2
      mid = [x, a.y, x, b.y]
    } else {
      const y = (a.y + b.y) / 2
      mid = [a.x, y, b.x, y]
    }
  } else if (!horizA && !horizB) {
    if (s.dir.y === e.dir.y) {
      const y = s.dir.y > 0 ? Math.max(a.y, b.y) : Math.min(a.y, b.y)
      mid = [a.x, y, b.x, y]
    } else if ((b.y - a.y) * s.dir.y >= 0) {
      const y = (a.y + b.y) / 2
      mid = [a.x, y, b.x, y]
    } else {
      const x = (a.x + b.x) / 2
      mid = [x, a.y, x, b.y]
    }
  } else {
    mid = horizA ? [b.x, a.y] : [a.x, b.y]
  }
  const raw = [s.x, s.y, a.x, a.y, ...mid, b.x, b.y, e.x, e.y]
  // drop duplicate points, otherwise arrowheads lose their direction
  const out = raw.slice(0, 2)
  for (let i = 2; i < raw.length; i += 2) {
    if (Math.abs(raw[i] - out[out.length - 2]) > 0.5 || Math.abs(raw[i + 1] - out[out.length - 1]) > 0.5) {
      out.push(raw[i], raw[i + 1])
    }
  }
  return out.length >= 4 ? out : [s.x, s.y, e.x, e.y]
}

// ───────────── text ─────────────

export const fontStyle = (el: BoardElement) => [el.italic ? 'italic' : '', el.bold ? 'bold' : ''].join(' ').trim() || 'normal'

export const decoration = (el: BoardElement) =>
  [el.underline ? 'underline' : '', el.strike ? 'line-through' : ''].join(' ').trim()

export const LINE_HEIGHT = 1.25

export function measureText(el: BoardElement, text: string, width?: number) {
  const node = new Konva.Text({
    text: text || ' ',
    width,
    fontSize: el.fontSize,
    fontFamily: el.fontFamily,
    fontStyle: fontStyle(el),
    lineHeight: LINE_HEIGHT,
  })
  const size = { width: node.width(), height: node.height(), natural: node.getTextWidth() }
  node.destroy()
  return size
}

/** Size patch for a free text element after its content or formatting changed */
export function textSize(el: BoardElement): { width: number; height: number } {
  let width = el.width
  if (el.autoWidth) {
    const natural = Math.max(...(el.text || 'Type something').split('\n').map((l) => measureText(el, l).natural))
    width = Math.min(Math.max(Math.ceil(natural) + 4, 40), 520)
  }
  return { width, height: measureText(el, el.text, width).height }
}

/** Area (local coordinates) where a shape's caption is laid out */
export function captionBox(el: BoardElement): Box {
  const { width: w, height: h } = el
  switch (el.type) {
    case 'ellipse':
      return { x: w * 0.14, y: h * 0.14, width: w * 0.72, height: h * 0.72 }
    case 'diamond':
      return { x: w * 0.22, y: h * 0.22, width: w * 0.56, height: h * 0.56 }
    case 'triangle':
      return { x: w * 0.24, y: h * 0.42, width: w * 0.52, height: h * 0.54 }
    case 'note':
      return { x: 12, y: 12, width: Math.max(w - 24, 10), height: Math.max(h - 24, 10) }
    default:
      return { x: 8, y: 6, width: Math.max(w - 16, 10), height: Math.max(h - 12, 10) }
  }
}
