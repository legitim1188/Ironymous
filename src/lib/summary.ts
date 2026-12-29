import type { Session, SetEntry } from '../db/types'
import { PLAIN_LOADS, type Loads } from './load'
import { volume } from './progress'

/** So lange nach dem letzten Satz gilt ein Training als vergessen: Ende ist dann der letzte Satz. */
export const FORGOTTEN_AFTER_MS = 60 * 60_000

/** Ende eines Trainings, das jetzt (oder zu `endedAt`) beendet wird. */
export function effectiveEnd(endedAt: number, sets: Pick<SetEntry, 'createdAt' | 'deleted'>[]): number {
  const last = Math.max(0, ...sets.filter((s) => !s.deleted).map((s) => s.createdAt))
  return last > 0 && endedAt - last > FORGOTTEN_AFTER_MS ? last : endedAt
}

/** Dauer in Minuten, auch für ältere Trainings, die erst am nächsten Tag beendet wurden. */
export function sessionMinutes(session: Pick<Session, 'startedAt' | 'endedAt'>, sets: Pick<SetEntry, 'createdAt' | 'deleted'>[]): number {
  return Math.max(1, Math.round((effectiveEnd(session.endedAt ?? Date.now(), sets) - session.startedAt) / 60_000))
}

export interface SessionSummary {
  minutes: number
  workingSets: number
  volume: number
  exercises: number
  /** Übungen mit neuem Bestwert (geschätztes 1RM, bei Übungen auf Zeit die längste Haltezeit) */
  records: { exerciseId: string; e1rm: number; weightKg: number; reps: number; seconds?: number }[]
  /** Volumen gegenüber dem letzten Training desselben Plantags (bzw. dem letzten freien Training), in Prozent */
  volumeChangePct?: number
}

/** Zusammenfassung eines abgeschlossenen Trainings im Vergleich zu früheren Trainings. */
export function summarizeSession(session: Session, allSessions: Session[], allSets: SetEntry[], loads: Loads = PLAIN_LOADS): SessionSummary {
  const alive = allSets.filter((s) => !s.deleted)
  const own = alive.filter((s) => s.sessionId === session.id)
  const work = own.filter((s) => !s.warmup)
  const earlier = allSessions.filter((s) => !s.deleted && s.endedAt && s.id !== session.id && s.startedAt < session.startedAt)
  const earlierIds = new Set(earlier.map((s) => s.id))

  const records: SessionSummary['records'] = []
  for (const exerciseId of new Set(work.map((s) => s.exerciseId))) {
    const mine = work.filter((s) => s.exerciseId === exerciseId)
    const held = mine.filter((s) => s.seconds !== undefined)
    if (held.length > 0) {
      const longest = held.reduce((a, b) => (b.seconds! > a.seconds! ? b : a))
      const earlierHolds = alive.filter((s) => s.exerciseId === exerciseId && !s.warmup && s.seconds !== undefined && earlierIds.has(s.sessionId))
      if (earlierHolds.length > 0 && longest.seconds! > Math.max(...earlierHolds.map((s) => s.seconds!)))
        records.push({ exerciseId, e1rm: 0, weightKg: longest.weightKg, reps: 0, seconds: longest.seconds })
      continue
    }
    const best = mine.reduce((a, b) => (loads.score(b) > loads.score(a) ? b : a))
    const score = loads.score(best)
    const e1rm = loads.mode(exerciseId) === 'reps' ? 0 : loads.e1rm(best)
    const before = alive.filter((s) => s.exerciseId === exerciseId && !s.warmup && earlierIds.has(s.sessionId))
    const previous = before.length ? Math.max(...before.map(loads.score)) : undefined
    if (previous !== undefined && score > previous) records.push({ exerciseId, e1rm, weightKg: best.weightKg, reps: best.reps })
  }

  const comparable = earlier
    .filter((s) => (s.planDayId ?? null) === (session.planDayId ?? null))
    .sort((a, b) => b.startedAt - a.startedAt)[0]
  const vol = volume(work, loads.kg)
  let volumeChangePct: number | undefined
  if (comparable) {
    const prev = volume(alive.filter((s) => s.sessionId === comparable.id), loads.kg)
    if (prev > 0) volumeChangePct = Math.round(((vol - prev) / prev) * 1000) / 10
  }

  return {
    minutes: sessionMinutes(session, own),
    workingSets: work.length,
    volume: Math.round(vol),
    exercises: new Set(own.map((s) => s.exerciseId)).size,
    records,
    volumeChangePct,
  }
}
