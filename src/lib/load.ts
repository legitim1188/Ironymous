import type { Exercise, Measurement, SetEntry } from '../db/types'
import { estimateOneRepMax } from './progress'
import { isTimed } from './timed'

/**
 * Bewegte Last bei Körpergewichtsübungen. `SetEntry.weightKg` ist dort nur das Zusatzgewicht;
 * für Volumen und geschätztes 1RM zählt der bewegte Anteil des Körpergewichts mit.
 * Alles bleibt auf dem Gerät, das Körpergewicht geht nicht an den KI-Coach.
 */

/** Anteil des Körpergewichts, der bewegt wird. Undefined = nicht sinnvoll schätzbar (z. B. Crunches), dann zählen Wiederholungen. */
export function bodyShare(ex: Pick<Exercise, 'name' | 'equipment'>): number | undefined {
  if (ex.equipment !== 'Körpergewicht') return undefined
  if (/liegest(ü|ue)tz|push[ -]?up/i.test(ex.name)) return 0.65
  if (/klimmz(ü|u|ue)g|pull[ -]?up|chin[ -]?up|muscle[ -]?up|\bdips?\b/i.test(ex.name)) return 1
  return undefined
}

/** Woran der Fortschritt einer Übung gemessen wird. */
export type ProgressMode = 'e1rm' | 'reps' | 'seconds'
type LoadSet = Pick<SetEntry, 'exerciseId' | 'weightKg' | 'reps' | 'createdAt'>

export interface Loads {
  mode(exerciseId: string): ProgressMode
  /** Bewegtes Gewicht für das Volumen */
  kg(set: LoadSet): number
  /** Geschätztes 1RM (mit Körpergewicht, falls bekannt) */
  e1rm(set: LoadSet): number
  /** Zum Vergleichen von Sätzen: rechnet immer mit demselben Körpergewicht, damit die Waage allein keinen Bestwert erzeugt */
  score(set: LoadSet): number
}

/** Ohne Übungen und Körperwerte: Gewicht wie eingetragen. */
export const PLAIN_LOADS: Loads = {
  mode: () => 'e1rm',
  kg: (s) => s.weightKg,
  e1rm: (s) => estimateOneRepMax(s.weightKg, s.reps),
  score: (s) => estimateOneRepMax(s.weightKg, s.reps),
}

/** Nur zum Vergleichen, wenn kein Körpergewicht eingetragen ist. Wird nie angezeigt. */
const REFERENCE_KG = 75

export function makeLoads(exercises: Exercise[], measurements: Measurement[]): Loads {
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const weights = measurements
    .filter((m) => !m.deleted && m.weightKg !== undefined)
    .map((m) => {
      const [y, mo, d] = m.date.split('-').map(Number)
      return { t: new Date(y, mo - 1, d).getTime(), kg: m.weightKg! }
    })
    .sort((a, b) => a.t - b.t)
  const reference = weights.at(-1)?.kg ?? REFERENCE_KG
  /** Letzte Messung bis zu diesem Zeitpunkt, sonst die erste danach */
  const bodyAt = (t: number) => (weights.findLast((w) => w.t <= t) ?? weights[0])?.kg
  const added = (s: LoadSet) => {
    const ex = byId.get(s.exerciseId)
    const share = ex && bodyShare(ex)
    return share === undefined ? 0 : share * (bodyAt(s.createdAt) ?? 0)
  }
  const kg = (s: LoadSet) => Math.round((s.weightKg + added(s)) * 10) / 10
  return {
    mode(id) {
      const ex = byId.get(id)
      if (!ex) return 'e1rm'
      if (isTimed(ex)) return 'seconds'
      return ex.equipment === 'Körpergewicht' && (bodyShare(ex) === undefined || weights.length === 0) ? 'reps' : 'e1rm'
    },
    kg,
    e1rm: (s) => estimateOneRepMax(kg(s), s.reps),
    score(s) {
      const ex = byId.get(s.exerciseId)
      const base = ex?.equipment === 'Körpergewicht' ? (bodyShare(ex) ?? 0.5) * reference : 0
      return estimateOneRepMax(s.weightKg + base, s.reps)
    },
  }
}
