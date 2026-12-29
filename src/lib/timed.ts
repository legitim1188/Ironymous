import type { Exercise, ExerciseTarget, SetEntry } from '../db/types'

/**
 * Übungen auf Zeit (z. B. Plank): statt Wiederholungen zählt die Haltezeit in Sekunden.
 * Ob eine Übung auf Zeit läuft, steht an der Übung selbst (`Exercise.timed`).
 */

/** Halteübungen, die ohne eigene Einstellung auf Zeit laufen. Am Namen erkannt, damit auch selbst oder vom Coach angelegte dabei sind. */
const HOLD_NAMES = /plank|unterarmstütz|seitstütz|wandsitz|wall[ -]?sit|dead[ -]?hang|hollow[ -](body[ -])?hold/i
/** Dynamische Varianten mit Wiederholungen, z. B. „Plank Jacks“ */
const DYNAMIC_NAMES = /jack|row|rudern|tap|push|up\b|\bto\b/i

export const isHoldName = (name: string) => HOLD_NAMES.test(name) && !DYNAMIC_NAMES.test(name)

export const DEFAULT_SECONDS = { min: 30, max: 60 }

export function isTimed(ex?: Pick<Exercise, 'timed'> & { name?: string }): boolean {
  if (!ex) return false
  return ex.timed === undefined ? isHoldName(ex.name ?? '') : ex.timed === 1
}

/** Zielzeit in Sekunden, mit Standardwerten für Pläne, in denen noch keine steht. */
export function secondsRange(t?: Pick<ExerciseTarget, 'secMin' | 'secMax'>): { min: number; max: number } {
  const min = t?.secMin ?? Math.min(DEFAULT_SECONDS.min, t?.secMax ?? DEFAULT_SECONDS.min)
  return { min, max: Math.max(min, t?.secMax ?? DEFAULT_SECONDS.max) }
}

/** „45 s“, ab einer Minute „1:30 min“. */
export function formatSeconds(seconds: number): string {
  const s = Math.round(seconds)
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`
}

/** Ein Satz als Text: „60 kg × 8“, „45 s“ oder mit Zusatzgewicht „10 kg × 45 s“. */
export function formatSet(s: Pick<SetEntry, 'weightKg' | 'reps' | 'seconds'>): string {
  const kg = `${s.weightKg.toLocaleString('de-DE')} kg`
  // Körpergewicht ohne Zusatzgewicht: nur die Wiederholungen
  if (s.seconds === undefined) return s.weightKg > 0 ? `${kg} × ${s.reps}` : `${s.reps} Wdh.`
  return s.weightKg > 0 ? `${kg} × ${formatSeconds(s.seconds)}` : formatSeconds(s.seconds)
}

/** RIR als Text: „2 in Reserve“ */
export const formatReserve = (rir: number) => `${rir}${rir >= 4 ? '+' : ''} in Reserve`

/** Kompakte Form für den KI-Coach: „60×8(2)“ oder „45s“ bzw. „10×45s“. */
export function compactSet(s: Pick<SetEntry, 'weightKg' | 'reps' | 'seconds' | 'rir'>): string {
  const kg = s.weightKg.toLocaleString('de-DE')
  if (s.seconds !== undefined) return s.weightKg > 0 ? `${kg}×${s.seconds}s` : `${s.seconds}s`
  return `${kg}×${s.reps}${s.rir !== undefined ? `(${s.rir})` : ''}`
}

/** Sätze kurz: gleiche Sätze als „3 × 60 kg × 8“, sonst einzeln */
export function compactSets(list: Pick<SetEntry, 'weightKg' | 'reps' | 'seconds'>[]) {
  const texts = list.map(formatSet)
  return texts.length > 1 && texts.every((t) => t === texts[0]) ? `${texts.length} × ${texts[0]}` : texts.join(' · ')
}
