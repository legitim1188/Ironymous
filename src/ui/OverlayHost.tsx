import { useEffect, useRef, useSyncExternalStore } from 'react'
import { closeDialog, dismissToast, getOverlay, subscribeOverlay } from './overlay'

/** Zeigt den aktuellen Bestätigungsdialog und die Hinweise an. */
export function OverlayHost() {
  const state = useSyncExternalStore(subscribeOverlay, getOverlay)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const d = state.dialog

  useEffect(() => {
    if (!d) return
    confirmRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [d])

  return (
    <>
      {d && (
        <div className="backdrop" onClick={() => closeDialog(false)}>
          <div
            className="dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="dialog-title">{d.title}</h3>
            {d.message && <p className="muted">{d.message}</p>}
            <div className="dialog-actions">
              <button className="secondary" onClick={() => closeDialog(false)}>
                {d.cancelLabel ?? 'Abbrechen'}
              </button>
              <button ref={confirmRef} className={d.danger ? 'danger-solid' : ''} onClick={() => closeDialog(true)}>
                {d.confirmLabel ?? 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="toasts" aria-live="polite">
        {state.toasts.map((t) => (
          <div key={t.id} className="toast" role="status">
            <span>{t.text}</span>
            {t.action && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action!.run()
                  dismissToast(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
