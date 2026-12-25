import type { Message, OutgoingMessage } from '@/types'

export const uid = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 8)

export const clientId = uid()

/** Strips Vue proxies (structured clone rejects them) while keeping `undefined` values in patches. */
export function plain<T>(value: T): T {
  if (Array.isArray(value)) return value.map(plain) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value)) out[key] = plain((value as Record<string, unknown>)[key])
    return out as T
  }
  return value
}

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('boardly-whiteboard')

export function send(message: OutgoingMessage) {
  if(message.kind !== 'live') console.log(message)
  channel?.postMessage(plain({ ...message, from: clientId }))
}

export function listen(handler: (message: Message) => void) {
  if (channel) channel.onmessage = (e: MessageEvent<Message>) => handler(e.data)
}
