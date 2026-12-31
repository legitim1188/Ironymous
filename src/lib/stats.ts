import type { Exercise, Session, SetEntry } from '../db/types'
import { PLAIN_LOADS, type Loads } from './load'
import { isTimed } from './timed'

const DAY = 86_400_000

/** Montag 00:00 der Woche (lokale Zeit) als Zeitstempel. */
export function weekStart(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  const offset = (d.getDay() + 6) % 7
  return d.getTime() - offset * DAY
}

/** Anzahl Trainings und Volumen je Woche, die letzten `weeks` Wochen inklusive der aktuellen. */
export function weeklySummary(sessions: Session[], sets: SetEntry[], weeks = 12, now = Date.now(), loads: Loads = PLAIN_LOADS) {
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
    if (i !== undefined && i >= 0) buckets[i].volume += loads.kg(set) * set.reps
  }
  return buckets.map((b) => ({ ...b, volume: Math.round(b.volume) }))
}

/** Auswählbare Zeiträume für die Zusammenfassung im Dashboard, jeweils inklusive der aktuellen Woche. */
export const SUMMARY_RANGES = [
  { weeks: 1, label: 'Woche', period: 'Diese Woche' },
  { weeks: 3, label: '3 Wochen', period: 'Letzte 3 Wochen' },
  { weeks: 4, label: 'Monat', period: 'Letzte 4 Wochen' },
  { weeks: 52, label: 'Jahr', period: 'Letzte 52 Wochen' },
] as const

/** Trainings und Volumen der letzten `count` Wochen zusammengezählt. */
export function sumWeeks(weeks: ReturnType<typeof weeklySummary>, count: number) {
  return weeks.slice(-count).reduce(
    (sum, w) => ({ start: Math.min(sum.start, w.start), sessions: sum.sessions + w.sessions, volume: sum.volume + w.volume }),
    { start: Infinity, sessions: 0, volume: 0 },
  )
}

export interface ExercisePoint {
  sessionId: string
  date: number
  /** bestes geschätztes 1RM der Einheit */
  e1rm: number
  topWeight: number
  /** meiste Wiederholungen in einem Satz */
  reps: number
  /** längste Haltezeit der Einheit, nur bei Übungen auf Zeit */
  seconds?: number
  volume: number
  sets: number
}

/** Verlauf einer Übung, eine Zeile pro Training, älteste zuerst. */
export function exerciseHistory(exerciseId: string, sessions: Session[], sets: SetEntry[], loads: Loads = PLAIN_LOADS): ExercisePoint[] {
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
      e1rm: Math.max(...list.map(loads.e1rm)),
      topWeight: Math.max(...list.map(loads.kg)),
      reps: Math.max(...list.map((s) => s.reps)),
      ...(list.some((s) => s.seconds !== undefined) ? { seconds: Math.max(...list.map((s) => s.seconds ?? 0)) } : {}),
      volume: Math.round(list.reduce((sum, s) => sum + loads.kg(s) * s.reps, 0)),
      sets: list.length,
    }))
    .sort((a, b) => a.date - b.date)
}

export interface PersonalRecord {
  exercise: Exercise
  /** 0, wenn nur Wiederholungen zählen (Körpergewicht unbekannt) */
  e1rm: number
  weightKg: number
  reps: number
  /** Übungen auf Zeit: längste Haltezeit in Sekunden */
  seconds?: number
  date: number
  /** Veränderung des besten 1RM (bei Übungen auf Zeit: der längsten Haltezeit) der letzten 4 Wochen gegenüber den 4 Wochen davor, in Prozent */
  trendPct?: number
}

/** Bestwerte je Übung mit Trend, sortiert nach zuletzt trainiert. */
export function personalRecords(exercises: Exercise[], sessions: Session[], sets: SetEntry[], now = Date.now(), loads: Loads = PLAIN_LOADS) {
  const started = new Map(sessions.filter((s) => !s.deleted).map((s) => [s.id, s.startedAt]))
  const result: (PersonalRecord & { lastDate: number })[] = []
  for (const ex of exercises) {
    const timed = isTimed(ex)
    const score = (s: SetEntry) => (timed ? (s.seconds ?? 0) : loads.score(s))
    // Sätze der jeweils anderen Art (vor dem Umstellen der Übung) sind nicht vergleichbar
    const list = sets.filter(
      (s) => !s.deleted && !s.warmup && s.exerciseId === ex.id && started.has(s.sessionId) && (s.seconds !== undefined) === timed,
    )
    if (!list.length) continue
    const byReps = loads.mode(ex.id) === 'reps' && list.every((s) => s.weightKg === 0)
    const best = list.reduce((a, b) => (score(b) > score(a) ? b : a))
    const window = (from: number, to: number) => {
      const xs = list.filter((s) => started.get(s.sessionId)! >= from && started.get(s.sessionId)! < to)
      // Zählen nur Wiederholungen, ist auch der Trend in Wiederholungen
      return xs.length ? Math.max(...xs.map((s) => (byReps ? s.reps : score(s)))) : undefined
    }
    const recent = window(now - 28 * DAY, now + DAY)
    const before = window(now - 56 * DAY, now - 28 * DAY)
    result.push({
      exercise: ex,
      e1rm: loads.mode(ex.id) === 'reps' ? 0 : loads.e1rm(best),
      weightKg: best.weightKg,
      reps: best.reps,
      ...(timed ? { seconds: best.seconds } : {}),
      date: started.get(best.sessionId)!,
      trendPct: recent && before ? Math.round(((recent - before) / before) * 1000) / 10 : undefined,
      lastDate: Math.max(...list.map((s) => started.get(s.sessionId)!)),
    })
  }
  return result.sort((a, b) => b.lastDate - a.lastDate)
}

/** Arbeitssätze je Muskelgruppe und Woche (für die Heatmap), die letzten `weeks` Wochen. */
export function muscleHeatmap(
  exercises: Exercise[],
  sessions: Session[],
  sets: SetEntry[],
  weeks = 12,
  now = Date.now(),
): { weekStarts: number[]; rows: { group: string; counts: number[]; total: number }[] } {
  const current = weekStart(now)
  const weekStarts = Array.from({ length: weeks }, (_, i) => current - (weeks - 1 - i) * 7 * DAY)
  const started = new Map(sessions.filter((s) => !s.deleted && s.endedAt).map((s) => [s.id, s.startedAt]))
  const groupOf = new Map(exercises.map((e) => [e.id, e.muscleGroup as string]))
  const rows = new Map<string, number[]>()
  for (const s of sets) {
    if (s.deleted || s.warmup) continue
    const t = started.get(s.sessionId)
    const group = groupOf.get(s.exerciseId)
    if (t === undefined || !group) continue
    const i = Math.floor((weekStart(t) - weekStarts[0]) / (7 * DAY) + 0.5)
    if (i < 0 || i >= weeks) continue
    const counts = rows.get(group) ?? Array(weeks).fill(0)
    counts[i]++
    rows.set(group, counts)
  }
  return {
    weekStarts,
    rows: [...rows.entries()]
      .map(([group, counts]) => ({ group, counts, total: counts.reduce((a, b) => a + b, 0) }))
      .sort((a, b) => b.total - a.total),
  }
}
