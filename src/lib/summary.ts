import type { Session, SetEntry } from '../db/types'
import { estimateOneRepMax, volume } from './progress'

export interface SessionSummary {
  minutes: number
  workingSets: number
  volume: number
  exercises: number
  /** Übungen mit neuem Bestwert (geschätztes 1RM, bei Übungen auf Zeit die längste Haltezeit) */
  records: { exerciseId: string; e1rm: number; previous?: number; weightKg: number; reps: number; seconds?: number }[]
  /** Volumen gegenüber dem letzten Training desselben Plantags (bzw. dem letzten freien Training), in Prozent */
  volumeChangePct?: number
}

/** Zusammenfassung eines abgeschlossenen Trainings im Vergleich zu früheren Trainings. */
export function summarizeSession(session: Session, allSessions: Session[], allSets: SetEntry[]): SessionSummary {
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
    const best = mine.reduce((a, b) => (estimateOneRepMax(b.weightKg, b.reps) > estimateOneRepMax(a.weightKg, a.reps) ? b : a))
    const e1rm = estimateOneRepMax(best.weightKg, best.reps)
    const before = alive.filter((s) => s.exerciseId === exerciseId && !s.warmup && earlierIds.has(s.sessionId))
    const previous = before.length ? Math.max(...before.map((s) => estimateOneRepMax(s.weightKg, s.reps))) : undefined
    if (previous !== undefined && e1rm > previous) records.push({ exerciseId, e1rm, previous, weightKg: best.weightKg, reps: best.reps })
  }

  const comparable = earlier
    .filter((s) => (s.planDayId ?? null) === (session.planDayId ?? null))
    .sort((a, b) => b.startedAt - a.startedAt)[0]
  const vol = volume(work)
  let volumeChangePct: number | undefined
  if (comparable) {
    const prev = volume(alive.filter((s) => s.sessionId === comparable.id))
    if (prev > 0) volumeChangePct = Math.round(((vol - prev) / prev) * 1000) / 10
  }

  return {
    minutes: Math.max(1, Math.round(((session.endedAt ?? Date.now()) - session.startedAt) / 60000)),
    workingSets: work.length,
    volume: Math.round(vol),
    exercises: new Set(own.map((s) => s.exerciseId)).size,
    records,
    volumeChangePct,
  }
}
