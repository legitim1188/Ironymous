import { registerSW } from 'virtual:pwa-register'
import { showToast } from '../ui/overlay'

const HOUR = 60 * 60_000

/**
 * Hält die App aktuell. Der Service Worker liefert beim Öffnen zuerst die gespeicherte Version und lädt
 * eine neue im Hintergrund. Ohne Neuladen bliebe die alte Version bis zum übernächsten Öffnen sichtbar.
 * Hat noch niemand etwas angetippt, lädt die Seite von selbst neu; sonst gibt es einen Hinweis,
 * damit laufende Uhren und halb ausgefüllte Felder nicht verloren gehen.
 */
export function startAppUpdate() {
  let touched = false
  const touch = () => {
    touched = true
  }
  window.addEventListener('pointerdown', touch, { once: true, capture: true })
  window.addEventListener('keydown', touch, { once: true, capture: true })

  registerSW({
    immediate: true,
    onNeedReload() {
      if (!touched) window.location.reload()
      else showToast('Neue Version verfügbar', { label: 'Neu laden', run: () => window.location.reload() }, HOUR)
    },
    onRegisteredSW(_url, registration) {
      // Auf dem iPhone bleibt die App oft tagelang im Hintergrund: beim Zurückkehren nach Updates sehen
      const check = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) registration?.update().catch(() => {})
      }
      document.addEventListener('visibilitychange', check)
      window.setInterval(check, HOUR)
    },
  })
}
