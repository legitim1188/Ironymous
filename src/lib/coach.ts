import { bodyShare } from './load'
import { blockWeek, describeTarget } from './plan'
import { compactSet, formatSeconds, isTimed, secondsRange } from './timed'
import { completed37, format37, is37, REPS_37, startWeight37 } from './method37'
import type { Equipment, Exercise, ExerciseTarget, MuscleGroup, Plan, PlanDay, PlanExercise, Session, SetEntry } from '../db/types'

/**
 * Regel-Coach (läuft komplett auf dem Gerät).
 * Doppelte Progression: erst Wiederholungen bis zum oberen Ende der Spanne steigern,
 * dann das Gewicht erhöhen und wieder am unteren Ende anfangen.
 * Nach drei Trainings ohne Fortschritt schlägt er einen Deload um etwa 10 % vor.
 */

export type SuggestionKind = 'start' | 'steigern' | 'wiederholungen' | 'halten' | 'deload'

export interface Suggestion {
  kind: SuggestionKind
  weightKg: number
  reps: number
  /** Nur bei Übungen auf Zeit: Haltezeit statt Wiederholungen */
  seconds?: number
  text: string
}

export type Target = Pick<ExerciseTarget, 'sets' | 'repMin' | 'repMax' | 'targetWeightKg' | 'scheme' | 'rirTarget' | 'secMin' | 'secMax'>

const ISOLATION: MuscleGroup[] = ['Bizeps', 'Trizeps', 'Waden', 'Bauch']

/** Sinnvolle Gewichtssteigerung für eine Übung. */
export function increment(equipment?: Equipment, muscleGroup?: MuscleGroup): number {
  if (equipment === 'Körpergewicht') return 0
  if (equipment === 'Kurzhantel') return 2
  if (equipment === 'Kabelzug' || (muscleGroup && ISOLATION.includes(muscleGroup))) return 1.25
  return 2.5
}

/** Schritt beim Zusatzgewicht für Körpergewichtsübungen (Gürtel, Weste) */
export const EXTRA_STEP = 2.5

const roundTo = (value: number, step: number) => Math.round(value / step) * step
const fmt = (n: number) => n.toLocaleString('de-DE')

const working = (sets: SetEntry[]) => sets.filter((s) => !s.warmup && s.reps > 0)

function topWeight(sets: SetEntry[]): number {
  return sets.reduce((m, s) => Math.max(m, s.weightKg), 0)
}

/**
 * Mehr Wiederholungen als früher: insgesamt oder in denselben Sätzen.
 * Wer nur weniger Sätze macht, in diesen aber stärker ist, stagniert nicht.
 */
function moreReps(before: SetEntry[], after: SetEntry[]): boolean {
  const sum = (sets: SetEntry[]) => sets.reduce((n, s) => n + s.reps, 0)
  const same = Math.min(before.length, after.length)
  return sum(after) > sum(before) || sum(after.slice(0, same)) > sum(before.slice(0, same))
}

/** Schritt, um den die Haltezeit steigt */
const SECONDS_STEP = 5

/**
 * Übungen auf Zeit: erst die Haltezeit bis zum oberen Ende der Spanne steigern, dann das Gewicht.
 * Ohne Zusatzgewicht geht es danach mit längerer Zeit weiter.
 */
function suggestTimed(
  history: SetEntry[][],
  target: Target | undefined,
  exercise: Pick<Exercise, 'equipment' | 'muscleGroup'>,
  opts: { deload?: boolean },
): Suggestion {
  const { min, max } = secondsRange(target)
  const last = history.map((g) => g.filter((s) => !s.warmup && (s.seconds ?? 0) > 0)).filter((g) => g.length > 0).at(-1)
  const make = (kind: SuggestionKind, weightKg: number, seconds: number, note: string): Suggestion => ({
    kind,
    weightKg,
    reps: 0,
    seconds,
    text: `${weightKg > 0 ? `${fmt(weightKg)} kg × ` : ''}${formatSeconds(seconds)}${note}`,
  })
  if (!last) return make('start', target?.targetWeightKg ?? 0, min, ' zum Start, sauber halten')

  const top = topWeight(last)
  if (opts.deload) return make('deload', top, min, ': leichtere Woche, weniger Sätze und locker bleiben')

  const atTop = last.filter((s) => s.weightKg === top)
  const held = Math.min(...atTop.map((s) => s.seconds!))
  if (held >= max && atTop.length >= (target?.sets ?? atTop.length)) {
    if (top > 0) {
      const w = top + (increment(exercise.equipment, exercise.muscleGroup) || 2.5)
      return make('steigern', w, min, `: alle Sätze mit ${formatSeconds(max)} geschafft`)
    }
    return make('steigern', 0, held + SECONDS_STEP, ': Ziel geschafft, länger halten oder Zusatzgewicht nehmen')
  }
  if (held >= max) return make('halten', top, max, ' in jedem geplanten Satz')
  return make('wiederholungen', top, Math.min(max, held + SECONDS_STEP), ' in jedem Satz: etwas länger als letztes Mal')
}

/**
 * Vorschlag für das nächste Training einer Übung.
 * @param history Arbeitssätze der letzten Trainings, älteste zuerst (ein Array pro Training)
 */
export function suggestNext(
  history: SetEntry[][],
  target?: Target,
  exercise?: Pick<Exercise, 'equipment' | 'muscleGroup'> & Partial<Pick<Exercise, 'name' | 'timed'>>,
  opts: { deload?: boolean } = {},
): Suggestion {
  if (exercise && isTimed(exercise)) return suggestTimed(history, target, exercise, opts)
  if (is37(target)) return suggest37(history, target!, exercise, opts)
  const repMin = target?.repMin ?? 8
  const repMax = target?.repMax ?? 12
  const sessions = history.map((s) => working(s).filter((x) => x.scheme !== '3-7')).filter((s) => s.length > 0)
  const last = sessions.at(-1)

  if (!last) {
    const w = target?.targetWeightKg ?? 0
    return {
      kind: 'start',
      weightKg: w,
      reps: repMin,
      text: w > 0 ? `Start mit ${fmt(w)} kg × ${repMin}` : `Starte leicht und finde dein Gewicht für ${repMin}–${repMax} Wdh.`,
    }
  }

  const top = topWeight(last)
  // Mit Zusatzgewicht wird auch eine Körpergewichtsübung über das Gewicht gesteigert
  const inc = increment(exercise?.equipment, exercise?.muscleGroup) || (top > 0 ? EXTRA_STEP : 0)

  // Deload-Woche: weniger Gewicht, halbe Sätze, Progression pausiert
  if (opts.deload) {
    const w = inc === 0 ? top : Math.max(inc, roundTo(top * 0.9, inc))
    return {
      kind: 'deload',
      weightKg: w,
      reps: repMin,
      text: `Leichtere Woche: ${inc === 0 ? '' : `${fmt(w)} kg × `}${repMin}, weniger Sätze und locker bleiben`,
    }
  }

  // Beim Top-Set zählt nur der schwerste Satz, die Back-off-Sätze sind bewusst leichter
  const atTop = last.filter((s) => s.weightKg === top)
  const neededSets = target?.scheme === 'topset' ? 1 : (target?.sets ?? atTop.length)
  const minReps = Math.min(...atTop.map((s) => s.reps))
  const rirs = atTop.map((s) => s.rir).filter((r): r is number => r !== undefined)
  // Deutlich mehr Reserve als geplant: doppelte Steigerung
  const easy = rirs.length > 0 && Math.min(...rirs) >= (target?.rirTarget ?? 1) + 2

  // Körpergewicht: nur Wiederholungen steigern
  if (inc === 0) {
    const reps = Math.max(minReps + 1, repMin)
    if (atTop.length >= neededSets && minReps >= repMax) {
      const extra = exercise && bodyShare({ name: exercise.name ?? '', equipment: exercise.equipment }) !== undefined
      return {
        kind: 'steigern',
        weightKg: 0,
        reps,
        text: `Alle Sätze mit ${repMax}+ Wdh. geschafft: ${extra ? `nimm ${fmt(EXTRA_STEP)} kg Zusatzgewicht × ${repMin}` : 'nimm eine schwerere Variante'} oder mach ${reps} Wdh.`,
      }
    }
    return { kind: 'wiederholungen', weightKg: top, reps, text: `${reps} Wdh. pro Satz anpeilen` }
  }

  // Alle Sätze am oberen Ende geschafft: Gewicht hoch
  if (atTop.length >= neededSets && minReps >= repMax) {
    const step = easy ? inc * 2 : inc
    const w = top + step
    return {
      kind: 'steigern',
      weightKg: w,
      reps: repMin,
      text: `${fmt(w)} kg × ${repMin}: alle Sätze mit ${repMax}+ Wdh. geschafft${easy ? ', noch viel Reserve' : ''}`,
    }
  }

  // Stagnation: drei Trainings mit gleichem Gewicht und ohne mehr Wiederholungen
  const recent = sessions.slice(-3)
  if (recent.length === 3) {
    const tops = recent.map(topWeight)
    const sameWeight = tops.every((t) => t === tops[0])
    if (sameWeight && !moreReps(recent[0].filter((s) => s.weightKg === tops[0]), recent[2].filter((s) => s.weightKg === tops[0]))) {
      const w = Math.max(inc, roundTo(top * 0.9, inc))
      return {
        kind: 'deload',
        weightKg: w,
        reps: repMax,
        text: `Heute leichter, ${fmt(w)} kg × ${repMax}: seit 3 Trainings kein Fortschritt`,
      }
    }
  }

  // Unter der Spanne und am Limit: Gewicht halten
  if (minReps < repMin) {
    return { kind: 'halten', weightKg: top, reps: repMin, text: `${fmt(top)} kg halten, Ziel ${repMin} Wdh. in jedem Satz` }
  }

  const reps = Math.min(repMax, minReps + 1)
  return {
    kind: 'wiederholungen',
    weightKg: top,
    reps,
    text: `${fmt(top)} kg × ${reps}: eine Wiederholung mehr als letztes Mal`,
  }
}

/**
 * Vorschlag für die 3/7-Methode. Die Wiederholungen stehen fest, gesteigert wird nur das Gewicht:
 * sobald alle Serien in zwei Trainings nacheinander mit demselben Gewicht voll geschafft sind.
 */
function suggest37(
  history: SetEntry[][],
  target: Target,
  exercise?: Pick<Exercise, 'equipment' | 'muscleGroup'>,
  opts: { deload?: boolean } = {},
): Suggestion {
  const reps = REPS_37[0]
  const inc = increment(exercise?.equipment, exercise?.muscleGroup)
  const sessions = history.map((s) => working(s).filter((x) => x.scheme === '3-7')).filter((s) => s.length > 0)
  const last = sessions.at(-1)

  if (!last) {
    if (target.targetWeightKg) return { kind: 'start', weightKg: target.targetWeightKg, reps, text: `Start mit ${fmt(target.targetWeightKg)} kg` }
    const w = startWeight37(working(history.flat()), inc)
    return {
      kind: 'start',
      weightKg: w,
      reps,
      text:
        w > 0
          ? `Start mit ${fmt(w)} kg, etwa 70 % deines geschätzten Maximums`
          : 'Starte mit einem Gewicht, das du sonst 10–12 Mal schaffst',
    }
  }

  const top = topWeight(last)
  const lighter = Math.max(inc, roundTo(top * 0.9, inc || 1))
  if (opts.deload) {
    const w = inc === 0 ? top : lighter
    return { kind: 'deload', weightKg: w, reps, text: `Leichtere Woche: ${inc === 0 ? '' : `${fmt(w)} kg, `}weniger Serien und locker bleiben` }
  }

  const done = (s?: SetEntry[]) => !!s && s[0].weightKg === top && completed37(s, target.sets)
  if (done(last)) {
    if (!done(sessions.at(-2))) {
      return { kind: 'halten', weightKg: top, reps, text: `${inc === 0 ? 'Alles' : `${fmt(top)} kg`} voll geschafft. Noch einmal so, dann wird gesteigert` }
    }
    if (inc === 0) return { kind: 'steigern', weightKg: top, reps, text: 'Zweimal voll geschafft: Zusatzgewicht oder schwerere Variante nehmen' }
    return { kind: 'steigern', weightKg: top + inc, reps, text: `${fmt(top + inc)} kg: zweimal nacheinander alle Serien voll geschafft` }
  }

  const recent = sessions.slice(-3)
  if (inc > 0 && recent.length === 3 && recent.every((s) => topWeight(s) === top) && !moreReps(recent[0], recent[2])) {
    return { kind: 'deload', weightKg: lighter, reps, text: `Heute leichter, ${fmt(lighter)} kg: seit 3 Trainings kein Fortschritt` }
  }
  return { kind: 'halten', weightKg: top, reps, text: `${inc === 0 ? '' : `${fmt(top)} kg halten, `}Ziel: ${REPS_37.join('-')} in jeder Serie voll schaffen` }
}

/** Gruppiert Sätze einer Übung nach Training, älteste zuerst, höchstens `limit` Trainings. */
export function groupBySession(sets: SetEntry[], limit = 5): SetEntry[][] {
  const bySession = new Map<string, SetEntry[]>()
  for (const s of [...sets].sort((a, b) => a.createdAt - b.createdAt)) {
    const list = bySession.get(s.sessionId) ?? []
    list.push(s)
    bySession.set(s.sessionId, list)
  }
  return [...bySession.values()].slice(-limit)
}

// ---------- Anonyme Zusammenfassung für den KI-Coach ----------

export interface CoachData {
  exercises: Exercise[]
  sessions: Session[]
  sets: SetEntry[]
  plans: Plan[]
  planDays: PlanDay[]
  planExercises: PlanExercise[]
}

/**
 * Sollwerte je Übung aus aktiven, nicht gelöschten Plänen, mit der Angabe, ob gerade Deload-Woche ist.
 * Steht eine Übung an mehreren Tagen, zählt die zuerst gefundene Stelle.
 */
export function activeTargets(data: Pick<CoachData, 'plans' | 'planDays' | 'planExercises'>, now = Date.now()) {
  const plans = new Map(data.plans.filter((p) => !p.deleted && p.active).map((p) => [p.id, p]))
  const days = new Map(data.planDays.filter((d) => !d.deleted && plans.has(d.planId)).map((d) => [d.id, plans.get(d.planId)!]))
  const out = new Map<string, { target: PlanExercise; deload: boolean }>()
  for (const pe of data.planExercises) {
    const plan = days.get(pe.planDayId)
    if (pe.deleted || !plan || out.has(pe.exerciseId)) continue
    out.set(pe.exerciseId, { target: pe, deload: blockWeek(plan, now)?.deload ?? false })
  }
  return out
}

/** Vorschlag fürs nächste Training, nach denselben Regeln wie im Training: Deload-Trainings zählen nicht. */
export function nextSuggestion(exercise: Exercise, data: Pick<CoachData, 'sessions' | 'sets'>, planned?: { target: PlanExercise; deload: boolean }): Suggestion {
  const done = new Set(data.sessions.filter((s) => !s.deleted && s.endedAt && s.deload !== 1).map((s) => s.id))
  const sets = data.sets.filter((s) => !s.deleted && !s.warmup && s.exerciseId === exercise.id && done.has(s.sessionId))
  return suggestNext(groupBySession(sets, 8), planned?.target, exercise, { deload: planned?.deload })
}

const day = (ms: number) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })

/**
 * Baut eine kompakte Text-Zusammenfassung ohne IDs, Namen oder Konten.
 * Enthält nur Übungen, Gewichte, Wiederholungen, Daten und den Plan.
 */
export function buildSummary(data: CoachData, now = Date.now(), weeks = 8): string {
  const alive = <T extends { deleted: 0 | 1 }>(rows: T[]) => rows.filter((r) => !r.deleted)
  const exById = new Map(alive(data.exercises).map((e) => [e.id, e]))
  const since = now - weeks * 7 * 86_400_000
  const sessions = alive(data.sessions).filter((s) => s.endedAt && s.startedAt >= since)
  const sessionIds = new Set(sessions.map((s) => s.id))
  const sets = alive(data.sets).filter((s) => sessionIds.has(s.sessionId) && !s.warmup)
  const lines: string[] = []

  lines.push(`Heute: ${day(now)}. Trainings in den letzten ${weeks} Wochen: ${sessions.length}.`)

  // Plan
  const plans = alive(data.plans).filter((p) => p.active)
  const days = alive(data.planDays)
  const pes = alive(data.planExercises)
  const activeDayIds = new Set(days.filter((d) => plans.some((p) => p.id === d.planId)).map((d) => d.id))
  const activePes = pes.filter((pe) => activeDayIds.has(pe.planDayId))
  for (const plan of plans) {
    const bw = blockWeek(plan, now)
    const block = bw ? `, Woche ${bw.week} von ${bw.of}${bw.deload ? ' (Deload-Woche)' : ''}` : ''
    lines.push('', `Plan "${plan.name}" (Ziel: ${plan.goal}${block}):`)
    for (const d of days.filter((x) => x.planId === plan.id).sort((a, b) => a.order - b.order)) {
      const items = pes
        .filter((pe) => pe.planDayId === d.id)
        .sort((a, b) => a.order - b.order)
        .map((pe) => {
          const ex = exById.get(pe.exerciseId)
          const partner = pe.superset && pes.find((x) => x.id !== pe.id && x.planDayId === d.id && x.superset === pe.superset)
          return `${ex?.name ?? '?'} ${describeTarget(pe, isTimed(ex))}${partner ? ` (Supersatz mit ${exById.get(partner.exerciseId)?.name ?? '?'})` : ''}`
        })
      lines.push(`- ${d.name}: ${items.join('; ') || '(leer)'}`)
    }
  }

  // Verlauf je Übung
  const byExercise = new Map<string, SetEntry[]>()
  for (const s of sets) byExercise.set(s.exerciseId, [...(byExercise.get(s.exerciseId) ?? []), s])
  const sessionStart = new Map(sessions.map((s) => [s.id, s.startedAt]))
  const deloadIds = new Set(sessions.filter((s) => s.deload === 1).map((s) => s.id))
  const ordered = [...byExercise.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 30)

  if (ordered.length > 0) lines.push('', 'Verlauf (Gewicht×Wdh., RIR in Klammern; Übungen auf Zeit in Sekunden), Regel-Coach-Vorschlag:')
  for (const [exerciseId, exSets] of ordered) {
    const ex = exById.get(exerciseId)
    if (!ex) continue
    const groups = groupBySession(exSets, 8)
    const parts = groups.slice(-5).map((g) => {
      const date = day(sessionStart.get(g[0].sessionId) ?? g[0].createdAt)
      const ordered = g.sort((a, b) => a.setNumber - b.setNumber)
      const mini = ordered.filter((s) => s.scheme === '3-7')
      const setsText = [
        ...ordered.filter((s) => s.scheme !== '3-7').map(compactSet),
        ...(mini.length > 0 ? [`3/7: ${format37(mini)}`] : []),
      ].join(', ')
      return `${date}${deloadIds.has(g[0].sessionId) ? ' (Deload)' : ''}: ${setsText}`
    })
    const pe = activePes.find((p) => p.exerciseId === exerciseId)
    const sug = suggestNext(
      groups.filter((g) => !deloadIds.has(g[0].sessionId)),
      pe,
      ex,
    )
    lines.push(`- ${ex.name} [${ex.muscleGroup}, ${ex.equipment}${isTimed(ex) ? ', auf Zeit' : ''}]: ${parts.join(' | ')} → ${sug.text}`)
  }
  // Katalog, damit der Coach neue Übungen mit vorhandenen Namen vorschlägt
  const byGroup = new Map<string, string[]>()
  for (const ex of exById.values()) byGroup.set(ex.muscleGroup, [...(byGroup.get(ex.muscleGroup) ?? []), ex.name])
  if (byGroup.size > 0) {
    lines.push('', 'Übungskatalog (für neue Übungen diese Namen verwenden):')
    for (const [group, names] of byGroup) lines.push(`- ${group}: ${names.sort((a, b) => a.localeCompare(b, 'de')).join(', ')}`)
  }
  const timed = [...exById.values()].filter(isTimed).map((e) => e.name)
  if (timed.length > 0) lines.push(`Davon auf Zeit (Sekunden statt Wdh.): ${timed.join(', ')}`)
  return lines.join('\n')
}
