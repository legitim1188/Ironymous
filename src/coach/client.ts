import { db as defaultDb, type IronymousDB } from '../db/db'
import { addPlanDay, addPlanExercise, createPlan, getPlanDays, setPlanScheme, updatePlanExercise } from '../db/repo'
import { newId } from '../db/db'
import type { Equipment, MuscleGroup, Plan, PlanExercise } from '../db/types'
import { buildSummary } from '../lib/coach'
import { isTimed } from '../lib/timed'
import { DEFAULTS_37, is37 } from '../lib/method37'
import { deriveVault } from '../sync/crypto'
import { loadConfig } from '../sync/sync'

export const COACH_URL = '/api/coach.php'
const CHAT_KEY = 'ironymous.coach.chat'

export interface Proposal {
  exercise: string
  sets: number
  repMin: number
  repMax: number
  /** Übungen auf Zeit: Haltezeit in Sekunden, sonst 0 oder leer */
  secMin?: number
  secMax?: number
  targetWeightKg: number
  reason: string
  /** Satzschema: 3-7 = 3/7-Methode (sets zählt dann Serien), sonst normale Sätze */
  scheme?: 'normal' | '3-7'
  /** Name des Trainingstags, für den der Vorschlag gilt (kann leer sein) */
  day?: string
  /** Name eines eigenen, neuen Plans für diesen Vorschlag (leer = bestehender Plan) */
  plan?: string
  /** Für neue Übungen, die es im Katalog noch nicht gibt */
  muscleGroup?: string
  equipment?: string
  applied?: boolean
  /** Wo der Vorschlag übernommen wurde */
  appliedTo?: string
}

/** Eine Stelle im Plan, auf die ein Vorschlag passt. */
export interface ProposalTarget {
  /** Bestehende Planübung, oder bei einer neuen Übung der Tag, an dem sie angelegt wird (`neu:<planDayId>`) */
  planExerciseId: string
  /** z. B. „PPL · Push“ */
  label: string
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  proposals?: Proposal[]
  /** Woher die Frage kam, z. B. „Training · Bankdrücken“ (nur Anzeige) */
  topic?: string
  /** Anonymer Kontext zur Frage (laufendes Training, geöffneter Plan); geht mit an den Coach */
  context?: string
  /** Plan, auf den Vorschläge zu dieser Frage beschränkt sind (sonst alle aktiven Pläne) */
  planId?: string
}

/** Text, der für eine Nachricht an den Coach geht: Kontext vor der eigentlichen Frage. */
export function wireContent(m: ChatMessage): string {
  return m.role === 'user' && m.context ? `[Kontext: ${m.context}]\n\n${m.content}` : m.content
}

export interface CoachReply {
  reply: string
  proposals: Proposal[]
  budget?: { usedUsd: number; limitUsd: number }
}

export function loadChat(): ChatMessage[] {
  try {
    return JSON.parse(localStorage.getItem(CHAT_KEY) ?? '[]') as ChatMessage[]
  } catch {
    return []
  }
}

export function saveChat(messages: ChatMessage[]) {
  localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-40)))
}

/** Liest alle Daten und baut die anonyme Zusammenfassung. */
export async function currentSummary(db: IronymousDB = defaultDb): Promise<string> {
  const [exercises, sessions, sets, plans, planDays, planExercises] = await Promise.all([
    db.exercises.toArray(),
    db.sessions.toArray(),
    db.sets.toArray(),
    db.plans.toArray(),
    db.planDays.toArray(),
    db.planExercises.toArray(),
  ])
  return buildSummary({ exercises, sessions, sets, plans, planDays, planExercises })
}

/** Fragt den Coach. Wirft einen Fehler mit verständlicher Meldung. */
export async function askCoach(history: ChatMessage[], fetchImpl: typeof fetch = fetch): Promise<CoachReply> {
  const cfg = loadConfig()
  if (!cfg) throw new Error('Der Coach nutzt die Sync-Kennung. Richte zuerst unter „Daten“ den Sync ein.')
  const { id, token } = await deriveVault(cfg.code)
  const summary = await currentSummary()
  const res = await fetchImpl(COACH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      id,
      token,
      summary,
      messages: history.map((m) => ({ role: m.role, content: wireContent(m) })),
    }),
  })
  const json = (await res.json().catch(() => ({}))) as Partial<CoachReply> & { error?: string }
  if (!res.ok) throw new Error(json.error ?? `Coach-Fehler ${res.status}`)
  return { reply: json.reply ?? '', proposals: json.proposals ?? [], budget: json.budget }
}

/** Planübungen, deren Übungsname zum Vorschlag passt: im Plan planId (auch inaktiv), sonst in allen aktiven Plänen. */
export async function findPlanMatches(
  exerciseName: string,
  db: IronymousDB = defaultDb,
  planId?: string,
): Promise<PlanExercise[]> {
  const name = exerciseName.trim().toLocaleLowerCase('de')
  const exercises = (await db.exercises.toArray()).filter((e) => !e.deleted && e.name.toLocaleLowerCase('de') === name)
  if (exercises.length === 0) return []
  const activePlans = new Set(
    (await db.plans.toArray()).filter((p) => !p.deleted && (planId ? p.id === planId : p.active)).map((p) => p.id),
  )
  const days = new Set((await db.planDays.toArray()).filter((d) => !d.deleted && activePlans.has(d.planId)).map((d) => d.id))
  const ids = new Set(exercises.map((e) => e.id))
  return (await db.planExercises.toArray()).filter((pe) => !pe.deleted && ids.has(pe.exerciseId) && days.has(pe.planDayId))
}

/**
 * Stellen in aktiven Plänen (oder nur im Plan planId), auf die der Vorschlag passt. Nennt der Coach einen
 * Trainingstag, der passt, bleiben nur die Stellen an diesem Tag übrig.
 */
export async function proposalTargets(
  p: Pick<Proposal, 'exercise' | 'day'>,
  db: IronymousDB = defaultDb,
  planId?: string,
): Promise<ProposalTarget[]> {
  const matches = await findPlanMatches(p.exercise, db, planId)
  const days = new Map((await db.planDays.toArray()).map((d) => [d.id, d]))
  const plans = new Map((await db.plans.toArray()).map((x) => [x.id, x.name]))
  const all = matches.map((pe) => {
    const d = days.get(pe.planDayId)
    return { pe, dayName: d?.name ?? '', label: `${plans.get(d?.planId ?? '') ?? 'Plan'} · ${d?.name ?? 'Tag'}` }
  })
  const wanted = p.day?.trim().toLocaleLowerCase('de')
  const sameDay = wanted ? all.filter((x) => x.dayName.toLocaleLowerCase('de') === wanted) : []
  return (sameDay.length > 0 ? sameDay : all).map((x) => ({ planExerciseId: x.pe.id, label: x.label }))
}

const MUSCLES: MuscleGroup[] = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Gesäß', 'Waden', 'Bauch']
const EQUIPMENT: Equipment[] = ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Sonstiges']
const NEW = 'neu:'
const lower = (s?: string) => (s ?? '').trim().toLocaleLowerCase('de')

const MAX_SECONDS = 900

/**
 * Werte eines Vorschlags, auf sinnvolle Grenzen gebracht. Ob Zeit oder Wiederholungen gelten,
 * entscheidet die Übung; passt die Angabe nicht dazu, bleibt die Spanne im Plan, wie sie ist.
 */
function values(p: Proposal, timed: boolean) {
  const sets = Math.min(10, Math.max(1, Math.round(p.sets)))
  const targetWeightKg = p.targetWeightKg > 0 ? Math.round(p.targetWeightKg * 4) / 4 : undefined
  if (timed) {
    if (!p.secMax || p.secMax <= 0) return { sets, targetWeightKg }
    const secMin = Math.min(MAX_SECONDS, Math.max(5, Math.round(p.secMin || p.secMax)))
    return { sets, secMin, secMax: Math.min(MAX_SECONDS, Math.max(secMin, Math.round(p.secMax))), targetWeightKg }
  }
  if (!(p.repMax > 0)) return { sets, targetWeightKg }
  const repMin = Math.min(50, Math.max(1, Math.round(p.repMin)))
  const repMax = Math.min(50, Math.max(repMin, Math.round(p.repMax)))
  return { sets, repMin, repMax, targetWeightKg }
}

/**
 * Wohin eine Übung, die noch nicht im Plan steht, neu kommt: der vom Coach genannte Tag
 * (wird angelegt, falls es ihn nicht gibt), sonst der einzige Tag des Plans.
 * Ohne planId nur, wenn genau ein Plan aktiv ist. Bei mehreren Tagen ohne Angabe: Auswahl.
 */
async function newTargets(p: Proposal, db: IronymousDB, planId?: string): Promise<ProposalTarget[] | 'create-day'> {
  const plans = (await db.plans.toArray()).filter((x) => !x.deleted && (planId ? x.id === planId : x.active))
  if (plans.length !== 1) return []
  const plan = plans[0]
  const days = await getPlanDays(plan.id, db)
  const label = (dayName: string) => `${plan.name} · ${dayName} (neu)`
  const wanted = lower(p.day)
  const same = wanted ? days.find((d) => lower(d.name) === wanted) : undefined
  if (same) return [{ planExerciseId: NEW + same.id, label: label(same.name) }]
  if (wanted || days.length === 0) return 'create-day'
  return days.map((d) => ({ planExerciseId: NEW + d.id, label: label(d.name) }))
}

/** Plan mit diesem Namen (nicht gelöscht) oder neu angelegt. */
async function planByName(name: string, db: IronymousDB): Promise<Plan> {
  const found = (await db.plans.toArray()).find((x) => !x.deleted && lower(x.name) === lower(name))
  return found ?? (await createPlan(name.trim(), db))
}

/** Übung aus dem Katalog (gleicher Name) oder neu als eigene Übung anlegen. */
async function catalogExercise(p: Proposal, db: IronymousDB): Promise<string> {
  const found = (await db.exercises.toArray()).find((e) => !e.deleted && lower(e.name) === lower(p.exercise))
  if (found) return found.id
  const id = newId()
  await db.exercises.add({
    id,
    name: p.exercise.trim(),
    muscleGroup: MUSCLES.find((m) => m === p.muscleGroup) ?? 'Brust',
    equipment: EQUIPMENT.find((e) => e === p.equipment) ?? 'Sonstiges',
    custom: 1,
    ...(p.secMax && p.secMax > 0 ? { timed: 1 as const } : {}),
    deleted: 0,
    updatedAt: Date.now(),
  })
  return id
}

/** Schreibt Werte und Satzschema eines Vorschlags in eine Planübung. Ein Top-Set bleibt dabei erhalten. */
async function writeValues(p: Proposal, planExerciseId: string, db: IronymousDB) {
  const pe = await db.planExercises.get(planExerciseId)
  const timed = isTimed(pe && (await db.exercises.get(pe.exerciseId)))
  const v = values(p, timed)
  // 3/7 gibt es nur mit Wiederholungen
  if (p.scheme === '3-7' && !timed) {
    await setPlanScheme(planExerciseId, '3-7', db)
    await updatePlanExercise(planExerciseId, { sets: v.sets, repMin: DEFAULTS_37.repMin, repMax: DEFAULTS_37.repMax, targetWeightKg: v.targetWeightKg }, db)
    return
  }
  if (is37(pe)) await setPlanScheme(planExerciseId, 'gerade', db)
  await updatePlanExercise(planExerciseId, v, db)
}

/** Legt die Übung am Tag an (Werte aus dem Vorschlag). */
async function addToDay(p: Proposal, planDayId: string, db: IronymousDB): Promise<PlanExercise> {
  const exerciseId = await catalogExercise(p, db)
  const pe = await addPlanExercise({ planDayId, exerciseId, sets: values(p, false).sets }, db)
  await writeValues(p, pe.id, db)
  return pe
}

/**
 * Übernimmt einen Vorschlag in genau eine Planübung. Steht die Übung noch nicht im Plan,
 * wird sie neu angelegt (bei Bedarf samt Trainingstag). Passt er auf mehrere Stellen
 * und ist keine gewählt, wird nichts geändert und die Auswahl zurückgegeben.
 */
export async function applyProposal(
  p: Proposal,
  planExerciseId?: string,
  db: IronymousDB = defaultDb,
  planId?: string,
): Promise<{ applied: ProposalTarget | null; choices: ProposalTarget[] }> {
  if (!p.exercise?.trim()) return { applied: null, choices: [] }
  // Eigener Plan gewünscht: Plan mit diesem Namen nehmen oder anlegen, alles Weitere passiert dort
  if (p.plan?.trim()) planId = (await planByName(p.plan, db)).id
  let choices = await proposalTargets(p, db, planId)
  if (choices.length === 0) {
    const fresh = await newTargets(p, db, planId)
    if (fresh === 'create-day') {
      const plan = planId ? await db.plans.get(planId) : (await db.plans.toArray()).find((x) => !x.deleted && x.active)
      if (!plan) return { applied: null, choices: [] }
      const day = await addPlanDay(plan.id, p.day?.trim() || 'Tag A', db)
      const pe = await addToDay(p, day.id, db)
      return { applied: { planExerciseId: pe.id, label: `${plan.name} · ${day.name} (neu)` }, choices: [] }
    }
    choices = fresh
  }
  const target = planExerciseId ? choices.find((c) => c.planExerciseId === planExerciseId) : choices.length === 1 ? choices[0] : undefined
  if (!target) return { applied: null, choices }
  if (target.planExerciseId.startsWith(NEW)) {
    const pe = await addToDay(p, target.planExerciseId.slice(NEW.length), db)
    return { applied: { planExerciseId: pe.id, label: target.label }, choices }
  }
  await writeValues(p, target.planExerciseId, db)
  return { applied: target, choices }
}
