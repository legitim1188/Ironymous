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
      messages: history.map((m) => ({ role: m.role, content: m.content })),
    }),
  })
  const json = (await res.json().catch(() => ({}))) as Partial<CoachReply> & { error?: string }
  if (!res.ok) throw new Error(json.error ?? `Coach-Fehler ${res.status}`)
  return { reply: json.reply ?? '', proposals: json.proposals ?? [], budget: json.budget }
}

/** Planübungen in aktiven Plänen, deren Übungsname zum Vorschlag passt. */
export async function findPlanMatches(exerciseName: string, db: IronymousDB = defaultDb): Promise<PlanExercise[]> {
  const name = exerciseName.trim().toLocaleLowerCase('de')
  const exercises = (await db.exercises.toArray()).filter((e) => !e.deleted && e.name.toLocaleLowerCase('de') === name)
  if (exercises.length === 0) return []
  const activePlans = new Set((await db.plans.toArray()).filter((p) => !p.deleted && p.active).map((p) => p.id))
  const days = new Set((await db.planDays.toArray()).filter((d) => !d.deleted && activePlans.has(d.planId)).map((d) => d.id))
  const ids = new Set(exercises.map((e) => e.id))
  return (await db.planExercises.toArray()).filter((pe) => !pe.deleted && ids.has(pe.exerciseId) && days.has(pe.planDayId))
}

/** Übernimmt einen Vorschlag in alle passenden Planübungen. Gibt die Anzahl der Änderungen zurück. */
export async function applyProposal(p: Proposal, db: IronymousDB = defaultDb): Promise<number> {
  const matches = await findPlanMatches(p.exercise, db)
  const sets = Math.min(10, Math.max(1, Math.round(p.sets)))
  const repMin = Math.min(50, Math.max(1, Math.round(p.repMin)))
  const repMax = Math.min(50, Math.max(repMin, Math.round(p.repMax)))
  const targetWeightKg = p.targetWeightKg > 0 ? Math.round(p.targetWeightKg * 4) / 4 : undefined
  for (const pe of matches) {
    await updatePlanExercise(pe.id, { sets, repMin, repMax, targetWeightKg }, db)
  }
  return matches.length
}
