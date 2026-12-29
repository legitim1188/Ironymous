import type { Exercise, ExerciseTarget, SetEntry } from '../db/types'

/**
 * Aufwärmsätze je Übung, abhängig davon, was in diesem Training schon belastet wurde.
 * Die Rampe endet bei Grundübungen nah am Arbeitsgewicht (Ribeiro 2020: nur 40 % schnitt am schlechtesten ab),
 * für schon belastete Muskeln fällt sie kürzer aus oder weg (Iversen 2021).
 * Die Punktegrenzen und Wiederholungen sind Erfahrungswerte, keine Studienwerte.
 */

export type Region =
  | 'Brust'
  | 'Rücken'
  | 'Schultern'
  | 'Bizeps'
  | 'Trizeps'
  | 'Oberschenkel vorn'
  | 'Oberschenkel hinten'
  | 'Gesäß'
  | 'Waden'
  | 'Bauch'

export type WarmupExercise = Pick<Exercise, 'id' | 'name' | 'muscleGroup' | 'equipment'>

interface Profile {
  main: Region
  /** Muskeln, die mitarbeiten */
  helps: Region[]
  /** Mehrgelenkübung */
  compound: boolean
}

const p = (main: Region, helps: Region[] = [], compound = false): Profile => ({ main, helps, compound })

/** Beteiligte Muskeln. Am Namen erkannt, damit auch selbst oder vom Coach angelegte Übungen passen. */
export function profile(ex: Pick<Exercise, 'name' | 'muscleGroup'>): Profile {
  const n = ex.name.toLowerCase()
  if (/kreuzheben|deadlift/.test(n)) return p('Oberschenkel hinten', ['Rücken', 'Gesäß'], true)
  switch (ex.muscleGroup) {
    case 'Beine':
      if (/beinbeuger|curl/.test(n)) return p('Oberschenkel hinten')
      if (/beinstrecker|a[bd]duktor/.test(n)) return p('Oberschenkel vorn')
      return p('Oberschenkel vorn', ['Gesäß', 'Oberschenkel hinten'], true)
    case 'Gesäß':
      return /thrust|bridge|brücke/.test(n) ? p('Gesäß', ['Oberschenkel hinten'], true) : p('Gesäß')
    case 'Brust':
      return /flieg|fly|butterfly|cross/.test(n) ? p('Brust', ['Schultern']) : p('Brust', ['Trizeps', 'Schultern'], true)
    case 'Rücken':
      return /strecker|hyperext/.test(n) ? p('Rücken', ['Oberschenkel hinten', 'Gesäß']) : p('Rücken', ['Bizeps', 'Schultern'], true)
    case 'Schultern':
      return /drücken|presse|press\b/.test(n) ? p('Schultern', ['Trizeps'], true) : p('Schultern')
    case 'Trizeps':
      return /bankdrücken|dips/.test(n) ? p('Trizeps', ['Brust', 'Schultern'], true) : p('Trizeps')
    default:
      return p(ex.muscleGroup)
  }
}

/** kalt: noch nicht belastet, angewärmt: ab 1 Punkt, warm: ab 3 Punkten */
export type Heat = 'kalt' | 'angewärmt' | 'warm'

/** Ein Teilsatz der 3/7-Methode; fünf davon sind eine Serie und zählen wie ein Satz */
const MINI_SET = 0.2

export interface Warmup {
  main: Region
  heat: Heat
  /** Namen der Übungen, die den Hauptmuskel schon belastet haben */
  by: string[]
  sets: { weightKg: number; reps: number }[]
}

export function warmupFor(input: {
  exercise: WarmupExercise
  target?: Pick<ExerciseTarget, 'repMin' | 'scheme'>
  /** Arbeitsgewicht von heute */
  workKg: number
  /** Alle Sätze dieses Trainings */
  sessionSets: Pick<SetEntry, 'exerciseId' | 'warmup' | 'scheme'>[]
  exercises: WarmupExercise[]
  /** Kleinster Gewichtsschritt */
  stepKg: number
  barKg: number
}): Warmup {
  const { exercise, target, workKg, sessionSets, exercises, stepKg, barKg } = input
  const { main, compound } = profile(exercise)

  let points = 0
  const by = new Set<string>()
  for (const s of sessionSets) {
    if (s.exerciseId === exercise.id) continue
    const other = exercises.find((x) => x.id === s.exerciseId)
    if (!other) continue
    const o = profile(other)
    const share = o.main === main ? 1 : o.helps.includes(main) ? 0.5 : 0
    if (share === 0) continue
    points += share * (s.warmup ? 0.5 : s.scheme === '3-7' ? MINI_SET : 1)
    by.add(other.name)
  }
  points = Math.round(points * 100) / 100
  const heat: Heat = points >= 3 ? 'warm' : points >= 1 ? 'angewärmt' : 'kalt'

  // Bei 3/7 sind drei Wiederholungen nur der erste Teilsatz, das Gewicht ist mittelschwer
  const heavy = compound && target?.scheme !== '3-7' && ((target?.repMin ?? 8) <= 5 || target?.scheme === 'topset')
  // Prozent vom Arbeitsgewicht und Wiederholungen
  const ramp = heavy ? [[40, 8], [60, 5], [80, 3]] : compound ? [[50, 8], [75, 4]] : [[60, 10]]
  const count = heat === 'kalt' ? ramp.length : heat === 'angewärmt' ? ramp.length - 1 : heavy ? 1 : 0

  const sets: Warmup['sets'] = []
  if (exercise.equipment !== 'Körpergewicht') {
    // Von der leeren Stange aus in Schritten, damit die Sätze auch mit einer krummen Stange steckbar sind
    const base = exercise.equipment === 'Langhantel' ? barKg : 0
    const lightest = base || stepKg
    for (const [percent, reps] of ramp.slice(ramp.length - count)) {
      const weightKg = Math.max(lightest, base + Math.floor(((workKg * percent) / 100 - base) / stepKg + 1e-9) * stepKg)
      // Bei leichten Übungen lohnt sich kein Satz knapp unter dem Arbeitsgewicht
      if (weightKg <= workKg * 0.9 && weightKg !== sets.at(-1)?.weightKg) sets.push({ weightKg, reps })
    }
  }
  return { main, heat, by: [...by], sets }
}
