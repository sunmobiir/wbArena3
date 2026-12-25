import { computed } from 'vue'
import { defineStore } from 'pinia'
import type { BoardElement, Change, Patch, Tool } from '@/types'
import { cloneElements, createElement, isSafeImageUrl, parseElements, TEXTUAL } from '@/lib/elements'
import { connectorEnds, elementBox, textSize, unionBox } from '@/lib/geometry'
import { loadImage } from '@/lib/images'
import { useBoardStore } from './board'
import { useUiStore } from './ui'

const CLIPBOARD_TYPE = 'boardly/clipboard'
export type ZMove = 'front' | 'forward' | 'backward' | 'back'

/** High level actions shared by the toolbar, keyboard, panel and canvas */
export const useEditorStore = defineStore('editor', () => {
  const board = useBoardStore()
  const ui = useUiStore()
  let memory = ''

  const selected = computed(() => ui.selection.map((id) => board.display[id]).filter((e): e is BoardElement => !!e))

  function setTool(tool: Tool) {
    if (ui.readOnly && tool !== 'hand' && tool !== 'laser') return
    finishEditing()
    ui.tool = tool
    ui.anchorTarget = null
    if (tool !== 'select') ui.selection = []
  }

  function setMode(mode: 'edit' | 'view') {
    finishEditing()
    board.cancelPreview()
    ui.mode = mode
    ui.selection = []
    ui.anchorTarget = null
    ui.tool = mode === 'view' ? 'hand' : 'select'
  }

  // ───────── text editing ─────────

  function startEditing(id: string) {
    const el = board.display[id]
    if (!el || ui.readOnly || !TEXTUAL.includes(el.type)) return
    finishEditing()
    ui.selection = [id]
    ui.editingId = id
  }

  /** Text being typed: sent to peers as a live message */
  function typeText(text: string) {
    const el = ui.editingId ? board.display[ui.editingId] : undefined
    if (!el) return
    const patch: Patch = { text }
    if (el.type === 'text') Object.assign(patch, textSize({ ...el, text }))
    board.preview([{ id: el.id, patch }])
  }

  function finishEditing() {
    const id = ui.editingId
    if (!id) return
    ui.editingId = null
    const committed = board.elements[id]
    const el = board.display[id]
    if (!el) return board.cancelPreview([id])
    const blankText = el.type === 'text' && !el.text.trim()
    if (!committed) {
      if (blankText) {
        board.cancelPreview([id])
        ui.selection = []
      } else board.commit({ add: [el] })
    } else if (blankText) {
      board.cancelPreview([id])
      board.removeElements([id])
      ui.selection = []
    } else {
      const patch = board.localPreview[id]
      if (patch) board.commit({ update: [{ id, patch }] })
    }
  }

  // ───────── formatting ─────────

  function applyStyle(patch: Patch) {
    const resize = ['fontSize', 'fontFamily', 'bold', 'italic'].some((k) => k in patch)
    const changes: Change[] = selected.value.map((el) => ({
      id: el.id,
      patch: el.type === 'text' && resize ? { ...patch, ...textSize({ ...el, ...patch }) } : patch,
    }))
    const editing = ui.editingId
    if (editing && !board.elements[editing]) return board.preview(changes)
    // while typing, commit the formatting and keep the uncommitted text as a preview
    board.commit({ update: changes })
    const el = editing ? board.display[editing] : undefined
    const typed = editing ? board.localPreview[editing] : undefined
    if (editing && el) {
      if (typed) board.preview([{ id: editing, patch: typed }])
      else if (el.type === 'text' && resize) board.preview([{ id: editing, patch: textSize(el) }])
    }
  }

  // ───────── selection actions ─────────

  function remove() {
    if (ui.readOnly || !ui.selection.length) return
    finishEditing()
    board.removeElements(ui.selection)
    ui.selection = []
  }

  function insert(list: BoardElement[]) {
    let z = board.topZ()
    const add = [...list].sort((a, b) => a.z - b.z).map((el) => ({ ...el, z: z++ }))
    board.commit({ add })
    ui.tool = 'select'
    ui.selection = add.map((e) => e.id)
  }

  function duplicate() {
    if (ui.readOnly || !selected.value.length) return
    finishEditing()
    insert(cloneElements(selected.value, board.display, 24, 24))
  }

  function selectAll() {
    if (ui.readOnly) return
    finishEditing()
    ui.tool = 'select'
    ui.selection = board.ordered.map((e) => e.id)
  }

  function zOrder(move: ZMove) {
    if (ui.readOnly || !ui.selection.length) return
    const ids = new Set(ui.selection)
    const list = board.ordered
    const moving = list.filter((e) => ids.has(e.id))
    if (!moving.length) return
    const others = list.filter((e) => !ids.has(e.id))
    let low: number | undefined
    let high: number | undefined
    if (move === 'front') low = others.at(-1)?.z
    else if (move === 'back') high = others[0]?.z
    else if (move === 'forward') {
      const above = others.filter((e) => list.indexOf(e) > list.indexOf(moving.at(-1)!))
      if (!above.length) return
      low = above[0].z
      high = above[1]?.z
    } else {
      const below = others.filter((e) => list.indexOf(e) < list.indexOf(moving[0]))
      if (!below.length) return
      high = below.at(-1)!.z
      low = below.at(-2)?.z
    }
    const start = low ?? (high ?? 0) - moving.length - 1
    const step = ((high ?? start + moving.length + 1) - start) / (moving.length + 1)
    board.commit({ update: moving.map((e, i) => ({ id: e.id, patch: { z: start + step * (i + 1) } })) })
  }

  function nudge(dx: number, dy: number) {
    if (ui.readOnly) return
    const update: Change[] = selected.value.map((el) => {
      if (el.type !== 'connector') return { id: el.id, patch: { x: el.x + dx, y: el.y + dy } }
      const patch: Patch = {}
      if (!el.startId) Object.assign(patch, { x1: (el.x1 ?? 0) + dx, y1: (el.y1 ?? 0) + dy })
      if (!el.endId) Object.assign(patch, { x2: (el.x2 ?? 0) + dx, y2: (el.y2 ?? 0) + dy })
      return { id: el.id, patch }
    })
    board.commit({ update })
  }

  // ───────── clipboard ─────────

  function serializeSelection() {
    if (!selected.value.length) return ''
    // bake connector end positions so they survive pasting without their targets
    const elements = selected.value.map((el) => {
      if (el.type !== 'connector') return el
      const { start, end } = connectorEnds(el, board.display)
      return { ...el, x1: start.x, y1: start.y, x2: end.x, y2: end.y }
    })
    memory = JSON.stringify({ type: CLIPBOARD_TYPE, elements })
    return memory
  }

  async function copy() {
    const data = serializeSelection()
    if (!data) return false
    try {
      await navigator.clipboard.writeText(data)
    } catch {
      /* permission denied: the in-app clipboard still works */
    }
    return true
  }

  async function cut() {
    if (ui.readOnly) return
    if (await copy()) remove()
  }

  const center = () => ui.pointerWorld ?? ui.toWorld(ui.size.width / 2, ui.size.height / 2)

  async function paste(text?: string) {
    if (ui.readOnly) return
    finishEditing()
    if (text === undefined) {
      try {
        text = await navigator.clipboard.readText()
      } catch {
        text = memory
      }
    }
    const data = (text || memory).trim()
    if (!data) return
    const at = center()
    let parsed: BoardElement[] | null = null
    try {
      const json = JSON.parse(data)
      if (json?.type === CLIPBOARD_TYPE) parsed = parseElements(json.elements)
    } catch {
      /* plain text */
    }
    if (parsed?.length) {
      const map = Object.fromEntries(parsed.map((e) => [e.id, e]))
      const box = unionBox(parsed.map((e) => elementBox(e, map)))!
      insert(cloneElements(parsed, map, at.x - box.x - box.width / 2, at.y - box.y - box.height / 2))
    } else if (isSafeImageUrl(data) && /\.(png|jpe?g|gif|webp|svg)(\?|$)|^data:image/i.test(data)) {
      await addImage(data, at.x, at.y)
    } else {
      const el = createElement('text', { ...ui.newProps('text'), text: data.slice(0, 5000), autoWidth: true })
      Object.assign(el, textSize(el))
      insert([{ ...el, x: at.x - el.width / 2, y: at.y - el.height / 2 }])
    }
  }

  async function addImage(src: string, x: number, y: number) {
    if (!isSafeImageUrl(src)) return false
    const loaded = await loadImage(src)
    if (!loaded.image) return false
    const w = loaded.image.naturalWidth || 400
    const h = loaded.image.naturalHeight || 300
    const k = Math.min(1, 420 / Math.max(w, h))
    insert([createElement('image', { src, x: x - (w * k) / 2, y: y - (h * k) / 2, width: w * k, height: h * k, stroke: 'transparent' })])
    return true
  }

  // ───────── view ─────────

  function fitToScreen() {
    const box = unionBox(board.ordered.map((e) => elementBox(e, board.display)))
    const { width, height } = ui.size
    if (!box) return ui.setViewport({ x: width / 2, y: height / 2, scale: 1 })
    const pad = Math.min(width, height) * 0.14 + 24
    const scale = Math.min(2, Math.max(0.05, Math.min((width - pad * 2) / Math.max(box.width, 1), (height - pad * 2) / Math.max(box.height, 1))))
    ui.setViewport({
      scale,
      x: width / 2 - (box.x + box.width / 2) * scale,
      y: height / 2 - (box.y + box.height / 2) * scale,
    })
  }

  return {
    selected,
    setTool,
    setMode,
    startEditing,
    typeText,
    finishEditing,
    applyStyle,
    remove,
    insert,
    duplicate,
    selectAll,
    zOrder,
    nudge,
    serializeSelection,
    copy,
    cut,
    paste,
    addImage,
    fitToScreen,
  }
})
