import { onMounted, onUnmounted } from 'vue'
import type { Tool } from '@/types'
import { useBoardStore } from '@/stores/board'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select', h: 'hand', l: 'line', r: 'rectangle', o: 'ellipse', d: 'diamond', g: 'triangle', c: 'connector',
  t: 'text', p: 'pen', b: 'brush', n: 'note', f: 'frame', i: 'image', e: 'eraser', k: 'laser',
}

/** Text fields, menus and dialogs keep their own keyboard behaviour */
const isForeign = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('input, textarea, [contenteditable="true"], [role="menu"], [role="dialog"]')

export function useKeyboard() {
  const board = useBoardStore()
  const ui = useUiStore()
  const editor = useEditorStore()

  function keydown(e: KeyboardEvent) {
    if (isForeign(e.target)) return
    const key = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey

    if (e.code === 'Space') {
      // let a focused button handle its own activation
      if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
      e.preventDefault()
      ui.spaceHeld = true
      return
    }
    if (mod) {
      if (key === 'z' || key === 'y') {
        e.preventDefault()
        if (ui.readOnly) return
        editor.finishEditing()
        if (key === 'y' || e.shiftKey) board.redo()
        else board.undo()
      } else if (key === 'd') {
        e.preventDefault()
        editor.duplicate()
      } else if (key === 'a') {
        e.preventDefault()
        editor.selectAll()
      } else if (key === '=' || key === '+') {
        e.preventDefault()
        ui.zoomAt(ui.viewport.scale * 1.25)
      } else if (key === '-') {
        e.preventDefault()
        ui.zoomAt(ui.viewport.scale / 1.25)
      } else if (key === '0') {
        e.preventDefault()
        ui.zoomAt(1)
      }
      return
    }
    if (e.altKey) return
    if (e.shiftKey && e.code === 'Digit1') return editor.fitToScreen()
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault()
      editor.remove()
    } else if (key === 'escape') {
      ui.selection = []
      editor.setTool(ui.readOnly ? 'hand' : 'select')
    } else if (key === 'enter' && ui.selection.length === 1 && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      editor.startEditing(ui.selection[0])
    } else if (key === ']') editor.zOrder(e.shiftKey ? 'front' : 'forward')
    else if (key === '[') editor.zOrder(e.shiftKey ? 'back' : 'backward')
    else if (key.startsWith('arrow') && ui.selection.length) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      editor.nudge(key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0, key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0)
    } else if (TOOL_KEYS[key]) editor.setTool(TOOL_KEYS[key])
  }

  const keyup = (e: KeyboardEvent) => {
    if (e.code === 'Space') ui.spaceHeld = false
  }
  const blur = () => (ui.spaceHeld = false)

  function copy(e: ClipboardEvent) {
    if (isForeign(e.target) || window.getSelection()?.toString()) return
    const data = editor.serializeSelection()
    if (!data) return
    e.clipboardData?.setData('text/plain', data)
    e.preventDefault()
    if (e.type === 'cut') editor.remove()
  }

  function paste(e: ClipboardEvent) {
    if (isForeign(e.target)) return
    e.preventDefault()
    void editor.paste(e.clipboardData?.getData('text/plain') ?? '')
  }

  const listeners: [keyof WindowEventMap, (e: never) => void][] = [
    ['keydown', keydown], ['keyup', keyup], ['blur', blur], ['copy', copy], ['cut', copy], ['paste', paste],
  ]
  onMounted(() => listeners.forEach(([name, fn]) => window.addEventListener(name, fn as EventListener)))
  onUnmounted(() => listeners.forEach(([name, fn]) => window.removeEventListener(name, fn as EventListener)))
}
