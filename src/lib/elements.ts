import type { BoardElement, ElementType, Patch, Tool } from '@/types'
import { uid } from './channel'
import { connectorEnds, type ElementMap } from './geometry'

export const STROKE_SIZES = [1, 2, 3, 4, 8, 16, 24]
export const FONT_SIZES = [12, 14, 16, 20, 24, 32, 48, 64]
export const FONTS = [
  { label: 'Sans', value: 'Arial' },
  { label: 'Serif', value: 'Georgia' },
  { label: 'Mono', value: 'Courier New' },
  { label: 'Hand', value: 'Comic Sans MS' },
]
export const COLORS = ['auto', '#64748b', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#ffffff']
export const FILLS = ['transparent', '#fef08a', '#fed7aa', '#fecaca', '#fbcfe8', '#e9d5ff', '#c7d2fe', '#bfdbfe', '#99f6e4', '#bbf7d0', '#e2e8f0', '#ffffff']

export const SHAPES: ElementType[] = ['rectangle', 'ellipse', 'diamond', 'triangle']
export const CAPTIONABLE: ElementType[] = [...SHAPES, 'note']
export const TEXTUAL: ElementType[] = [...CAPTIONABLE, 'text', 'frame']

/** 'auto' follows the theme; on light fills it is always dark so text stays readable */
export function resolveColor(color: string, dark: boolean, onFill = 'transparent') {
  if (color !== 'auto') return color
  if (onFill !== 'transparent') return '#1e293b'
  return dark ? '#e2e8f0' : '#1e293b'
}

const BASE: Omit<BoardElement, 'id' | 'type'> = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  rotation: 0,
  z: 0,
  stroke: 'auto',
  fill: 'transparent',
  strokeWidth: 2,
  opacity: 1,
  lineStyle: 'solid',
  text: '',
  textColor: 'auto',
  fontSize: 16,
  fontFamily: 'Arial',
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  align: 'center',
  verticalAlign: 'middle',
}

export function toolDefaults(tool: Tool): Patch {
  switch (tool) {
    case 'text':
      return { align: 'left', verticalAlign: 'top', fontSize: 20 }
    case 'note':
      return { fill: '#fef08a', stroke: 'transparent', fontSize: 16 }
    case 'brush':
      return { stroke: '#6366f1', strokeWidth: 16, opacity: 0.75 }
    case 'frame':
      return { stroke: '#94a3b8', strokeWidth: 1, align: 'left' }
    case 'connector':
      return { opacity: 0.5, routing: 'elbow', pointerAtBeginning: false, pointerAtEnding: true }
    case 'laser':
      return { stroke: '#ef4444', strokeWidth: 4 }
    case 'eraser':
      return { strokeWidth: 16 }
    default:
      return {}
  }
}

export function createElement(type: ElementType, props: Patch = {}): BoardElement {
  return { ...BASE, ...toolDefaults(type), ...props, id: props.id ?? uid(), type }
}

/** Fresh ids + offset; connector bindings are remapped, or detached when the target is not copied */
export function cloneElements(list: BoardElement[], map: ElementMap, dx: number, dy: number): BoardElement[] {
  const ids = new Map(list.map((el) => [el.id, uid()]))
  return list.map((el) => {
    const copy: BoardElement = { ...el, id: ids.get(el.id)!, points: el.points?.slice() }
    if (el.type !== 'connector') {
      copy.x += dx
      copy.y += dy
      return copy
    }
    const { start, end } = connectorEnds(el, map)
    copy.startId = el.startId ? ids.get(el.startId) : undefined
    copy.endId = el.endId ? ids.get(el.endId) : undefined
    copy.x1 = start.x + dx
    copy.y1 = start.y + dy
    copy.x2 = end.x + dx
    copy.y2 = end.y + dy
    return copy
  })
}

export const isSafeImageUrl = (url: string) => /^(https?:\/\/|data:image\/)/i.test(url)

const TYPES: ElementType[] = ['rectangle', 'ellipse', 'diamond', 'triangle', 'line', 'text', 'pen', 'brush', 'frame', 'note', 'image', 'connector']

/** Validates untrusted input (imported file / clipboard) into well-formed elements */
export function parseElements(input: unknown): BoardElement[] {
  if (!Array.isArray(input)) throw new Error('No elements found')
  const out: BoardElement[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || !TYPES.includes((raw as BoardElement).type)) continue
    const source = raw as Record<string, unknown>
    const el = createElement(source.type as ElementType)
    const target = el as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(source)) {
      if (key === 'points') {
        if (Array.isArray(value) && value.every(Number.isFinite)) el.points = value as number[]
      } else if (key in BASE) {
        const expected = typeof (BASE as Record<string, unknown>)[key]
        if (typeof value === expected && (expected !== 'number' || Number.isFinite(value))) target[key] = value
      } else if (['x1', 'y1', 'x2', 'y2'].includes(key)) {
        if (Number.isFinite(value)) target[key] = value
      } else if (['id', 'src', 'startId', 'endId', 'startAnchor', 'endAnchor', 'routing'].includes(key)) {
        if (typeof value === 'string') target[key] = value
      } else if (['autoWidth', 'pointerAtBeginning', 'pointerAtEnding'].includes(key)) {
        if (typeof value === 'boolean') target[key] = value
      }
    }
    if (el.type === 'image' && !isSafeImageUrl(el.src ?? '')) continue
    if (['line', 'pen', 'brush'].includes(el.type) && !el.points?.length) continue
    out.push(el)
  }
  return out
}
