import { onMounted, onUnmounted, type Ref } from 'vue'
import Konva from 'konva'
import type { Anchor, BoardElement, Change, ElementType, Patch, Tool, Viewport } from '@/types'
import { send, uid } from '@/lib/channel'
import { createElement, resolveColor, SHAPES } from '@/lib/elements'
import {
  anchorPoint,
  boxFromPoints,
  connectorEnds,
  contains,
  elementBox,
  intersects,
  SIDES,
  textSize,
  toLocal,
  unionBox,
  type Point,
} from '@/lib/geometry'
import { stageRef } from '@/lib/stage'
import { useBoardStore } from '@/stores/board'
import { useCollabStore } from '@/stores/collab'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; from: Point; viewport: Viewport }
  | { kind: 'pinch'; distance: number; mid: Point; viewport: Viewport }
  | { kind: 'marquee'; from: Point; screen: Point; base: string[]; clicked?: string }
  | { kind: 'move'; from: Point; screen: Point; originals: BoardElement[]; clicked?: string; moved: boolean; patches: Change[] }
  | { kind: 'draw'; screen: Point; from: Point; el: BoardElement }
  | { kind: 'freehand'; el: BoardElement; points: Point[] }
  | { kind: 'connect'; screen: Point; el: BoardElement }
  | { kind: 'endpoint'; id: string; end: 'start' | 'end' }
  | { kind: 'erase'; trail: string; last: Point; hits: Set<string> }
  | { kind: 'laser'; trail: string }
  | { kind: 'place'; screen: Point; from: Point; tool: Tool }

export function useInteraction(surface: Ref<HTMLElement | null>) {
  const board = useBoardStore()
  const ui = useUiStore()
  const editor = useEditorStore()
  const collab = useCollabStore()

  let gesture: Gesture = { kind: 'none' }
  const pointers = new Map<number, Point>()
  let lastTap = { id: '', time: 0 }

  const screenPoint = (e: { clientX: number; clientY: number }): Point => {
    const rect = surface.value!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const world = (p: Point) => ui.toWorld(p.x, p.y)
  const far = (a: Point, b: Point, limit = 4) => Math.hypot(a.x - b.x, a.y - b.y) > limit

  function nodeAt(p: Point) {
    return stageRef.value?.getIntersection(p) ?? null
  }

  function elementAt(p: Point): BoardElement | undefined {
    let node: Konva.Node | null = nodeAt(p)
    while (node && node.name() !== 'element') node = node.getParent()
    return node ? board.display[node.id()] : undefined
  }

  /** Topmost connectable element under the pointer, with a snapped anchor when close to one */
  function connectTarget(w: Point, exclude?: string): { id: string; anchor: Anchor } | null {
    const reach = 18 / ui.viewport.scale
    const list = board.ordered
    for (let i = list.length - 1; i >= 0; i--) {
      const el = list[i]
      if (el.type === 'connector' || el.id === exclude) continue
      for (const side of SIDES) {
        const a = anchorPoint(el, side)
        if (Math.hypot(a.x - w.x, a.y - w.y) <= reach) return { id: el.id, anchor: side }
      }
      const l = toLocal(el, w)
      if (l.x >= 0 && l.y >= 0 && l.x <= el.width && l.y <= el.height) return { id: el.id, anchor: 'auto' }
    }
    return null
  }

  function movable(ids: string[]) {
    const set = new Map<string, BoardElement>()
    for (const id of ids) {
      const el = board.display[id]
      if (!el) continue
      set.set(id, el)
      // a frame carries whatever sits inside it
      if (el.type === 'frame') {
        const area = elementBox(el, board.display)
        for (const child of board.ordered) {
          if (child.type !== 'connector' && contains(area, elementBox(child, board.display))) set.set(child.id, child)
        }
      }
    }
    return [...set.values()]
  }

  function moveBy(originals: BoardElement[], dx: number, dy: number): Change[] {
    return originals.map((el) => {
      if (el.type !== 'connector') return { id: el.id, patch: { x: el.x + dx, y: el.y + dy } }
      const patch: Patch = {}
      if (!el.startId) Object.assign(patch, { x1: (el.x1 ?? 0) + dx, y1: (el.y1 ?? 0) + dy })
      if (!el.endId) Object.assign(patch, { x2: (el.x2 ?? 0) + dx, y2: (el.y2 ?? 0) + dy })
      return { id: el.id, patch }
    })
  }

  // ───────── drawing helpers ─────────

  function geometryFor(el: BoardElement, from: Point, to: Point, constrain: boolean): Patch {
    let dx = to.x - from.x
    let dy = to.y - from.y
    if (el.type === 'line') {
      if (constrain) {
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
        const length = Math.hypot(dx, dy)
        dx = Math.cos(angle) * length
        dy = Math.sin(angle) * length
      }
      const x = Math.min(from.x, from.x + dx)
      const y = Math.min(from.y, from.y + dy)
      return { x, y, width: Math.abs(dx), height: Math.abs(dy), points: [from.x - x, from.y - y, from.x + dx - x, from.y + dy - y] }
    }
    if (constrain) {
      const size = Math.max(Math.abs(dx), Math.abs(dy))
      dx = Math.sign(dx || 1) * size
      dy = Math.sign(dy || 1) * size
    }
    return { x: Math.min(from.x, from.x + dx), y: Math.min(from.y, from.y + dy), width: Math.abs(dx), height: Math.abs(dy) }
  }

  function freehandGeometry(points: Point[]): Patch {
    const box = boxFromPoints(points)
    const flat = points.flatMap((p) => [Math.round((p.x - box.x) * 10) / 10, Math.round((p.y - box.y) * 10) / 10])
    // a single tap still leaves a dot
    if (points.length === 1) flat.push(flat[0] + 0.1, flat[1])
    return { ...box, points: flat }
  }

  function finishCreate(el: BoardElement) {
    board.commit({ add: [el] })
    ui.tool = 'select'
    ui.selection = [el.id]
  }

  function placeAt(tool: Tool, at: Point) {
    if (tool === 'image') {
      Object.assign(ui.imageDialog, { open: true, x: at.x, y: at.y })
      return
    }
    const type = tool as ElementType
    const el = createElement(type, { ...ui.newProps(tool), z: board.topZ() })
    if (type === 'text') {
      Object.assign(el, { autoWidth: true, x: at.x, y: at.y - el.fontSize * 0.6 })
      Object.assign(el, textSize(el))
    } else {
      Object.assign(el, { x: at.x - 90, y: at.y - 90, width: 180, height: 180 })
    }
    // the draft is shared live while typing and committed when editing ends
    board.preview([{ id: el.id, patch: el }])
    ui.tool = 'select'
    ui.selection = [el.id]
    ui.editingId = el.id
  }

  // ───────── eraser / laser ─────────

  function erase(g: Extract<Gesture, { kind: 'erase' }>, to: Point) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - g.last.x, to.y - g.last.y) / 6))
    const radius = Number(ui.styleFor('eraser').strokeWidth) / 2
    const marked: Change[] = []
    for (let i = 1; i <= steps; i++) {
      const c = { x: g.last.x + ((to.x - g.last.x) * i) / steps, y: g.last.y + ((to.y - g.last.y) * i) / steps }
      for (const [ox, oy] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
        const p = { x: c.x + ox, y: c.y + oy }
        const el = elementAt(p)
        if (!el || g.hits.has(el.id)) continue
        if (el.type === 'frame') {
          // only the border erases a frame, not its empty interior
          const l = toLocal(el, world(p))
          const margin = 10 / ui.viewport.scale
          if (l.x > margin && l.y > margin && l.x < el.width - margin && l.y < el.height - margin) continue
        }
        g.hits.add(el.id)
        marked.push({ id: el.id, patch: { opacity: el.opacity * 0.2 } })
      }
    }
    board.preview(marked)
    g.last = to
    trail(g.trail, 'eraser', world(to))
  }

  function trail(id: string, kind: 'laser' | 'eraser', p: Point) {
    const style = ui.styleFor(kind)
    const width = Number(style.strokeWidth) / ui.viewport.scale
    const color = kind === 'eraser' ? '#94a3b8' : resolveColor(String(style.stroke), ui.isDark)
    ui.addTrailPoint(id, kind, p, width, color)
    send({ kind: 'live', type: 'trail', trail: kind, trailId: id, x: p.x, y: p.y, width, color })
  }

  function releaseLaser() {
    if (gesture.kind !== 'laser') return
    const { trail: trailId } = gesture
    ui.endTrails((t) => t.id === trailId)
    send({ kind: 'live', type: 'trail-end', trailId })
  }

  /** Abandon whatever is in progress (second finger down, pointercancel) */
  function abort() {
    releaseLaser()
    if (gesture.kind !== 'none' && gesture.kind !== 'pan' && gesture.kind !== 'pinch') {
      if (!ui.editingId) board.cancelPreview()
    }
    ui.marquee = null
    ui.anchorTarget = null
    ui.busy = false
    gesture = { kind: 'none' }
  }

  function startPinch() {
    abort()
    const [a, b] = [...pointers.values()]
    gesture = {
      kind: 'pinch',
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      viewport: ui.viewport,
    }
  }

  // ───────── pointer events ─────────

  function down(e: PointerEvent) {
    if (e.button === 2) return
    if (e.isPrimary) pointers.clear()
    const p = screenPoint(e)
    pointers.set(e.pointerId, p)
    if (pointers.size === 2) return startPinch()
    if (pointers.size > 2) return

    const tool = ui.tool
    if (e.button === 1 || ui.spaceHeld || tool === 'hand') {
      gesture = { kind: 'pan', from: p, viewport: ui.viewport }
      return
    }
    // transformer handles are driven by Konva itself
    if (nodeAt(p)?.getParent()?.getClassName() === 'Transformer') return

    editor.finishEditing()
    const w = world(p)

    if (tool === 'laser') {
      gesture = { kind: 'laser', trail: uid() }
      trail(gesture.trail, 'laser', w)
      return
    }
    if (ui.readOnly) {
      gesture = { kind: 'pan', from: p, viewport: ui.viewport }
      return
    }

    switch (tool) {
      case 'select':
        return downSelect(e, p, w)
      case 'eraser':
        gesture = { kind: 'erase', trail: uid(), last: p, hits: new Set() }
        erase(gesture, p)
        break
      case 'pen':
      case 'brush': {
        const el = createElement(tool, { ...ui.newProps(tool), z: board.topZ(), ...freehandGeometry([w]) })
        gesture = { kind: 'freehand', el, points: [w] }
        board.preview([{ id: el.id, patch: el }])
        break
      }
      case 'connector': {
        const target = connectTarget(w)
        const el = createElement('connector', {
          ...ui.newProps('connector'),
          z: board.topZ(),
          startId: target?.id,
          startAnchor: target?.anchor,
          x1: w.x,
          y1: w.y,
          x2: w.x,
          y2: w.y,
        })
        gesture = { kind: 'connect', screen: p, el }
        break
      }
      case 'text':
      case 'note':
      case 'image':
        gesture = { kind: 'place', screen: p, from: w, tool }
        break
      default: {
        const el = createElement(tool, { ...ui.newProps(tool), z: tool === 'frame' ? board.bottomZ() : board.topZ() })
        if (tool === 'frame') el.text = `Frame ${board.ordered.filter((x) => x.type === 'frame').length + 1}`
        gesture = { kind: 'draw', screen: p, from: w, el }
      }
    }
    ui.busy = true
  }

  function downSelect(e: PointerEvent, p: Point, w: Point) {
    const only = ui.selection.length === 1 ? board.display[ui.selection[0]] : undefined
    if (only?.type === 'connector') {
      const ends = connectorEnds(only, board.display)
      for (const end of ['start', 'end'] as const) {
        if (Math.hypot(ends[end].x - w.x, ends[end].y - w.y) * ui.viewport.scale <= (e.pointerType === 'touch' ? 24 : 12)) {
          gesture = { kind: 'endpoint', id: only.id, end }
          ui.busy = true
          return
        }
      }
    }

    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    const hit = elementAt(p)
    const startMove = (clicked?: string) => {
      gesture = { kind: 'move', from: w, screen: p, originals: movable(ui.selection), clicked, moved: false, patches: [] }
    }

    if (hit) {
      if (additive) {
        ui.selection = ui.selection.includes(hit.id) ? ui.selection.filter((id) => id !== hit.id) : [...ui.selection, hit.id]
        gesture = { kind: 'none' }
        return
      }
      if (!ui.selection.includes(hit.id)) {
        // dragging across an unselected frame's interior draws a selection box instead of moving it
        if (hit.type === 'frame' && toLocal(hit, w).y > 40) {
          ui.selection = []
          gesture = { kind: 'marquee', from: w, screen: p, base: [], clicked: hit.id }
          return
        }
        ui.selection = [hit.id]
      }
      return startMove(hit.id)
    }

    if (ui.selection.length > 1 && !additive) {
      const area = unionBox(editor.selected.map((el) => elementBox(el, board.display)))
      if (area && w.x >= area.x && w.y >= area.y && w.x <= area.x + area.width && w.y <= area.y + area.height) return startMove()
    }
    if (!additive) ui.selection = []
    gesture = { kind: 'marquee', from: w, screen: p, base: ui.selection }
  }

  function move(e: PointerEvent) {
    if (!surface.value) return
    const tracked = pointers.has(e.pointerId)
    const over = surface.value.contains(e.target as Node)
    if (!tracked && !over) return
    const p = screenPoint(e)
    const w = world(p)
    ui.pointerWorld = w
    send({ kind: 'live', type: 'cursor', cursor: w })
    if (!tracked) {
      if (ui.tool === 'connector' && !ui.readOnly) ui.anchorTarget = connectTarget(w)?.id ?? null
      return
    }
    pointers.set(e.pointerId, p)

    const g = gesture
    switch (g.kind) {
      case 'pinch': {
        if (pointers.size < 2) return
        const [a, b] = [...pointers.values()]
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const scale = Math.min(8, Math.max(0.05, (g.viewport.scale * Math.hypot(a.x - b.x, a.y - b.y)) / g.distance))
        const ax = (g.mid.x - g.viewport.x) / g.viewport.scale
        const ay = (g.mid.y - g.viewport.y) / g.viewport.scale
        ui.setViewport({ scale, x: mid.x - ax * scale, y: mid.y - ay * scale })
        break
      }
      case 'pan':
        ui.setViewport({ ...g.viewport, x: g.viewport.x + p.x - g.from.x, y: g.viewport.y + p.y - g.from.y })
        break
      case 'move':
        if (!g.moved && !far(p, g.screen)) return
        g.moved = true
        ui.busy = true
        g.patches = moveBy(g.originals, w.x - g.from.x, w.y - g.from.y)
        board.preview(g.patches)
        break
      case 'marquee': {
        if (!ui.marquee && !far(p, g.screen)) return
        ui.busy = true
        const area = boxFromPoints([g.from, w])
        ui.marquee = area
        const inside = board.ordered.filter((el) => {
          const box = elementBox(el, board.display)
          return el.type === 'frame' ? contains(area, box) : intersects(area, box)
        })
        ui.selection = [...new Set([...g.base, ...inside.map((el) => el.id)])]
        break
      }
      case 'draw':
        if (!far(p, g.screen)) return
        g.el = { ...g.el, ...geometryFor(g.el, g.from, w, e.shiftKey) }
        board.preview([{ id: g.el.id, patch: g.el }])
        break
      case 'freehand': {
        const last = g.points[g.points.length - 1]
        if (Math.hypot(w.x - last.x, w.y - last.y) * ui.viewport.scale < 2) return
        g.points.push(w)
        g.el = { ...g.el, ...freehandGeometry(g.points) }
        board.preview([{ id: g.el.id, patch: g.el }])
        break
      }
      case 'connect': {
        const target = connectTarget(w, g.el.startId)
        ui.anchorTarget = target?.id ?? null
        g.el = { ...g.el, endId: target?.id, endAnchor: target?.anchor, x2: w.x, y2: w.y }
        if (far(p, g.screen)) board.preview([{ id: g.el.id, patch: g.el }])
        break
      }
      case 'endpoint': {
        const el = board.display[g.id]
        if (!el) return
        const target = connectTarget(w, g.end === 'start' ? el.endId : el.startId)
        ui.anchorTarget = target?.id ?? null
        const patch: Patch =
          g.end === 'start'
            ? { startId: target?.id, startAnchor: target?.anchor, x1: w.x, y1: w.y }
            : { endId: target?.id, endAnchor: target?.anchor, x2: w.x, y2: w.y }
        board.preview([{ id: g.id, patch }])
        break
      }
      case 'erase':
        erase(g, p)
        break
      case 'laser':
        trail(g.trail, 'laser', w)
        break
    }
  }

  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    const g = gesture
    if (g.kind === 'pinch') {
      if (pointers.size < 2) gesture = { kind: 'none' }
      return
    }
    if (e.type === 'pointercancel') return abort()
    releaseLaser()
    const p = screenPoint(e)
    gesture = { kind: 'none' }
    ui.busy = false
    ui.marquee = null
    ui.anchorTarget = null

    const tapped = (id: string) => {
      const now = performance.now()
      if (lastTap.id === id && now - lastTap.time < 400) {
        lastTap = { id: '', time: 0 }
        editor.startEditing(id)
      } else lastTap = { id, time: now }
    }

    switch (g.kind) {
      case 'move':
        if (g.moved) board.commit({ update: g.patches })
        else if (g.clicked) {
          ui.selection = [g.clicked]
          tapped(g.clicked)
        }
        break
      case 'marquee':
        if (g.clicked && !far(p, g.screen)) {
          ui.selection = [g.clicked]
          tapped(g.clicked)
        }
        break
      case 'draw': {
        let el = g.el
        // a simple click drops a default sized shape
        if (!far(p, g.screen)) {
          const [w, h] = el.type === 'frame' ? [480, 320] : el.type === 'line' ? [160, 0] : SHAPES.includes(el.type) ? [140, 110] : [100, 100]
          el = { ...el, ...geometryFor(el, { x: g.from.x - w / 2, y: g.from.y - h / 2 }, { x: g.from.x + w / 2, y: g.from.y + h / 2 }, false) }
        }
        finishCreate(el)
        break
      }
      case 'freehand':
        board.commit({ add: [g.el] })
        break
      case 'connect':
        if (far(p, g.screen, 10)) finishCreate(g.el)
        else board.cancelPreview([g.el.id])
        break
      case 'endpoint': {
        const patch = board.localPreview[g.id]
        if (patch) board.commit({ update: [{ id: g.id, patch }] })
        break
      }
      case 'erase': {
        const ids = [...g.hits]
        if (!ids.length) break
        for (const id of ids) {
          const el = board.display[id]
          if (!el) continue
          const box = elementBox(el, board.display)
          const v = ui.viewport
          ui.burst((box.x + box.width / 2) * v.scale + v.x, (box.y + box.height / 2) * v.scale + v.y)
        }
        board.removeElements(ids)
        board.cancelPreview()
        break
      }
      case 'place':
        placeAt(g.tool, g.from)
        break
    }
  }

  function wheel(e: WheelEvent) {
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : 1
    if (e.ctrlKey || e.metaKey) {
      const delta = Math.max(-50, Math.min(50, e.deltaY * unit))
      const p = screenPoint(e)
      ui.zoomAt(ui.viewport.scale * Math.exp(-delta * 0.008), p.x, p.y)
    } else if (e.shiftKey && !e.deltaX) ui.panBy(-e.deltaY * unit, 0)
    else ui.panBy(-e.deltaX * unit, -e.deltaY * unit)
  }

  const leave = () => {
    if (pointers.size) return
    ui.pointerWorld = null
    send({ kind: 'live', type: 'cursor', cursor: null })
  }

  onMounted(() => {
    collab.start()
    const el = surface.value!
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
  onUnmounted(() => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
  })
}
