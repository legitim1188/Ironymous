import { db as defaultDb, type IronymousDB } from '../db/db'
import { updatePlanExercise } from '../db/repo'
import type { PlanExercise } from '../db/types'
import { buildSummary } from '../lib/coach'
import { deriveVault } from '../sync/crypto'
import { loadConfig } from '../sync/sync'

export const COACH_URL = '/api/coach.php'
const CHAT_KEY = 'ironymous.coach.chat'

export interface Proposal {
  exercise: string
  sets: number
  repMin: number
  repMax: number
  targetWeightKg: number
  reason: string
  /** Name des Trainingstags, für den der Vorschlag gilt (kann leer sein) */
  day?: string
  applied?: boolean
  /** Wo der Vorschlag übernommen wurde */
  appliedTo?: string
}

/** Eine Stelle im Plan, auf die ein Vorschlag passt. */
export interface ProposalTarget {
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

/**
 * Übernimmt einen Vorschlag in genau eine Planübung. Passt er auf mehrere Stellen
 * und ist keine gewählt, wird nichts geändert und die Auswahl zurückgegeben.
 */
export async function applyProposal(
  p: Proposal,
  planExerciseId?: string,
  db: IronymousDB = defaultDb,
  planId?: string,
): Promise<{ applied: ProposalTarget | null; choices: ProposalTarget[] }> {
  const choices = await proposalTargets(p, db, planId)
  const target = planExerciseId ? choices.find((c) => c.planExerciseId === planExerciseId) : choices.length === 1 ? choices[0] : undefined
  if (!target) return { applied: null, choices }
  const sets = Math.min(10, Math.max(1, Math.round(p.sets)))
  const repMin = Math.min(50, Math.max(1, Math.round(p.repMin)))
  const repMax = Math.min(50, Math.max(repMin, Math.round(p.repMax)))
  const targetWeightKg = p.targetWeightKg > 0 ? Math.round(p.targetWeightKg * 4) / 4 : undefined
  await updatePlanExercise(target.planExerciseId, { sets, repMin, repMax, targetWeightKg }, db)
  return { applied: target, choices }
}
