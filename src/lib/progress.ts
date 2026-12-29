import type { SetEntry } from '../db/types'

/** Geschätztes Ein-Wiederholungs-Maximum nach Epley: Gewicht × (1 + Wdh / 30). */
export function estimateOneRepMax(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0
  if (reps === 1) return weightKg
  return round1(weightKg * (1 + reps / 30))
}

/** Trainingsvolumen (Gewicht × Wdh), Aufwärmsätze zählen nicht. */
export function volume<T extends Pick<SetEntry, 'weightKg' | 'reps' | 'warmup'>>(sets: T[], kg: (s: T) => number = (s) => s.weightKg): number {
  return round1(sets.filter((s) => !s.warmup).reduce((sum, s) => sum + kg(s) * s.reps, 0))
}

/** Bester Satz nach geschätztem 1RM. */
export function bestSet<T extends Pick<SetEntry, 'weightKg' | 'reps' | 'warmup'>>(sets: T[]): T | undefined {
  return sets
    .filter((s) => !s.warmup)
    .reduce<T | undefined>(
      (best, s) =>
        !best || estimateOneRepMax(s.weightKg, s.reps) > estimateOneRepMax(best.weightKg, best.reps) ? s : best,
      undefined,
    )
}

const round1 = (n: number) => Math.round(n * 10) / 10
