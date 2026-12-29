import { increment, type CoachData } from './coach'
import { PLAIN_LOADS, type Loads } from './load'
import { is37 } from './method37'
import { blockWeek } from './plan'
import { weekStart } from './stats'
import { isTimed } from './timed'
import type { Exercise, MuscleGroup, PlanExercise, PlanGoal, Session, SetEntry } from '../db/types'

/**
 * Plan-Check: schlägt von selbst Änderungen am Trainingsplan vor (nicht nur am Gewicht des nächsten Trainings).
 * Läuft komplett auf dem Gerät, ohne KI. Deload-Trainings zählen nicht mit.
 */
export type ReviewKind = 'swap' | 'skip' | 'sets' | 'stagnation' | 'volume' | 'weight'

export interface ReviewItem {
  /** Stabil je Vorschlag, damit „Nicht jetzt“ ihn wiedererkennt */
  id: string
  kind: ReviewKind
  planId: string
  planDayId: string
  planExerciseId: string
  title: string
  reason: string
  /** Neue Sollwerte */
  changes?: Partial<Pick<PlanExercise, 'sets' | 'repMin' | 'repMax' | 'targetWeightKg'>>
  /** Übung dauerhaft durch diese ersetzen */
  swapTo?: string
  /** Übung aus dem Plan nehmen */
  remove?: true
}

const WEEK = 7 * 86_400_000
/** So viele Trainings in Folge müssen ein Muster zeigen */
const PATTERN = 3
const STAGNATION = 5
/** Arbeitssätze pro Woche und Muskelgruppe je Ziel. Bei „Kraft“ zählt das Gewicht mehr als die Satzzahl. */
const WEEKLY_SETS: Partial<Record<PlanGoal, { min: number; max: number }>> = {
  Muskelaufbau: { min: 10, max: 20 },
  Allgemein: { min: 6, max: 20 },
}
/** Kleine Muskeln arbeiten bei den großen Übungen mit, ihre direkten Sätze sagen allein wenig aus */
const BIG_GROUPS: MuscleGroup[] = ['Brust', 'Rücken', 'Schultern', 'Beine']
const fmt = (n: number) => n.toLocaleString('de-DE')

export function reviewPlans(data: CoachData, now = Date.now(), loads: Loads = PLAIN_LOADS): ReviewItem[] {
  const exercises = new Map(data.exercises.filter((e) => !e.deleted).map((e) => [e.id, e]))
  const sessions = data.sessions.filter((s) => !s.deleted && s.endedAt && !s.deload).sort((a, b) => a.startedAt - b.startedAt)
  const known = new Set(sessions.map((s) => s.id))
  const bySession = new Map<string, SetEntry[]>()
  for (const s of data.sets) {
    if (!s.deleted && !s.warmup && known.has(s.sessionId)) bySession.set(s.sessionId, [...(bySession.get(s.sessionId) ?? []), s])
  }
  const setsOf = (s: Session, exerciseId: string) => (bySession.get(s.id) ?? []).filter((x) => x.exerciseId === exerciseId)

  const out: ReviewItem[] = []
  for (const plan of data.plans.filter((p) => !p.deleted && p.active)) {
    const days = data.planDays.filter((d) => !d.deleted && d.planId === plan.id).sort((a, b) => a.order - b.order)
    const planned = days.flatMap((d) => data.planExercises.filter((pe) => !pe.deleted && pe.planDayId === d.id).sort((a, b) => a.order - b.order))
    for (const day of days) {
      const mine = planned.filter((pe) => pe.planDayId === day.id)
      const recent = sessions.filter((s) => s.planDayId === day.id && s.targets).slice(-PATTERN)
      for (const pe of mine) {
        const ex = exercises.get(pe.exerciseId)
        if (!ex) continue
        const item = checkExercise(pe, ex, mine, recent)
        if (item) out.push({ ...item, id: `${item.kind}:${pe.id}`, planId: plan.id, planDayId: day.id, planExerciseId: pe.id })
      }
    }
    const v = checkVolume(plan.goal, planned)
    if (v && !blockWeek(plan, now)?.deload && !out.some((x) => x.planExerciseId === v.pe.id)) {
      out.push({ ...v.item, id: `volume:${v.pe.id}`, planId: plan.id, planDayId: v.pe.planDayId, planExerciseId: v.pe.id })
    }
  }
  const order: ReviewKind[] = ['swap', 'skip', 'sets', 'stagnation', 'volume', 'weight']
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))

  type Check = Pick<ReviewItem, 'kind' | 'title' | 'reason' | 'changes' | 'swapTo' | 'remove'>

  function checkExercise(pe: PlanExercise, ex: Exercise, dayItems: PlanExercise[], recent: Session[]): Check | undefined {
    const name = ex.name
    if (recent.length === PATTERN) {
      // Dreimal gegen dieselbe Übung getauscht
      const swaps = recent.map((s) => s.targets!.find((t) => t.replaces === pe.exerciseId && setsOf(s, t.exerciseId).length > 0)?.exerciseId)
      const to = swaps[0] && swaps.every((x) => x === swaps[0]) ? exercises.get(swaps[0]) : undefined
      if (to && recent.every((s) => setsOf(s, pe.exerciseId).length === 0) && !dayItems.some((x) => x.exerciseId === to.id)) {
        return { kind: 'swap', title: `${name} dauerhaft durch ${to.name} ersetzen`, reason: `Du hast die Übung die letzten ${PATTERN} Male getauscht.`, swapTo: to.id }
      }
      const own = recent.map((s) => s.targets!.find((t) => t.exerciseId === pe.exerciseId))
      const done = recent.map((s) => setsOf(s, pe.exerciseId).length)
      if (own.every(Boolean) && done.every((n) => n === 0)) {
        return { kind: 'skip', title: `${name} aus dem Plan nehmen`, reason: `Du hast die Übung die letzten ${PATTERN} Male ausgelassen.`, remove: true }
      }
      const most = Math.max(...done)
      if (!is37(pe) && own.every((t) => t && t.sets >= pe.sets) && done.every((n) => n > 0 && n < pe.sets)) {
        return {
          kind: 'sets',
          title: `${name}: ${most} statt ${pe.sets} Sätze`,
          reason: `In den letzten ${PATTERN} Trainings hast du nie alle ${pe.sets} Sätze gemacht.`,
          changes: { sets: most },
        }
      }
    }

    if (isTimed(ex) || is37(pe)) return undefined
    const history = sessions.map((s) => ({ at: s.startedAt, sets: setsOf(s, pe.exerciseId).filter((x) => x.scheme !== '3-7') })).filter((h) => h.sets.length > 0)

    // Seit mehreren Trainings kein besserer Satz: anderer Wiederholungsbereich setzt einen neuen Reiz
    const last = history.slice(-STAGNATION)
    if (last.length === STAGNATION && pe.updatedAt < last[0].at) {
      const best = last.map((h) => Math.max(...h.sets.map(loads.score)))
      if (best[0] > 0 && Math.max(...best.slice(1)) <= best[0]) {
        const shift = pe.repMin >= 6 ? -2 : 3
        const changes = { repMin: pe.repMin + shift, repMax: pe.repMax + shift }
        return {
          kind: 'stagnation',
          title: `${name}: ${changes.repMin}–${changes.repMax} statt ${pe.repMin}–${pe.repMax} Wdh.`,
          reason: `Seit ${STAGNATION} Trainings kein besserer Satz. ${shift < 0 ? 'Schwerer mit weniger' : 'Leichter mit mehr'} Wiederholungen bringt Abwechslung.`,
          changes,
        }
      }
    }

    // Zielgewicht im Plan ist überholt
    const lastTwo = history.slice(-2)
    if (pe.targetWeightKg && lastTwo.length === 2) {
      const top = Math.min(...lastTwo.map((h) => Math.max(...h.sets.map((s) => s.weightKg))))
      if (top >= pe.targetWeightKg + (increment(ex.equipment, ex.muscleGroup) || 2.5)) {
        return {
          kind: 'weight',
          title: `${name}: Zielgewicht ${fmt(top)} statt ${fmt(pe.targetWeightKg)} kg`,
          reason: 'So schwer trainierst du inzwischen.',
          changes: { targetWeightKg: top },
        }
      }
    }
    return undefined
  }

  /** Sätze pro Woche und Muskelgruppe in den letzten vier vollen Wochen. Höchstens ein Vorschlag je Plan. */
  function checkVolume(goal: PlanGoal, planned: PlanExercise[]): { pe: PlanExercise; item: Check } | undefined {
    const limits = WEEKLY_SETS[goal]
    if (!limits) return undefined
    const current = weekStart(now)
    const deloadWeeks = new Set(data.sessions.filter((s) => !s.deleted && s.deload).map((s) => weekStart(s.startedAt)))
    const weeks = [...new Set(sessions.map((s) => weekStart(s.startedAt)))].filter(
      (w) => w < current && w >= weekStart(current - 4 * WEEK + 12 * 3_600_000) && !deloadWeeks.has(w),
    )
    if (weeks.length < 3) return undefined
    for (const group of BIG_GROUPS) {
      const candidates = planned.filter((pe) => exercises.get(pe.exerciseId)?.muscleGroup === group)
      // Nach einer Änderung erst drei Wochen abwarten
      if (candidates.length === 0 || candidates.some((pe) => pe.updatedAt > now - 3 * WEEK)) continue
      const usable = candidates.filter((pe) => !is37(pe) && !isTimed(exercises.get(pe.exerciseId)))
      if (usable.length === 0) continue
      const count = sessions
        .filter((s) => weeks.includes(weekStart(s.startedAt)))
        .reduce((n, s) => n + (bySession.get(s.id) ?? []).filter((x) => exercises.get(x.exerciseId)?.muscleGroup === group).length, 0)
      const avg = Math.round(count / weeks.length)
      const sorted = [...usable].sort((a, b) => a.sets - b.sets)
      const pe = avg < limits.min ? sorted[0] : sorted.at(-1)!
      const sets = avg < limits.min ? pe.sets + 1 : pe.sets - 1
      if ((avg >= limits.min && avg <= limits.max) || sets > 5 || sets < 2) continue
      return {
        pe,
        item: {
          kind: 'volume',
          title: `${exercises.get(pe.exerciseId)!.name}: ${sets} statt ${pe.sets} Sätze`,
          reason: `${group}: zuletzt etwa ${avg} Sätze pro Woche. Für „${goal}“ sind ${limits.min} bis ${limits.max} ein guter Richtwert.`,
          changes: { sets },
        },
      }
    }
    return undefined
  }
}

// ---------- „Nicht jetzt“ ----------

const KEY = 'ironymous.review.dismissed'
const HIDE_MS = 4 * WEEK

export function loadDismissed(now = Date.now()): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>
    return Object.fromEntries(Object.entries(all).filter(([, t]) => now - t < HIDE_MS))
  } catch {
    return {}
  }
}

/** Blendet einen Vorschlag auf diesem Gerät vier Wochen lang aus. */
export function dismissReview(id: string, now = Date.now()): Record<string, number> {
  const next = { ...loadDismissed(now), [id]: now }
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}
