import type { ExerciseTarget, SetEntry } from '../db/types'
import { estimateOneRepMax } from './progress'

/**
 * 3/7-Methode: eine Serie besteht aus fünf Teilsätzen mit 3, 4, 5, 6 und 7 Wiederholungen,
 * gleichem Gewicht (etwa 70 % des 1RM) und nur 15 s Pause dazwischen. Üblich sind zwei Serien
 * mit 150 s Pause. Protokoll und Steigerungsregel nach Stragier et al. 2019.
 */
export const REPS_37 = [3, 4, 5, 6, 7]
export const MINI_REST_SECONDS = 15
export const INTENSITY_37 = 0.7

/** Sollwerte beim Umstellen auf 3/7. `sets` zählt hier Serien, `restSeconds` ist die Pause zwischen den Serien. */
export const DEFAULTS_37 = { scheme: '3-7', sets: 2, repMin: 3, repMax: 7, restSeconds: 150 } as const satisfies Partial<ExerciseTarget>

export const is37 = (t?: Pick<ExerciseTarget, 'scheme'>) => t?.scheme === '3-7'

/** Wiederholungen des Teilsatzes mit diesem Index (0 = erster Teilsatz des Trainings). */
export const repsAt = (index: number) => REPS_37[index % REPS_37.length]

/** Pause nach dem Teilsatz mit diesem Index: kurz innerhalb der Serie, lang danach. */
export const restAfter = (index: number, roundRest: number) => (index % REPS_37.length === REPS_37.length - 1 ? roundRest : MINI_REST_SECONDS)

/** Alle Serien mit gleichem Gewicht und vollen Wiederholungen geschafft? */
export function completed37(sets: Pick<SetEntry, 'weightKg' | 'reps'>[], rounds: number): boolean {
  const need = rounds * REPS_37.length
  return sets.length >= need && sets.slice(0, need).every((s, i) => s.weightKg === sets[0].weightKg && s.reps >= repsAt(i))
}

/** Startgewicht: 70 % des besten geschätzten 1RM, abgerundet auf die Steigerung. */
export function startWeight37(sets: Pick<SetEntry, 'weightKg' | 'reps'>[], step: number): number {
  const best = Math.max(0, ...sets.map((s) => estimateOneRepMax(s.weightKg, s.reps)))
  return step > 0 ? Math.floor((best * INTENSITY_37) / step) * step : 0
}

/** Teilsätze kompakt, je Serie und Gewicht zusammengefasst: „40 kg × 3-4-5-6-7 · 40 kg × 3-4-5-6-6“. */
export function format37(sets: Pick<SetEntry, 'weightKg' | 'reps'>[]): string {
  const parts: { kg: number; reps: number[] }[] = []
  sets.forEach((s, i) => {
    const last = parts.at(-1)
    if (last && i % REPS_37.length !== 0 && last.kg === s.weightKg) last.reps.push(s.reps)
    else parts.push({ kg: s.weightKg, reps: [s.reps] })
  })
  return parts.map((p) => `${p.kg.toLocaleString('de-DE')} kg × ${p.reps.join('-')}`).join(' · ')
}
