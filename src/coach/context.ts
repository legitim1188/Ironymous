import { db as defaultDb, type IronymousDB } from '../db/db'
import type { ExerciseTarget, Plan, SetEntry } from '../db/types'
import { blockWeek, describeTarget } from '../lib/plan'
import { compactSet, isTimed } from '../lib/timed'
import { format37 } from '../lib/method37'

/**
 * Anonymer Kontext für Fragen, die aus dem Training oder aus einem Plan heraus gestellt werden.
 * Wie die Zusammenfassung: nur Übungen, Gewichte, Wiederholungen und Plannamen, keine IDs.
 */

/** Der Server kürzt Nachrichten auf 4000 Zeichen; Kontext plus Frage müssen hineinpassen. */
export const MAX_CONTEXT_CHARS = 2500

const clip = (text: string) => (text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS - 1)}…` : text)

const planInfo = (plan: Plan) => {
  const block = blockWeek(plan)
  return `Ziel: ${plan.goal}${block ? `, Woche ${block.week} von ${block.of} im Block${block.deload ? ' (Deload-Woche)' : ''}` : ''}`
}

const setsText = (sets: SetEntry[]) => {
  const work = sets.filter((s) => !s.warmup).sort((a, b) => a.setNumber - b.setNumber)
  const mini = work.filter((s) => s.scheme === '3-7')
  return [
    ...work.filter((s) => s.scheme !== '3-7').map(compactSet),
    ...(mini.length > 0 ? [`3/7: ${format37(mini)}`] : []),
  ].join(', ')
}

/** Laufendes Training: Tag, geplante Soll-Werte und die heute schon eingetragenen Sätze. */
export async function sessionContext(
  sessionId: string,
  focusExerciseId?: string,
  db: IronymousDB = defaultDb,
): Promise<string> {
  const session = await db.sessions.get(sessionId)
  if (!session) return ''
  const day = session.planDayId ? await db.planDays.get(session.planDayId) : undefined
  const plan = day ? await db.plans.get(day.planId) : undefined
  // Sollwerte aus der Kopie im Training; nur ältere Trainings ohne Kopie lesen den Plan
  const targets: ExerciseTarget[] =
    session.targets ??
    (day
      ? (await db.planExercises.where('planDayId').equals(day.id).toArray()).filter((pe) => !pe.deleted).sort((a, b) => a.order - b.order)
      : [])
  const sets = (await db.sets.where('sessionId').equals(sessionId).toArray()).filter((s) => !s.deleted)
  const ids = [...new Set([...session.exerciseIds, ...targets.map((t) => t.exerciseId)])]
  const exercises = new Map((await db.exercises.bulkGet(ids)).filter((e) => !!e).map((e) => [e.id, e]))
  const minutes = Math.max(0, Math.round((Date.now() - session.startedAt) / 60_000))

  const head = day
    ? `Ich bin gerade mitten im Training, Tag „${day.name}“${plan ? ` aus Plan „${plan.name}“ (${planInfo(plan)})` : ''}, seit ${minutes} Minuten.${session.deload ? ' Dieses Training ist ein Deload.' : ''}`
    : `Ich bin gerade mitten in einem freien Training (ohne Plan), seit ${minutes} Minuten.`
  const lines = ids.map((id) => {
    const t = targets.find((x) => x.exerciseId === id)
    const done = setsText(sets.filter((s) => s.exerciseId === id))
    return `${exercises.get(id)?.name ?? '?'}${t ? ` (Soll ${describeTarget(t, isTimed(exercises.get(id)))})` : ''}: ${done || 'noch kein Satz'}`
  })
  const focus = focusExerciseId ? exercises.get(focusExerciseId)?.name : undefined
  return clip(
    [
      head,
      lines.length ? `Heute bisher (Gewicht×Wdh., RIR in Klammern, s = Sekunden): ${lines.join('; ')}.` : 'Noch keine Übung eingetragen.',
      focus ? `Meine Frage bezieht sich auf die Übung „${focus}“.` : '',
      'Antworte kurz, ich stehe im Gym.',
    ]
      .filter(Boolean)
      .join(' '),
  )
}

/** Geöffneter Plan: alle Tage mit Übungen und Soll-Werten (auch wenn der Plan nicht aktiv ist). */
export async function planContext(planId: string, focusDayId?: string, db: IronymousDB = defaultDb): Promise<string> {
  const plan = await db.plans.get(planId)
  if (!plan) return ''
  const days = (await db.planDays.where('planId').equals(planId).toArray()).filter((d) => !d.deleted).sort((a, b) => a.order - b.order)
  const pes = (await db.planExercises.where('planDayId').anyOf(days.map((d) => d.id)).toArray()).filter((pe) => !pe.deleted)
  const exercises = new Map((await db.exercises.toArray()).map((e) => [e.id, e]))
  const dayLines = days.map((d) => {
    const items = pes
      .filter((pe) => pe.planDayId === d.id)
      .sort((a, b) => a.order - b.order)
      .map((pe) => `${exercises.get(pe.exerciseId)?.name ?? '?'} ${describeTarget(pe, isTimed(exercises.get(pe.exerciseId)))}`)
    return `${d.name}: ${items.join('; ') || '(leer)'}`
  })
  const focus = focusDayId ? days.find((d) => d.id === focusDayId) : undefined
  return clip(
    [
      `Ich bearbeite gerade meinen Plan „${plan.name}“ (${planInfo(plan)}, ${days.length} ${days.length === 1 ? 'Tag' : 'Tage'}${plan.active ? '' : ', inaktiv'}).`,
      dayLines.length ? `Inhalt: ${dayLines.join(' | ')}.` : 'Der Plan hat noch keine Tage.',
      focus ? `Meine Frage bezieht sich auf den Tag „${focus.name}“.` : '',
      'Vorschläge gelten nur für diesen Plan, außer ich möchte ausdrücklich einen neuen Plan.',
    ]
      .filter(Boolean)
      .join(' '),
  )
}
