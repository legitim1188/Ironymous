import type { Exercise, Session, SetEntry } from '../db/types'
import { estimateOneRepMax } from './progress'

const DAY = 86_400_000

/** Montag 00:00 der Woche (lokale Zeit) als Zeitstempel. */
export function weekStart(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  const offset = (d.getDay() + 6) % 7
  return d.getTime() - offset * DAY
}

/** Anzahl Trainings und Volumen je Woche, die letzten `weeks` Wochen inklusive der aktuellen. */
export function weeklySummary(sessions: Session[], sets: SetEntry[], weeks = 12, now = Date.now()) {
  const current = weekStart(now)
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const start = current - (weeks - 1 - i) * 7 * DAY
    return { start, sessions: 0, volume: 0 }
  })
  const index = (ms: number) => buckets.findIndex((b, i) => ms >= b.start && (i === weeks - 1 || ms < buckets[i + 1].start))
  const sessionWeek = new Map<string, number>()
  for (const s of sessions) {
    if (s.deleted || !s.endedAt) continue
    const i = index(s.startedAt)
    sessionWeek.set(s.id, i)
    if (i >= 0) buckets[i].sessions++
  }
  for (const set of sets) {
    if (set.deleted || set.warmup) continue
    const i = sessionWeek.get(set.sessionId)
    if (i !== undefined && i >= 0) buckets[i].volume += set.weightKg * set.reps
  }
  return buckets.map((b) => ({ ...b, volume: Math.round(b.volume) }))
}

export interface ExercisePoint {
  sessionId: string
  date: number
  /** bestes geschätztes 1RM der Einheit */
  e1rm: number
  topWeight: number
  volume: number
  sets: number
}

/** Verlauf einer Übung, eine Zeile pro Training, älteste zuerst. */
export function exerciseHistory(exerciseId: string, sessions: Session[], sets: SetEntry[]): ExercisePoint[] {
  const started = new Map(sessions.filter((s) => !s.deleted).map((s) => [s.id, s.startedAt]))
  const bySession = new Map<string, SetEntry[]>()
  for (const s of sets) {
    if (s.deleted || s.warmup || s.exerciseId !== exerciseId || !started.has(s.sessionId)) continue
    const list = bySession.get(s.sessionId) ?? []
    list.push(s)
    bySession.set(s.sessionId, list)
  }
  return [...bySession.entries()]
    .map(([sessionId, list]) => ({
      sessionId,
      date: started.get(sessionId)!,
      e1rm: Math.max(...list.map((s) => estimateOneRepMax(s.weightKg, s.reps))),
      topWeight: Math.max(...list.map((s) => s.weightKg)),
      volume: Math.round(list.reduce((sum, s) => sum + s.weightKg * s.reps, 0)),
      sets: list.length,
    }))
    .sort((a, b) => a.date - b.date)
}

export interface PersonalRecord {
  exercise: Exercise
  e1rm: number
  weightKg: number
  reps: number
  date: number
  /** Veränderung des besten 1RM der letzten 4 Wochen gegenüber den 4 Wochen davor, in Prozent */
  trendPct?: number
}

/** Bestwerte je Übung mit Trend, sortiert nach zuletzt trainiert. */
export function personalRecords(exercises: Exercise[], sessions: Session[], sets: SetEntry[], now = Date.now()) {
  const started = new Map(sessions.filter((s) => !s.deleted).map((s) => [s.id, s.startedAt]))
  const result: (PersonalRecord & { lastDate: number })[] = []
  for (const ex of exercises) {
    const list = sets.filter((s) => !s.deleted && !s.warmup && s.exerciseId === ex.id && started.has(s.sessionId))
    if (!list.length) continue
    const best = list.reduce((a, b) => (estimateOneRepMax(b.weightKg, b.reps) > estimateOneRepMax(a.weightKg, a.reps) ? b : a))
    const window = (from: number, to: number) => {
      const xs = list.filter((s) => started.get(s.sessionId)! >= from && started.get(s.sessionId)! < to)
      return xs.length ? Math.max(...xs.map((s) => estimateOneRepMax(s.weightKg, s.reps))) : undefined
    }
    const recent = window(now - 28 * DAY, now + DAY)
    const before = window(now - 56 * DAY, now - 28 * DAY)
    result.push({
      exercise: ex,
      e1rm: estimateOneRepMax(best.weightKg, best.reps),
      weightKg: best.weightKg,
      reps: best.reps,
      date: started.get(best.sessionId)!,
      trendPct: recent && before ? Math.round(((recent - before) / before) * 1000) / 10 : undefined,
      lastDate: Math.max(...list.map((s) => started.get(s.sessionId)!)),
    })
  }
  return result.sort((a, b) => b.lastDate - a.lastDate)
}
