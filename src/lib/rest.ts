import { useEffect, useState } from 'react'

export interface Rest {
  /** Beginn der Pause (ms) */
  startedAt: number
  seconds: number
}

const KEY = 'ironymous.rest'
/** So lange nach Pausenende wird „Pause vorbei“ beim Zurückkehren noch gezeigt */
const KEEP_AFTER_END_MS = 10 * 60_000

function loadRest(sessionId: string): Rest | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (Rest & { sessionId: string }) | null
    if (!r || r.sessionId !== sessionId) return null
    if (!(Date.now() < r.startedAt + r.seconds * 1000 + KEEP_AFTER_END_MS)) return null
    return { startedAt: r.startedAt, seconds: r.seconds }
  } catch {
    return null
  }
}

/** Laufende Pause eines Trainings. Liegt im localStorage, damit sie Seitenwechsel und Neuladen übersteht. */
export function useRest(sessionId: string) {
  const [rest, setRest] = useState(() => loadRest(sessionId))
  useEffect(() => {
    if (rest) localStorage.setItem(KEY, JSON.stringify({ sessionId, ...rest }))
    else localStorage.removeItem(KEY)
  }, [sessionId, rest])
  return [rest, setRest] as const
}
