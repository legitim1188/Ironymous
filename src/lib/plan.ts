import { DEFAULTS_37, is37, MINI_REST_SECONDS, REPS_37 } from './method37'
import type { ExerciseTarget, Plan, PlanDay, PlanExercise, PlanGoal, Session } from '../db/types'
import { supersetPairs } from './superset'
import { secondsRange } from './timed'

const WEEK = 7 * 86_400_000

/** Standardwerte für neue Übungen je nach Ziel des Plans. */
export const GOAL_DEFAULTS: Record<PlanGoal, Pick<ExerciseTarget, 'sets' | 'repMin' | 'repMax' | 'restSeconds' | 'rirTarget'>> = {
  Kraft: { sets: 5, repMin: 3, repMax: 5, restSeconds: 180, rirTarget: 2 },
  Muskelaufbau: { sets: 4, repMin: 8, repMax: 12, restSeconds: 120, rirTarget: 2 },
  Allgemein: { sets: 3, repMin: 8, repMax: 12, restSeconds: 90, rirTarget: 3 },
}

export const GOAL_HINT: Record<PlanGoal, string> = {
  Kraft: '5 × 3–5 Wdh., 3 min Pause',
  Muskelaufbau: '4 × 8–12 Wdh., 2 min Pause',
  Allgemein: '3 × 8–12 Wdh., 90 s Pause',
}

export interface BlockWeek {
  week: number
  of: number
  deload: boolean
}

/** Aktuelle Woche im Trainingsblock. Der Block wiederholt sich, die letzte Woche ist Deload. */
export function blockWeek(plan: Pick<Plan, 'blockWeeks' | 'blockStartedAt'>, now = Date.now()): BlockWeek | undefined {
  const of = plan.blockWeeks ?? 0
  if (of < 2 || !plan.blockStartedAt) return undefined
  const elapsed = Math.max(0, Math.floor((now - plan.blockStartedAt) / WEEK))
  const week = (elapsed % of) + 1
  return { week, of, deload: week === of }
}

/**
 * Der Trainingstag, der als Nächstes dran ist: der Tag nach dem zuletzt
 * trainierten Tag dieses Plans (in der Reihenfolge des Plans, danach wieder von vorn).
 */
export function nextDay(days: PlanDay[], sessions: Pick<Session, 'planDayId' | 'startedAt' | 'endedAt' | 'deleted'>[]): PlanDay | undefined {
  const ordered = days.filter((d) => !d.deleted).sort((a, b) => a.order - b.order)
  if (ordered.length === 0) return undefined
  const ids = new Set(ordered.map((d) => d.id))
  const last = sessions
    .filter((s) => !s.deleted && s.endedAt && s.planDayId && ids.has(s.planDayId))
    .sort((a, b) => b.startedAt - a.startedAt)[0]
  if (!last) return ordered[0]
  const i = ordered.findIndex((d) => d.id === last.planDayId)
  return ordered[(i + 1) % ordered.length]
}

/** Kopie der Sollwerte eines Plantags für ein Training. Jede Übung kommt nur einmal vor. */
export function snapshotTargets(items: PlanExercise[], deload = false): ExerciseTarget[] {
  const seen = new Set<string>()
  const out: ExerciseTarget[] = []
  for (const pe of [...items].filter((x) => !x.deleted).sort((a, b) => a.order - b.order)) {
    if (seen.has(pe.exerciseId)) continue
    seen.add(pe.exerciseId)
    const t: ExerciseTarget = {
      exerciseId: pe.exerciseId,
      sets: deload ? Math.max(1, Math.ceil(pe.sets / 2)) : pe.sets,
      repMin: pe.repMin,
      repMax: pe.repMax,
      restSeconds: pe.restSeconds,
    }
    if (pe.targetWeightKg !== undefined) t.targetWeightKg = pe.targetWeightKg
    if (pe.scheme) t.scheme = pe.scheme
    if (pe.backoffPercent !== undefined) t.backoffPercent = pe.backoffPercent
    if (pe.rirTarget !== undefined) t.rirTarget = pe.rirTarget
    if (pe.secMin !== undefined) t.secMin = pe.secMin
    if (pe.secMax !== undefined) t.secMax = pe.secMax
    if (pe.superset) t.superset = pe.superset
    out.push(t)
  }
  // Nur vollständige Paare übernehmen
  const paired = new Set(supersetPairs(out).flat())
  for (const t of out) if (!paired.has(t.exerciseId)) delete t.superset
  return out
}

/**
 * Überträgt Sollwerte auf eine andere Übung (Tausch im Training). Das Zielgewicht entfällt, weil es nur
 * zur alten Übung passt. Wechselt die Übung auf Zeit oder zurück, entfallen auch die unpassenden Vorgaben.
 */
export function transferTarget(t: ExerciseTarget, exerciseId: string, timed: boolean): ExerciseTarget {
  const out: ExerciseTarget = { ...t, exerciseId }
  delete out.targetWeightKg
  if (timed) {
    if (is37(t)) Object.assign(out, GOAL_DEFAULTS.Allgemein, { sets: Math.min(t.sets, DEFAULTS_37.sets) })
    delete out.scheme
    delete out.backoffPercent
    delete out.rirTarget
  } else {
    delete out.secMin
    delete out.secMax
  }
  return out
}

/** Gewicht der Back-off-Sätze: Top-Set minus Prozent, gerundet auf die Steigerung. */
export function backoffWeight(topKg: number, percent = 10, step = 2.5): number {
  if (topKg <= 0) return 0
  const s = step > 0 ? step : 1.25
  return Math.max(0, Math.round((topKg * (1 - percent / 100)) / s) * s)
}

/** Kurzer Text der Sollwerte, z. B. „1 Top-Set + 2 × 8–12 (−10 %), 2 in Reserve“ oder bei Übungen auf Zeit „3 × 30–60 s“. */
export function describeTarget(
  t: Pick<ExerciseTarget, 'sets' | 'repMin' | 'repMax' | 'scheme' | 'backoffPercent' | 'rirTarget' | 'targetWeightKg' | 'secMin' | 'secMax'>,
  timed = false,
): string {
  if (timed) {
    const { min, max } = secondsRange(t)
    const kg = t.targetWeightKg ? `, Ziel ${t.targetWeightKg.toLocaleString('de-DE')} kg` : ''
    return `${t.sets} × ${min === max ? min : `${min}–${max}`} s${kg}`
  }
  const reps = t.repMin === t.repMax ? `${t.repMin}` : `${t.repMin}–${t.repMax}`
  let text = is37(t)
    ? `3/7-Methode, ${t.sets} ${t.sets === 1 ? 'Serie' : 'Serien'} mit ${REPS_37.join('-')} Wdh. (${MINI_REST_SECONDS} s Pause dazwischen)`
    : t.scheme === 'topset'
      ? `1 Top-Set${t.sets > 1 ? ` + ${t.sets - 1} Back-off (−${t.backoffPercent ?? 10} %)` : ''}, ${reps} Wdh.`
      : `${t.sets} × ${reps} Wdh.`
  if (t.targetWeightKg) text += `, Ziel ${t.targetWeightKg.toLocaleString('de-DE')} kg`
  if (t.rirTarget !== undefined) text += `, ${t.rirTarget} in Reserve`
  return text
}

/** Grobe Dauer in Minuten, auf 5 gerundet: je Satz die Ausführung (3 s pro Wdh. oder die Haltezeit) plus Pause. */
export function estimateMinutes(targets: ExerciseTarget[], isTimedTarget: (t: ExerciseTarget) => boolean = () => false): number {
  // Im Supersatz gibt es nur nach der zweiten Übung Pause
  const noRest = new Set(supersetPairs(targets).map(([first]) => first))
  const seconds = targets.reduce((sum, t) => {
    const work = isTimedTarget(t)
      ? secondsRange(t).max
      : is37(t)
        ? REPS_37.reduce((n, r) => n + r * 3, 0) + (REPS_37.length - 1) * MINI_REST_SECONDS
        : t.repMax * 3
    return sum + t.sets * (work + (noRest.has(t.exerciseId) ? 0 : t.restSeconds))
  }, 0)
  return Math.max(5, Math.round(seconds / 300) * 5)
}

/** Montag 0 Uhr (Ortszeit) der Woche, in der `ms` liegt. Blöcke beginnen am Wochenanfang. */
export function mondayOf(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}
