import { db as defaultDb, newId, type IronymousDB } from './db'
import { groupBySession } from '../lib/coach'
import type { Plan, PlanDay, PlanExercise, Session, SetEntry } from './types'

const now = () => Date.now()
const alive = <T extends { deleted: 0 | 1 }>(rows: T[]) => rows.filter((r) => r.deleted === 0)

// ---------- Trainings ----------

/** Das laufende Training (ohne Ende), falls vorhanden. */
export async function getActiveSession(db: IronymousDB = defaultDb): Promise<Session | undefined> {
  const open = alive(await db.sessions.filter((s) => !s.endedAt).toArray())
  return open.sort((a, b) => b.startedAt - a.startedAt)[0]
}

/** Startet ein Training. Mit `planDayId` werden die Übungen des Plantags übernommen. */
export async function startSession(planDayId?: string, db: IronymousDB = defaultDb): Promise<Session> {
  const active = await getActiveSession(db)
  if (active) return active
  const exerciseIds = planDayId ? (await getPlanExercises(planDayId, db)).map((pe) => pe.exerciseId) : []
  const session: Session = {
    id: newId(),
    startedAt: now(),
    planDayId,
    exerciseIds,
    updatedAt: now(),
    deleted: 0,
  }
  await db.sessions.add(session)
  return session
}

export async function finishSession(sessionId: string, db: IronymousDB = defaultDb): Promise<void> {
  const sets = await getSessionSets(sessionId, db)
  if (sets.length === 0) {
    // Leeres Training nicht aufbewahren
    await db.sessions.update(sessionId, { deleted: 1, endedAt: now(), updatedAt: now() })
    return
  }
  await db.sessions.update(sessionId, { endedAt: now(), updatedAt: now() })
}

export async function addExerciseToSession(sessionId: string, exerciseId: string, db: IronymousDB = defaultDb) {
  const session = await db.sessions.get(sessionId)
  if (!session || session.exerciseIds.includes(exerciseId)) return
  await db.sessions.update(sessionId, { exerciseIds: [...session.exerciseIds, exerciseId], updatedAt: now() })
}

export async function getSessionSets(sessionId: string, db: IronymousDB = defaultDb): Promise<SetEntry[]> {
  const sets = alive(await db.sets.where('sessionId').equals(sessionId).toArray())
  return sets.sort((a, b) => a.createdAt - b.createdAt)
}

export async function addSet(
  input: { sessionId: string; exerciseId: string; weightKg: number; reps: number; rir?: number; warmup?: boolean },
  db: IronymousDB = defaultDb,
): Promise<SetEntry> {
  if (!(input.reps > 0) || !(input.weightKg >= 0)) throw new Error('Ungültiger Satz')
  const existing = (await getSessionSets(input.sessionId, db)).filter((s) => s.exerciseId === input.exerciseId)
  const entry: SetEntry = {
    id: newId(),
    sessionId: input.sessionId,
    exerciseId: input.exerciseId,
    setNumber: existing.length + 1,
    weightKg: input.weightKg,
    reps: input.reps,
    rir: input.rir,
    warmup: input.warmup ? 1 : 0,
    createdAt: now(),
    updatedAt: now(),
    deleted: 0,
  }
  await db.sets.add(entry)
  await addExerciseToSession(input.sessionId, input.exerciseId, db)
  return entry
}

export async function deleteSet(setId: string, db: IronymousDB = defaultDb): Promise<void> {
  await db.sets.update(setId, { deleted: 1, updatedAt: now() })
}

/** Sätze dieser Übung aus dem letzten abgeschlossenen Training (für vorausgefüllte Werte). */
export async function getLastSetsForExercise(
  exerciseId: string,
  excludeSessionId?: string,
  db: IronymousDB = defaultDb,
): Promise<SetEntry[]> {
  const sets = alive(await db.sets.where('exerciseId').equals(exerciseId).toArray()).filter(
    (s) => s.sessionId !== excludeSessionId,
  )
  if (sets.length === 0) return []
  const lastSessionId = sets.sort((a, b) => b.createdAt - a.createdAt)[0].sessionId
  return sets.filter((s) => s.sessionId === lastSessionId).sort((a, b) => a.setNumber - b.setNumber)
}

/** Arbeitssätze der letzten Trainings einer Übung (älteste zuerst), für den Regel-Coach. */
export async function getExerciseHistory(
  exerciseId: string,
  excludeSessionId?: string,
  limit = 4,
  db: IronymousDB = defaultDb,
): Promise<SetEntry[][]> {
  const sets = alive(await db.sets.where('exerciseId').equals(exerciseId).toArray()).filter(
    (s) => s.sessionId !== excludeSessionId && !s.warmup,
  )
  return groupBySession(sets, limit)
}

// ---------- Pläne ----------

export async function listPlans(db: IronymousDB = defaultDb): Promise<Plan[]> {
  return alive(await db.plans.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

export async function createPlan(name: string, db: IronymousDB = defaultDb): Promise<Plan> {
  const plan: Plan = { id: newId(), name: name.trim(), goal: 'Allgemein', active: 1, updatedAt: now(), deleted: 0 }
  await db.plans.add(plan)
  return plan
}

export async function deletePlan(planId: string, db: IronymousDB = defaultDb) {
  await db.plans.update(planId, { deleted: 1, updatedAt: now() })
}

export async function getPlanDays(planId: string, db: IronymousDB = defaultDb): Promise<PlanDay[]> {
  return alive(await db.planDays.where('planId').equals(planId).toArray()).sort((a, b) => a.order - b.order)
}

export async function addPlanDay(planId: string, name: string, db: IronymousDB = defaultDb): Promise<PlanDay> {
  const days = await getPlanDays(planId, db)
  const day: PlanDay = { id: newId(), planId, name: name.trim(), order: days.length, updatedAt: now(), deleted: 0 }
  await db.planDays.add(day)
  return day
}

export async function deletePlanDay(dayId: string, db: IronymousDB = defaultDb) {
  await db.planDays.update(dayId, { deleted: 1, updatedAt: now() })
}

export async function getPlanExercises(planDayId: string, db: IronymousDB = defaultDb): Promise<PlanExercise[]> {
  return alive(await db.planExercises.where('planDayId').equals(planDayId).toArray()).sort((a, b) => a.order - b.order)
}

export async function addPlanExercise(
  input: { planDayId: string; exerciseId: string; sets?: number; repMin?: number; repMax?: number; restSeconds?: number },
  db: IronymousDB = defaultDb,
): Promise<PlanExercise> {
  const list = await getPlanExercises(input.planDayId, db)
  const pe: PlanExercise = {
    id: newId(),
    planDayId: input.planDayId,
    exerciseId: input.exerciseId,
    order: list.length,
    sets: input.sets ?? 3,
    repMin: input.repMin ?? 8,
    repMax: input.repMax ?? 12,
    restSeconds: input.restSeconds ?? 90,
    updatedAt: now(),
    deleted: 0,
  }
  await db.planExercises.add(pe)
  return pe
}

export async function updatePlanExercise(
  id: string,
  changes: Partial<Pick<PlanExercise, 'sets' | 'repMin' | 'repMax' | 'restSeconds' | 'targetWeightKg'>>,
  db: IronymousDB = defaultDb,
) {
  await db.planExercises.update(id, { ...changes, updatedAt: now() })
}

export async function deletePlanExercise(id: string, db: IronymousDB = defaultDb) {
  await db.planExercises.update(id, { deleted: 1, updatedAt: now() })
}

// ---------- Verlauf bearbeiten ----------

export async function updateSet(
  setId: string,
  changes: Partial<Pick<SetEntry, 'weightKg' | 'reps' | 'rir'>>,
  db: IronymousDB = defaultDb,
) {
  if (changes.reps !== undefined && !(changes.reps > 0)) throw new Error('Ungültige Wiederholungen')
  if (changes.weightKg !== undefined && !(changes.weightKg >= 0)) throw new Error('Ungültiges Gewicht')
  await db.sets.update(setId, { ...changes, updatedAt: now() })
}

/** Löscht ein Training samt seiner Sätze (weich, damit der Sync die Löschung überträgt). */
export async function deleteSession(sessionId: string, db: IronymousDB = defaultDb) {
  await db.transaction('rw', db.sessions, db.sets, async () => {
    const sets = await db.sets.where('sessionId').equals(sessionId).toArray()
    await Promise.all(sets.map((s) => db.sets.update(s.id, { deleted: 1, updatedAt: now() })))
    await db.sessions.update(sessionId, { deleted: 1, updatedAt: now() })
  })
}

// ---------- Rückgängig, Sortieren, Duplizieren ----------

/** Holt einen weich gelöschten Satz zurück (für „Rückgängig“). */
export async function restoreSet(setId: string, db: IronymousDB = defaultDb) {
  await db.sets.update(setId, { deleted: 0, updatedAt: now() })
}

/** Holt ein weich gelöschtes Objekt zurück (Plan, Tag oder Planübung). */
export async function restorePlanItem(
  table: 'plans' | 'planDays' | 'planExercises',
  id: string,
  db: IronymousDB = defaultDb,
) {
  await db[table].update(id, { deleted: 0, updatedAt: now() })
}

/** Setzt die Reihenfolge der Tage eines Plans nach der übergebenen ID-Liste. */
export async function reorderPlanDays(ids: string[], db: IronymousDB = defaultDb) {
  await db.transaction('rw', db.planDays, async () => {
    await Promise.all(ids.map((id, order) => db.planDays.update(id, { order, updatedAt: now() })))
  })
}

/** Setzt die Reihenfolge der Übungen eines Plantags nach der übergebenen ID-Liste. */
export async function reorderPlanExercises(ids: string[], db: IronymousDB = defaultDb) {
  await db.transaction('rw', db.planExercises, async () => {
    await Promise.all(ids.map((id, order) => db.planExercises.update(id, { order, updatedAt: now() })))
  })
}

/** Kopiert einen Plan mit allen Tagen und Übungen. */
export async function duplicatePlan(planId: string, db: IronymousDB = defaultDb): Promise<Plan | undefined> {
  const plan = await db.plans.get(planId)
  if (!plan) return undefined
  const copy: Plan = { ...plan, id: newId(), name: `${plan.name} (Kopie)`, updatedAt: now(), deleted: 0 }
  await db.transaction('rw', db.plans, db.planDays, db.planExercises, async () => {
    await db.plans.add(copy)
    for (const day of await getPlanDays(planId, db)) {
      const dayCopy: PlanDay = { ...day, id: newId(), planId: copy.id, updatedAt: now() }
      await db.planDays.add(dayCopy)
      for (const pe of await getPlanExercises(day.id, db)) {
        await db.planExercises.add({ ...pe, id: newId(), planDayId: dayCopy.id, updatedAt: now() })
      }
    }
  })
  return copy
}

/** Zuletzt trainierte Übungen, neueste zuerst. */
export async function recentExerciseIds(limit = 6, db: IronymousDB = defaultDb): Promise<string[]> {
  const sets = (await db.sets.toArray()).sort((a, b) => b.createdAt - a.createdAt)
  const ids: string[] = []
  for (const s of sets) {
    if (s.deleted || ids.includes(s.exerciseId)) continue
    ids.push(s.exerciseId)
    if (ids.length >= limit) break
  }
  return ids
}
