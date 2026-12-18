import { loadConfig, saveConfig, syncNow, type SyncResult } from './sync'

export type SyncStatus =
  | { state: 'off' }
  | { state: 'idle'; lastSyncAt?: number; last?: SyncResult }
  | { state: 'syncing' }
  | { state: 'error'; message: string; lastSyncAt?: number }

let status: SyncStatus = loadConfig() ? { state: 'idle', lastSyncAt: loadConfig()?.lastSyncAt } : { state: 'off' }
const listeners = new Set<() => void>()
let running: Promise<void> | null = null

function set(next: SyncStatus) {
  status = next
  listeners.forEach((l) => l())
}

export const getStatus = () => status
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Startet einen Sync, wenn das Gerät gekoppelt und online ist. Parallele Aufrufe werden zusammengefasst. */
export function requestSync(): Promise<void> {
  if (running) return running
  const cfg = loadConfig()
  if (!cfg) {
    set({ state: 'off' })
    return Promise.resolve()
  }
  if (!navigator.onLine) return Promise.resolve()
  set({ state: 'syncing' })
  running = syncNow(cfg)
    .then(({ cfg: next, result }) => {
      // Nur speichern, wenn die Kopplung währenddessen nicht geändert wurde
      if (loadConfig()?.code === cfg.code) saveConfig(next)
      set({ state: 'idle', lastSyncAt: next.lastSyncAt, last: result })
    })
    .catch((e: unknown) => {
      set({ state: 'error', message: e instanceof Error ? e.message : String(e), lastSyncAt: cfg.lastSyncAt })
    })
    .finally(() => {
      running = null
    })
  return running
}

/** Synchronisiert beim Start, beim Zurückkehren in die App, wieder online und alle 60 Sekunden. */
export function startAutoSync() {
  const tick = () => document.visibilityState === 'visible' && requestSync()
  tick()
  document.addEventListener('visibilitychange', tick)
  window.addEventListener('online', tick)
  window.addEventListener('ironymous-sync-config', () => {
    set(loadConfig() ? { state: 'idle' } : { state: 'off' })
    tick()
  })
  window.setInterval(tick, 60_000)
}
