export type ElementType =
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'line'
  | 'text'
  | 'pen'
  | 'brush'
  | 'frame'
  | 'note'
  | 'image'
  | 'connector'

export type Tool = Exclude<ElementType, never> | 'select' | 'hand' | 'eraser' | 'laser'

export type Anchor = 'auto' | 'top' | 'right' | 'bottom' | 'left'
export type TextAlign = 'left' | 'center' | 'right'
export type VerticalAlign = 'top' | 'middle' | 'bottom'
export type LineStyle = 'solid' | 'dashed' | 'dotted'
export type Routing = 'elbow' | 'straight' | 'curved'

/** Deliberately flat: every property is a primitive (or a number list), so update patches stay tiny. */
export interface BoardElement {
  id: string
  type: ElementType
  x: number
  y: number
  width: number
  height: number
  rotation: number
  z: number
  stroke: string
  fill: string
  strokeWidth: number
  opacity: number
  lineStyle: LineStyle
  /** Caption, note body, frame title or text content */
  text: string
  textColor: string
  fontSize: number
  fontFamily: string
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  align: TextAlign
  verticalAlign: VerticalAlign
  autoWidth?: boolean
  /** line / pen / brush: points relative to x,y */
  points?: number[]
  /** image */
  src?: string
  /** connector */
  startId?: string
  startAnchor?: Anchor
  endId?: string
  endAnchor?: Anchor
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  routing?: Routing
  pointerAtBeginning?: boolean
  pointerAtEnding?: boolean
}

export type Patch = Partial<BoardElement>

export interface Change {
  id: string
  patch: Patch
}

export interface Viewport {
  x: number
  y: number
  scale: number
}

export interface Peer {
  id: string
  name: string
  color: string
  cursor: { x: number; y: number } | null
  selection: string[]
  seen: number
}

export type TrailKind = 'laser' | 'eraser'

export type CommitMessage =
  | { kind: 'commit'; type: 'add'; elements: BoardElement[] }
  | { kind: 'commit'; type: 'update'; changes: Change[] }
  | { kind: 'commit'; type: 'remove'; ids: string[] }

export type LiveMessage =
  | { kind: 'live'; type: 'presence'; name: string; color: string }
  | { kind: 'live'; type: 'leave' }
  | { kind: 'live'; type: 'cursor'; cursor: { x: number; y: number } | null }
  | { kind: 'live'; type: 'preview'; items: Change[] }
  | { kind: 'live'; type: 'selection'; ids: string[] }
  | { kind: 'live'; type: 'trail'; trail: TrailKind; trailId: string; x: number; y: number; width: number; color: string }
  | { kind: 'live'; type: 'trail-end'; trailId: string }
  | { kind: 'live'; type: 'viewport'; cx: number; cy: number; scale: number }

export type SyncMessage =
  | { kind: 'sync'; type: 'join' }
  | { kind: 'sync'; type: 'state'; to: string; elements: BoardElement[] }

export type OutgoingMessage = CommitMessage | LiveMessage | SyncMessage
export type Message = OutgoingMessage & { from: string }
