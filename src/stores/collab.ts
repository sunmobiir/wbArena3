import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { Message, Peer } from '@/types'
import { clientId, listen, send } from '@/lib/channel'
import { useBoardStore } from './board'
import { useUiStore } from './ui'

const ADJECTIVES = ['Swift', 'Clever', 'Brave', 'Sunny', 'Cosmic', 'Mellow', 'Lucky', 'Nimble', 'Quiet', 'Bold']
const ANIMALS = ['Otter', 'Falcon', 'Panda', 'Fox', 'Koala', 'Lynx', 'Dolphin', 'Badger', 'Heron', 'Gecko']
const USER_COLORS = ['#ef4444', '#f97316', '#d97706', '#16a34a', '#0d9488', '#0284c7', '#4f46e5', '#9333ea', '#db2777']
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]

// background tabs may throttle timers to once a minute
const PEER_TIMEOUT = 75_000

export const useCollabStore = defineStore('collab', () => {
  const me = { id: clientId, name: `${pick(ADJECTIVES)} ${pick(ANIMALS)}`, color: pick(USER_COLORS) }
  const peers = ref<Record<string, Peer>>({})
  const peerList = computed(() => Object.values(peers.value))
  let started = false
  let awaitingState = false

  const announce = () => send({ kind: 'live', type: 'presence', name: me.name, color: me.color })

  function peer(id: string): Peer {
    peers.value[id] ??= { id, name: 'Guest', color: '#64748b', cursor: null, selection: [], seen: Date.now() }
    peers.value[id].seen = Date.now()
    return peers.value[id]
  }

  function remove(id: string) {
    delete peers.value[id]
    useBoardStore().dropPeer(id)
    useUiStore().endTrails((t) => t.from === id)
  }

  function receive(msg: Message) {
    const board = useBoardStore()
    const ui = useUiStore()
    if (msg.kind === 'commit') {
      peer(msg.from)
      board.applyRemote(msg.from, msg)
      return
    }
    if (msg.type === 'leave') return remove(msg.from)

    const isNew = !peers.value[msg.from]
    const sender = peer(msg.from)

    switch (msg.type) {
      case 'join':
        announce()
        send({ kind: 'sync', type: 'state', to: msg.from, elements: Object.values(board.elements) })
        send({ kind: 'live', type: 'selection', ids: ui.selection })
        break
      case 'state':
        if (msg.to === me.id && awaitingState) {
          awaitingState = false
          board.replaceAll(msg.elements)
        }
        break
      case 'presence':
        sender.name = msg.name
        sender.color = msg.color
        if (isNew) announce()
        break
      case 'cursor':
        sender.cursor = msg.cursor
        break
      case 'preview':
        board.setRemotePreview(msg.from, msg.items)
        break
      case 'selection':
        sender.selection = msg.ids
        break
      case 'trail':
        ui.addTrailPoint(msg.trailId, msg.trail, { x: msg.x, y: msg.y }, msg.width, msg.color, msg.from)
        break
      case 'trail-end':
        ui.endTrails((t) => t.id === msg.trailId)
        break
      case 'viewport':
        if (ui.syncView) {
          const { width, height } = ui.size
          ui.setViewport({ scale: msg.scale, x: width / 2 - msg.cx * msg.scale, y: height / 2 - msg.cy * msg.scale }, false)
        }
        break
    }
  }

  function start() {
    if (started) return
    started = true
    const ui = useUiStore()
    listen(receive)
    awaitingState = true
    send({ kind: 'sync', type: 'join' })
    announce()
    setTimeout(() => (awaitingState = false), 1500)

    setInterval(() => {
      announce()
      const now = Date.now()
      for (const p of Object.values(peers.value)) if (now - p.seen > PEER_TIMEOUT) remove(p.id)
    }, 3000)

    window.addEventListener('pagehide', () => send({ kind: 'live', type: 'leave' }))
    window.addEventListener('pageshow', (e) => e.persisted && send({ kind: 'sync', type: 'join' }))
    watch(
      () => ui.selection,
      (ids) => send({ kind: 'live', type: 'selection', ids }),
    )
  }

  return { me, peers, peerList, start }
})
