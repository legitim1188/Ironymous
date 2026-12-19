/**
 * Eigene Bestätigungsdialoge und Hinweise (Toasts) statt window.confirm.
 * Aufruf von überall: `await confirmDialog({...})`, `showToast('…', { label, run })`.
 */

interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}
export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

type Dialog = ConfirmOptions & { resolve: (ok: boolean) => void }
let dialog: Dialog | null = null
let toasts: Toast[] = []
let snapshot: { dialog: Dialog | null; toasts: Toast[] } = { dialog, toasts }
const listeners = new Set<() => void>()
export const subscribeOverlay = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
export const getOverlay = () => snapshot
const emit = () => {
  snapshot = { dialog, toasts }
  listeners.forEach((l) => l())
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  dialog?.resolve(false)
  return new Promise((resolve) => {
    dialog = { ...options, resolve }
    emit()
  })
}

let nextId = 1
export function showToast(text: string, action?: Toast['action'], ms = 5000) {
  const id = nextId++
  toasts = [...toasts.slice(-2), { id, text, action }]
  emit()
  window.setTimeout(() => dismissToast(id), ms)
}
export function dismissToast(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function closeDialog(ok: boolean) {
  dialog?.resolve(ok)
  dialog = null
  emit()
}

