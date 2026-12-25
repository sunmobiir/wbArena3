import Konva from 'konva'
import type { BoardElement } from '@/types'
import { uid } from './channel'
import { parseElements } from './elements'
import { elementBox, unionBox } from './geometry'
import { contentLayerRef, stageRef } from './stage'

function download(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')

export function exportJson(elements: BoardElement[]) {
  const data = JSON.stringify({ app: 'boardly', version: 1, elements }, null, 2)
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  download(url, `whiteboard-${stamp()}.json`)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Parses a board file and assigns fresh ids, keeping connector bindings intact */
export function readBoardFile(text: string): BoardElement[] {
  const json = JSON.parse(text)
  const list = parseElements(Array.isArray(json) ? json : json?.elements)
  const ids = new Map(list.map((el) => [el.id, uid()]))
  return list.map((el) => ({
    ...el,
    id: ids.get(el.id)!,
    startId: el.startId ? ids.get(el.startId) : undefined,
    endId: el.endId ? ids.get(el.endId) : undefined,
  }))
}

/** Renders the whole board (not just the visible part). Returns how many images had to be skipped. */
export function exportPng(elements: BoardElement[], dark: boolean) {
  const stage = stageRef.value
  const layer = contentLayerRef.value
  if (!stage || !layer || !elements.length) return null
  const map = Object.fromEntries(elements.map((e) => [e.id, e]))
  const box = unionBox(elements.map((e) => elementBox(e, map)))!
  const pad = 40
  const area = { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }

  const before = { ...stage.position(), scale: stage.scaleX() }
  const background = new Konva.Rect({ ...area, fill: dark ? '#0f172a' : '#ffffff' })
  const tainted = layer.find('.tainted').filter((n) => n.visible())
  try {
    stage.position({ x: 0, y: 0 })
    stage.scale({ x: 1, y: 1 })
    layer.add(background)
    background.moveToBottom()
    tainted.forEach((n) => n.hide())
    // stay within browser canvas limits
    const pixelRatio = Math.min(2, 8000 / Math.max(area.width, area.height), Math.sqrt(32e6 / (area.width * area.height)))
    download(layer.toDataURL({ ...area, pixelRatio }), `whiteboard-${stamp()}.png`)
    return tainted.length
  } finally {
    background.destroy()
    tainted.forEach((n) => n.show())
    stage.position({ x: before.x, y: before.y })
    stage.scale({ x: before.scale, y: before.scale })
    layer.batchDraw()
  }
}
