import { computed, ref, shallowReactive, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import type { BoardElement, Change, CommitMessage, Patch } from '@/types'
import { plain, send } from '@/lib/channel'
import { connectorEnds } from '@/lib/geometry'
import { parseElements } from '@/lib/elements'

const STORAGE_KEY = 'boardly:elements'
const HISTORY_LIMIT = 200

interface HistoryEntry {
  add: BoardElement[]
  update: { id: string; before: Patch; after: Patch }[]
  remove: BoardElement[]
}

export interface Transaction {
  add?: BoardElement[]
  update?: Change[]
  remove?: string[]
}

const same = (a: unknown, b: unknown) =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]))

const value = (source: object, key: string) => (source as Record<string, unknown>)[key]

export const useBoardStore = defineStore('board', () => {
  /** committed state; elements are immutable and replaced on change */
  const elements = shallowReactive<Record<string, BoardElement>>({})
  /** uncommitted changes (mine / peers'). A full element under an unknown id is a draft. */
  const localPreview = shallowRef<Record<string, Patch>>({})
  const remotePreview = shallowRef<Record<string, Record<string, Patch>>>({})
  const undoStack = ref<HistoryEntry[]>([])
  const redoStack = ref<HistoryEntry[]>([])

  const display = computed(() => {
    const map: Record<string, BoardElement> = { ...elements }
    for (const layer of [...Object.values(remotePreview.value), localPreview.value]) {
      for (const [id, patch] of Object.entries(layer)) {
        if (map[id]) map[id] = { ...map[id], ...patch }
        else if (patch.type) map[id] = patch as BoardElement
      }
    }
    return map
  })

  const ordered = computed(() => Object.values(display.value).sort((a, b) => a.z - b.z || a.id.localeCompare(b.id)))

  const topZ = () => Object.values(elements).reduce((m, el) => Math.max(m, el.z), 0) + 1
  const bottomZ = () => Object.values(elements).reduce((m, el) => Math.min(m, el.z), 0) - 1

  // ───────── preview (live) ─────────

  const broadcastPreview = () =>
    send({ kind: 'live', type: 'preview', items: Object.entries(localPreview.value).map(([id, patch]) => ({ id, patch })) })

  function preview(items: Change[]) {
    if (!items.length) return
    const next = { ...localPreview.value }
    for (const { id, patch } of items) next[id] = { ...next[id], ...patch }
    localPreview.value = next
    broadcastPreview()
  }

  function cancelPreview(ids?: string[]) {
    if (!Object.keys(localPreview.value).length) return
    const next = ids ? { ...localPreview.value } : {}
    ids?.forEach((id) => delete next[id])
    localPreview.value = next
    broadcastPreview()
  }

  function setRemotePreview(peer: string, items: Change[]) {
    remotePreview.value = { ...remotePreview.value, [peer]: Object.fromEntries(items.map((i) => [i.id, i.patch])) }
  }

  function dropPeer(peer: string) {
    const { [peer]: _gone, ...rest } = remotePreview.value
    remotePreview.value = rest
  }

  // ───────── commit ─────────

  function write({ add = [], update = [], remove = [] }: Transaction) {
    for (const id of remove) delete elements[id]
    for (const el of add) elements[el.id] = el
    for (const { id, patch } of update) if (elements[id]) elements[id] = { ...elements[id], ...patch }
  }

  function broadcast({ add, update, remove }: Transaction) {

    if (remove?.length) send({ kind: 'commit', type: 'remove', ids: remove })
    if (add?.length) send({ kind: 'commit', type: 'add', elements: add })
    if (update?.length) send({ kind: 'commit', type: 'update', changes: update })
  }

  /** Apply my own change: diff to changed properties only, broadcast, and record for undo */
  function commit(tx: Transaction, record = true) {
    const add = (tx.add ?? []).map((el) => plain(el))
    const remove = (tx.remove ?? []).filter((id) => elements[id])
    const entry: HistoryEntry = { add, update: [], remove: remove.map((id) => elements[id]) }
    const update: Change[] = []
    for (const { id, patch } of tx.update ?? []) {
      const current = elements[id]
      if (!current) continue
      const before: Record<string, unknown> = {}
      const after: Record<string, unknown> = {}
      for (const [key, v] of Object.entries(patch)) {
        if (same(value(current, key), v)) continue
        before[key] = value(current, key)
        after[key] = plain(v)
      }
      if (!Object.keys(after).length) continue
      update.push({ id, patch: after as Patch })
      entry.update.push({ id, before: before as Patch, after: after as Patch })
    }

    const touched = [...add.map((e) => e.id), ...remove, ...(tx.update ?? []).map((u) => u.id)]
    const cleared = { ...localPreview.value }
    touched.forEach((id) => delete cleared[id])
    const hadPreview = Object.keys(cleared).length !== Object.keys(localPreview.value).length

    write({ add, update, remove })
    localPreview.value = cleared
    broadcast({ add, update, remove })
    if (hadPreview) broadcastPreview()

    if (record && (add.length || update.length || remove.length)) {
      undoStack.value = [...undoStack.value.slice(1 - HISTORY_LIMIT), entry]
      redoStack.value = []
    }
  }

  /** Delete elements, detaching any connector that was bound to one of them */
  function removeElements(ids: string[]) {
    const gone = new Set(ids)
    const update: Change[] = []
    for (const el of Object.values(elements)) {
      if (el.type !== 'connector' || gone.has(el.id)) continue
      const loseStart = !!el.startId && gone.has(el.startId)
      const loseEnd = !!el.endId && gone.has(el.endId)
      if (!loseStart && !loseEnd) continue
      const { start, end } = connectorEnds(el, elements)
      const patch: Patch = {}
      if (loseStart) Object.assign(patch, { startId: undefined, x1: start.x, y1: start.y })
      if (loseEnd) Object.assign(patch, { endId: undefined, x2: end.x, y2: end.y })
      update.push({ id: el.id, patch })
    }
    commit({ remove: ids, update })
  }

  /**
   * Undo / redo only ever touch my own operations. A property is reverted only while it still
   * holds the value I gave it, so later edits made by other people are preserved.
   */
  function travel(direction: 'undo' | 'redo') {
    const from = direction === 'undo' ? undoStack : redoStack
    const to = direction === 'undo' ? redoStack : undoStack
    while (from.value.length) {
      const entry = from.value[from.value.length - 1]
      from.value = from.value.slice(0, -1)
      const [dropList, restoreList] = direction === 'undo' ? [entry.add, entry.remove] : [entry.remove, entry.add]
      const remove = dropList.filter((el) => elements[el.id]).map((el) => el.id)
      // remember the latest version so it can be brought back faithfully
      for (let i = 0; i < dropList.length; i++) dropList[i] = elements[dropList[i].id] ?? dropList[i]
      const add = restoreList.filter((el) => !elements[el.id])
      const update: Change[] = []
      for (const change of entry.update) {
        const current = elements[change.id]
        if (!current) continue
        const [expected, target] = direction === 'undo' ? [change.after, change.before] : [change.before, change.after]
        const patch: Record<string, unknown> = {}
        for (const key of Object.keys(target)) {
          if (same(value(current, key), value(expected, key))) patch[key] = value(target, key)
        }
        if (Object.keys(patch).length) update.push({ id: change.id, patch: patch as Patch })
      }
      if (!remove.length && !add.length && !update.length) continue
      write({ add, update, remove })
      broadcast({ add, update, remove })
      to.value = [...to.value, entry]
      return
    }
  }

  // ───────── remote ─────────

  function applyRemote(peer: string, msg: CommitMessage) {
    const ids =
      msg.type === 'add' ? msg.elements.map((e) => e.id) : msg.type === 'remove' ? msg.ids : msg.changes.map((c) => c.id)
    if (msg.type === 'add') write({ add: msg.elements })
    else if (msg.type === 'update') write({ update: msg.changes })
    else write({ remove: msg.ids })
    const theirs = remotePreview.value[peer]
    if (theirs) {
      const next = { ...theirs }
      ids.forEach((id) => delete next[id])
      remotePreview.value = { ...remotePreview.value, [peer]: next }
    }
  }

  function replaceAll(list: BoardElement[]) {
    for (const id of Object.keys(elements)) delete elements[id]
    for (const el of list) elements[el.id] = el
  }

  // ───────── persistence ─────────

  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) replaceAll(parseElements(JSON.parse(saved)))
  } catch {
    /* corrupted or unavailable storage: start empty */
  }

  let timer: number | undefined
  const save = () => {
    clearTimeout(timer)
    timer = undefined
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.values(elements)))
    } catch {
      /* quota exceeded */
    }
  }
  watch(
    () => Object.values(elements),
    () => {
      clearTimeout(timer)
      timer = window.setTimeout(save, 300)
    },
  )
  window.addEventListener('pagehide', () => timer !== undefined && save())

  return {
    elements,
    localPreview,
    remotePreview,
    display,
    ordered,
    undoStack,
    redoStack,
    topZ,
    bottomZ,
    preview,
    cancelPreview,
    setRemotePreview,
    dropPeer,
    commit,
    removeElements,
    undo: () => travel('undo'),
    redo: () => travel('redo'),
    applyRemote,
    replaceAll,
  }
})
