import type { Measurement, Session, SetEntry } from '../db/types'
import type { Loads } from './load'
import { weekStart, weeklySummary } from './stats'

/** Auswählbare Zeiträume bei den Körperwerten (Verlauf → Körper). */
export const RANGES = [
  { weeks: 4, label: '4 Wochen' },
  { weeks: 13, label: '3 Monate' },
  { weeks: 52, label: '1 Jahr' },
] as const

/** Kalendertag in lokaler Zeit als JJJJ-MM-TT (passend zu <input type="date">). */
export function toDateKey(ms: number): string {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** 12 Uhr mittags lokaler Zeit an diesem Tag, damit der Punkt in der Tagesmitte liegt. */
export function dateKeyToMs(key: string): number {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12).getTime()
}

/** Liest eine Zahl mit Komma oder Punkt. Leer = undefined, unlesbar = NaN. */
export function parseDecimal(text: string): number | undefined {
  const t = text.trim().replace(',', '.')
  if (!t) return undefined
  return /^\d+(\.\d*)?$/.test(t) ? Math.round(Number(t) * 10) / 10 : NaN
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Fettfreie Masse in kg, nur wenn beide Werte am selben Tag gemessen wurden. */
export function leanMass(m: Pick<Measurement, 'weightKg' | 'bodyFatPct'>): number | undefined {
  return m.weightKg === undefined || m.bodyFatPct === undefined ? undefined : round1(m.weightKg * (1 - m.bodyFatPct / 100))
}

export interface BodyPoint {
  /** Zeitpunkt auf der Achse */
  t: number
  weightKg?: number
  bodyFatPct?: number
  leanKg?: number
  /** Training in der Kalenderwoche der Messung */
  weekSessions: number
  weekVolume: number
}

export interface TrainingWeek {
  /** Montag der Woche */
  start: number
  /** Wochenmitte, dort steht der Balken */
  t: number
  sessions: number
  volume: number
  /** Durchschnittsgewicht der Messungen in dieser Woche */
  avgWeightKg?: number
}

/** Körperwerte und Training auf derselben Zeitachse, die letzten `weeks` Wochen inklusive der aktuellen. */
export function bodyTimeline(measurements: Measurement[], sessions: Session[], sets: SetEntry[], weeks: number, now = Date.now(), loads?: Loads) {
  const summary = weeklySummary(sessions, sets, weeks, now, loads)
  const from = summary[0].start
  const last = new Date(summary[weeks - 1].start)
  const to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 7).getTime()
  // Über das Datum zuordnen: Bei der Zeitumstellung sind Wochen nicht genau 7 × 24 Stunden lang
  const weekIndex = (t: number) => Math.round((weekStart(t) - from) / (7 * 86_400_000))

  const points: BodyPoint[] = measurements
    .filter((m) => !m.deleted)
    .map((m) => ({ m, t: dateKeyToMs(m.date) }))
    .filter(({ t }) => t >= from && t < to)
    .sort((a, b) => a.t - b.t)
    .map(({ m, t }) => {
      const week = summary[weekIndex(t)]
      return {
        t,
        weightKg: m.weightKg,
        bodyFatPct: m.bodyFatPct,
        leanKg: leanMass(m),
        weekSessions: week?.sessions ?? 0,
        weekVolume: week?.volume ?? 0,
      }
    })

  const training: TrainingWeek[] = summary.map((w, i) => {
    const weights = points.filter((p) => p.weightKg !== undefined && weekIndex(p.t) === i).map((p) => p.weightKg!)
    return {
      ...w,
      t: w.start + 3.5 * 86_400_000,
      ...(weights.length ? { avgWeightKg: round1(weights.reduce((a, b) => a + b, 0) / weights.length) } : {}),
    }
  })
  return { from, to, points, training }
}

/** Letzter Wert und Veränderung gegenüber dem ersten Wert im Zeitraum. */
export function change(points: BodyPoint[], key: 'weightKg' | 'bodyFatPct' | 'leanKg'): { value: number; delta?: number } | undefined {
  const values = points.map((p) => p[key]).filter((v) => v !== undefined)
  if (values.length === 0) return undefined
  const value = values[values.length - 1]
  return { value, ...(values.length > 1 ? { delta: round1(value - values[0]) } : {}) }
}
