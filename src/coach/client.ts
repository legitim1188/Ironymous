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
  applied?: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  proposals?: Proposal[]
  /** Woher die Frage kam, z. B. „Training · Bankdrücken“ (nur Anzeige) */
  topic?: string
  /** Anonymer Kontext zur Frage (laufendes Training, geöffneter Plan); geht mit an den Coach */
  context?: string
  /** Plan, in den Vorschläge zu dieser Frage übernommen werden (sonst alle aktiven Pläne) */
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

/** Planübungen, deren Übungsname zum Vorschlag passt: im angegebenen Plan, sonst in allen aktiven Plänen. */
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

/** Übernimmt einen Vorschlag in die passenden Planübungen (nur im Plan planId, falls angegeben). Gibt die Anzahl der Änderungen zurück. */
export async function applyProposal(p: Proposal, db: IronymousDB = defaultDb, planId?: string): Promise<number> {
  const matches = await findPlanMatches(p.exercise, db, planId)
  const sets = Math.min(10, Math.max(1, Math.round(p.sets)))
  const repMin = Math.min(50, Math.max(1, Math.round(p.repMin)))
  const repMax = Math.min(50, Math.max(repMin, Math.round(p.repMax)))
  const targetWeightKg = p.targetWeightKg > 0 ? Math.round(p.targetWeightKg * 4) / 4 : undefined
  for (const pe of matches) {
    await updatePlanExercise(pe.id, { sets, repMin, repMax, targetWeightKg }, db)
  }
  return matches.length
}
