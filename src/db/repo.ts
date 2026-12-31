import { db as defaultDb, newId, type IronymousDB } from './db'
import { groupBySession, pauseDays } from '../lib/coach'
import { blockWeek, GOAL_DEFAULTS, snapshotTargets, transferTarget } from '../lib/plan'
import { effectiveEnd } from '../lib/summary'
import { partnerOf, replaceInPairs, supersetPairs } from '../lib/superset'
import { DEFAULTS_37, is37, REPS_37 } from '../lib/method37'
import { isTimed } from '../lib/timed'
import type { Exercise, ExerciseTarget, Measurement, Plan, PlanDay, PlanExercise, Session, SetEntry, SetScheme } from './types'

const now = () => Date.now()
const alive = <T extends { deleted: 0 | 1 }>(rows: T[]) => rows.filter((r) => r.deleted === 0)

// ---------- Trainings ----------

/** Das laufende Training (ohne Ende), falls vorhanden. */
export async function getActiveSession(db: IronymousDB = defaultDb): Promise<Session | undefined> {
  const open = alive(await db.sessions.filter((s) => !s.endedAt).toArray())
  return open.sort((a, b) => b.startedAt - a.startedAt)[0]
}

/** Felder eines Trainings, die aus dem Plantag kommen: Sollwerte-Kopie, Übungen, Supersätze, Deload. */
async function planPart(planDayId: string, startedAt: number, db: IronymousDB): Promise<Partial<Session>> {
  const day = await db.planDays.get(planDayId)
  const plan = day ? await db.plans.get(day.planId) : undefined
  const deload = plan ? (blockWeek(plan, startedAt)?.deload ?? false) : false
  const targets = snapshotTargets(await getPlanExercises(planDayId, db), deload)
  const supersets = supersetPairs(targets)
  return {
    planDayId,
    planId: day?.planId,
    targets,
    exerciseIds: targets.map((t) => t.exerciseId),
    ...(supersets.length > 0 ? { supersets } : {}),
    ...(deload ? { deload: 1 as const } : {}),
  }
}

/**
 * Startet ein Training. Mit `planDayId` werden die Sollwerte des Plantags als Kopie
 * ins Training übernommen (in einer Deload-Woche mit halben Sätzen).
 *
 * Läuft schon ein Training, wird es zurückgegeben. Ausnahme: Es hat noch keine Sätze und
 * ein anderer Plantag ist gewählt. Dann wird das leere Training verworfen und der Plantag gestartet.
 */
export async function startSession(planDayId?: string, db: IronymousDB = defaultDb): Promise<Session> {
  // Als Transaktion, damit zwischen Prüfen und Verwerfen kein Satz dazukommt
  return db.transaction('rw', [db.sessions, db.sets, db.plans, db.planDays, db.planExercises], async () => {
    const active = await getActiveSession(db)
    if (active) {
      const keep = !planDayId || active.planDayId === planDayId || (await getSessionSets(active.id, db)).length > 0
      if (keep) return active
      await finishSession(active.id, db)
    }
    const session: Session = {
      id: newId(),
      startedAt: now(),
      exerciseIds: [],
      updatedAt: now(),
      deleted: 0,
    }
    if (planDayId) Object.assign(session, await planPart(planDayId, session.startedAt, db))
    await db.sessions.add(session)
    return session
  })
}

/** Beendet ein Training. Liegt der letzte Satz lange zurück (Beenden vergessen), endet es mit diesem Satz. */
export async function finishSession(sessionId: string, db: IronymousDB = defaultDb): Promise<void> {
  const sets = await getSessionSets(sessionId, db)
  if (sets.length === 0) {
    // Leeres Training nicht aufbewahren
    await db.sessions.update(sessionId, { deleted: 1, endedAt: now(), updatedAt: now() })
    return
  }
  await db.sessions.update(sessionId, { endedAt: effectiveEnd(now(), sets), updatedAt: now() })
}

/** Entwurf eines nachgetragenen Trainings. Gespeichert wird es erst mit dem ersten Satz (addPastSet). */
export async function draftPastSession(
  input: { startedAt: number; minutes: number; planDayId?: string },
  db: IronymousDB = defaultDb,
): Promise<Session> {
  const endedAt = input.startedAt + input.minutes * 60_000
  if (!(input.minutes > 0) || !Number.isFinite(input.startedAt) || endedAt > now()) throw new Error('Das Training muss in der Vergangenheit liegen')
  return {
    id: newId(),
    startedAt: input.startedAt,
    endedAt,
    exerciseIds: [],
    updatedAt: now(),
    deleted: 0,
    ...(input.planDayId ? await planPart(input.planDayId, input.startedAt, db) : {}),
  }
}

/** Trägt einen Satz in einem abgeschlossenen Training nach. Er zählt zum Zeitpunkt des Trainings, nicht zu heute. */
export async function addPastSet(
  session: Session,
  input: Omit<Parameters<typeof addSet>[0], 'sessionId' | 'createdAt'>,
  db: IronymousDB = defaultDb,
): Promise<SetEntry> {
  return db.transaction('rw', db.sessions, db.sets, async () => {
    if (!(await db.sessions.get(session.id))) await db.sessions.add({ ...session, updatedAt: now() })
    const sets = await getSessionSets(session.id, db)
    const end = effectiveEnd(session.endedAt ?? now(), sets)
    const createdAt = Math.max(end, ...sets.map((s) => s.createdAt + 1))
    return addSet({ ...input, sessionId: session.id, createdAt }, db)
  })
}

/** Verbindet zwei Übungen in diesem Training zum Supersatz oder löst ihn (partnerId leer). Der Plan bleibt, wie er ist. */
export async function setSessionSuperset(sessionId: string, exerciseId: string, partnerId?: string, db: IronymousDB = defaultDb) {
  const session = await db.sessions.get(sessionId)
  if (!session) return
  const others = (session.supersets ?? []).filter((p) => !p.includes(exerciseId) && !(partnerId && p.includes(partnerId)))
  await db.sessions.update(sessionId, { supersets: partnerId ? [...others, [exerciseId, partnerId]] : others, updatedAt: now() })
}

export async function addExerciseToSession(sessionId: string, exerciseId: string, db: IronymousDB = defaultDb) {
  const session = await db.sessions.get(sessionId)
  if (!session || session.exerciseIds.includes(exerciseId)) return
  await db.sessions.update(sessionId, { exerciseIds: [...session.exerciseIds, exerciseId], updatedAt: now() })
}

/** Sollwerte des Trainings und die des Plans. Ältere Trainings ohne Kopie lesen den Plan. */
async function sessionTargets(session: Session, db: IronymousDB) {
  const planned = session.planDayId ? snapshotTargets(await getPlanExercises(session.planDayId, db), session.deload === 1) : []
  return { planned, targets: session.targets ?? planned }
}

/** Stand vor einem Tausch, für „Rückgängig“. */
export interface SwapUndo {
  sessionId: string
  newId: string
  /** `updatedAt` des Trainings direkt nach dem Tausch */
  at: number
  exerciseIds: string[]
  targets?: ExerciseTarget[]
  supersets?: [string, string][]
}

/**
 * Tauscht eine Übung nur in diesem Training, der Plan bleibt unverändert. Hat die alte Übung schon Sätze,
 * bleibt sie mit diesen stehen und die neue übernimmt direkt danach die restlichen Sätze.
 */
export async function swapExerciseInSession(
  sessionId: string,
  oldId: string,
  newExerciseId: string,
  db: IronymousDB = defaultDb,
): Promise<SwapUndo | undefined> {
  return db.transaction('rw', [db.sessions, db.sets, db.exercises, db.planExercises], async () => {
    const session = await db.sessions.get(sessionId)
    if (!session || !session.exerciseIds.includes(oldId) || session.exerciseIds.includes(newExerciseId)) return undefined
    const sets = await getSessionSets(sessionId, db)
    if (sets.some((s) => s.exerciseId === newExerciseId)) return undefined
    const oldSets = sets.filter((s) => s.exerciseId === oldId)
    const working = oldSets.filter((s) => !s.warmup).length
    const { planned, targets } = await sessionTargets(session, db)
    const old = targets.find((t) => t.exerciseId === oldId)

    const next: ExerciseTarget[] = targets.filter((t) => t.exerciseId !== oldId && t.exerciseId !== newExerciseId)
    if (old) {
      // Bei der 3/7-Methode zählt eine angefangene Serie als erledigt
      const done = Math.min(old.sets, is37(old) ? Math.ceil(working / REPS_37.length) : working)
      if (done > 0) next.push({ ...old, sets: done })
      if (old.sets > done) {
        const original = old.replaces ?? oldId
        // Zurück zu einer Übung aus dem Plan: deren eigene Sollwerte wieder nehmen
        const own = planned.find((t) => t.exerciseId === newExerciseId)
        const target = own ?? transferTarget(old, newExerciseId, isTimed(await db.exercises.get(newExerciseId)))
        const sets = own && done === 0 ? own.sets : Math.min(target.sets, old.sets - done)
        next.push({ ...target, sets, ...(original === newExerciseId ? {} : { replaces: original }) })
      }
    }
    const at = Math.max(now(), session.updatedAt + 1)
    await db.sessions.update(sessionId, {
      exerciseIds: session.exerciseIds.flatMap((id) => (id !== oldId ? [id] : oldSets.length > 0 ? [oldId, newExerciseId] : [newExerciseId])),
      targets: next,
      ...(partnerOf(session.supersets, oldId) ? { supersets: replaceInPairs(session.supersets, oldId, newExerciseId) } : {}),
      updatedAt: at,
    })
    return { sessionId, newId: newExerciseId, at, exerciseIds: session.exerciseIds, targets: session.targets, supersets: session.supersets }
  })
}

/** Nimmt einen Tausch zurück. Nicht möglich, wenn es für die neue Übung schon Sätze gibt oder das Training seitdem geändert wurde. */
export async function undoSwap(undo: SwapUndo, db: IronymousDB = defaultDb): Promise<boolean> {
  return db.transaction('rw', db.sessions, db.sets, async () => {
    const session = await db.sessions.get(undo.sessionId)
    if (!session || session.updatedAt !== undo.at) return false
    if ((await getSessionSets(undo.sessionId, db)).some((s) => s.exerciseId === undo.newId)) return false
    await db.sessions.update(undo.sessionId, {
      exerciseIds: undo.exerciseIds,
      targets: undo.targets,
      supersets: undo.supersets,
      updatedAt: Math.max(now(), undo.at + 1),
    })
    return true
  })
}

export async function getSessionSets(sessionId: string, db: IronymousDB = defaultDb): Promise<SetEntry[]> {
  const sets = alive(await db.sets.where('sessionId').equals(sessionId).toArray())
  return sets.sort((a, b) => a.createdAt - b.createdAt)
}

export async function addSet(
  input: { sessionId: string; exerciseId: string; weightKg: number; reps: number; seconds?: number; rir?: number; warmup?: boolean; scheme?: SetEntry['scheme']; createdAt?: number },
  db: IronymousDB = defaultDb,
): Promise<SetEntry> {
  const timed = input.seconds !== undefined
  if (!((timed ? input.seconds! : input.reps) > 0) || !(input.weightKg >= 0)) throw new Error('Ungültiger Satz')
  const existing = (await getSessionSets(input.sessionId, db)).filter((s) => s.exerciseId === input.exerciseId)
  const entry: SetEntry = {
    id: newId(),
    sessionId: input.sessionId,
    exerciseId: input.exerciseId,
    setNumber: existing.length + 1,
    weightKg: input.weightKg,
    reps: timed ? 0 : input.reps,
    ...(timed ? { seconds: input.seconds } : {}),
    rir: input.rir,
    warmup: input.warmup ? 1 : 0,
    createdAt: input.createdAt ?? now(),
    updatedAt: now(),
    deleted: 0,
  }
  if (input.scheme && !input.warmup) entry.scheme = input.scheme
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
  limit = 8,
  db: IronymousDB = defaultDb,
): Promise<SetEntry[][]> {
  const deloads = new Set((await db.sessions.filter((s) => s.deload === 1).toArray()).map((s) => s.id))
  // Deload-Trainings zählen nicht für die Progression
  const sets = alive(await db.sets.where('exerciseId').equals(exerciseId).toArray()).filter(
    (s) => s.sessionId !== excludeSessionId && !s.warmup && !deloads.has(s.sessionId),
  )
  return groupBySession(sets, limit)
}

/** Grundlage für den Vorschlag des Regel-Coachs: Verlauf ohne Deload und Tage seit dem letzten Mal (Deload zählt mit). */
export async function getCoachBasis(
  exerciseId: string,
  excludeSessionId?: string,
  db: IronymousDB = defaultDb,
): Promise<{ history: SetEntry[][]; pauseDays: number }> {
  const sets = alive(await db.sets.where('exerciseId').equals(exerciseId).toArray()).filter((s) => s.sessionId !== excludeSessionId)
  return { history: await getExerciseHistory(exerciseId, excludeSessionId, 8, db), pauseDays: pauseDays(sets) }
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

export async function updatePlan(
  planId: string,
  changes: Partial<Pick<Plan, 'name' | 'goal' | 'active' | 'blockWeeks' | 'blockStartedAt'>>,
  db: IronymousDB = defaultDb,
) {
  await db.plans.update(planId, { ...changes, updatedAt: now() })
}

/** Setzt Sätze, Wiederholungen, Pause und RIR-Ziel aller Übungen des Plans auf die Standardwerte des Ziels. */
export async function applyGoalDefaults(planId: string, db: IronymousDB = defaultDb): Promise<number> {
  const plan = await db.plans.get(planId)
  if (!plan) return 0
  const d = GOAL_DEFAULTS[plan.goal]
  let n = 0
  for (const day of await getPlanDays(planId, db)) {
    for (const pe of await getPlanExercises(day.id, db)) {
      // Bei der 3/7-Methode sind Wiederholungen und Pausen fest
      if (is37(pe)) continue
      await updatePlanExercise(pe.id, { ...d }, db)
      n++
    }
  }
  return n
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
  // Jede Übung nur einmal pro Tag, sonst kommen Sätze und Ziele im Training durcheinander
  const existing = list.find((pe) => pe.exerciseId === input.exerciseId)
  if (existing) return existing
  const day = await db.planDays.get(input.planDayId)
  const plan = day ? await db.plans.get(day.planId) : undefined
  const d = GOAL_DEFAULTS[plan?.goal ?? 'Allgemein']
  const pe: PlanExercise = {
    id: newId(),
    planDayId: input.planDayId,
    exerciseId: input.exerciseId,
    order: list.length,
    sets: input.sets ?? d.sets,
    repMin: input.repMin ?? d.repMin,
    repMax: input.repMax ?? d.repMax,
    restSeconds: input.restSeconds ?? d.restSeconds,
    rirTarget: d.rirTarget,
    updatedAt: now(),
    deleted: 0,
  }
  await db.planExercises.add(pe)
  return pe
}

export async function updatePlanExercise(
  id: string,
  changes: Partial<
    Pick<PlanExercise, 'sets' | 'repMin' | 'repMax' | 'restSeconds' | 'targetWeightKg' | 'scheme' | 'backoffPercent' | 'rirTarget' | 'secMin' | 'secMax'>
  >,
  db: IronymousDB = defaultDb,
) {
  await db.planExercises.update(id, { ...changes, updatedAt: now() })
}

/**
 * Stellt eine Planübung auf ein anderes Satzschema um. Von und zur 3/7-Methode wechseln auch
 * Sätze, Wiederholungen und Pause, und das Zielgewicht wird geleert (es passt nicht mehr).
 */
export async function setPlanScheme(id: string, scheme: SetScheme, db: IronymousDB = defaultDb) {
  const pe = await db.planExercises.get(id)
  if (!pe || (pe.scheme ?? 'gerade') === scheme) return
  if (scheme === '3-7') {
    await updatePlanExercise(id, { ...DEFAULTS_37, rirTarget: undefined, targetWeightKg: undefined }, db)
  } else if (is37(pe)) {
    const day = await db.planDays.get(pe.planDayId)
    const plan = day ? await db.plans.get(day.planId) : undefined
    await updatePlanExercise(id, { ...GOAL_DEFAULTS[plan?.goal ?? 'Allgemein'], scheme, targetWeightKg: undefined }, db)
  } else {
    await updatePlanExercise(id, { scheme }, db)
  }
}

/** Schaltet die 3/7-Methode für eine Übung nur in diesem Training ein oder aus. Der Plan bleibt, wie er ist. */
export async function setSession37(sessionId: string, exerciseId: string, on: boolean, db: IronymousDB = defaultDb) {
  const session = await db.sessions.get(sessionId)
  if (!session) return
  const { planned, targets } = await sessionTargets(session, db)
  // Eingetauschte Übung: Sollwerte der ersetzten Planübung verwenden
  const replaces = targets.find((t) => t.exerciseId === exerciseId)?.replaces
  const others = targets.filter((t) => t.exerciseId !== exerciseId)
  let next: ExerciseTarget | undefined
  if (on) next = { exerciseId, ...DEFAULTS_37, sets: session.deload === 1 ? 1 : DEFAULTS_37.sets }
  else {
    next = planned.find((t) => t.exerciseId === (replaces ?? exerciseId) && !is37(t))
    if (next && replaces) next = transferTarget(next, exerciseId, isTimed(await db.exercises.get(exerciseId)))
  }
  if (next && replaces) next.replaces = replaces
  await db.sessions.update(sessionId, { targets: next ? [...others, next] : others, updatedAt: now() })
}

/** Verbindet zwei Planübungen eines Tages zum Supersatz oder löst ihn (partnerId leer). */
export async function setPlanSuperset(id: string, partnerId?: string, db: IronymousDB = defaultDb) {
  await db.transaction('rw', db.planExercises, async () => {
    const pe = await db.planExercises.get(id)
    if (!pe) return
    const partner = partnerId ? await db.planExercises.get(partnerId) : undefined
    const old = [pe.superset, partner?.superset].filter(Boolean)
    for (const x of await getPlanExercises(pe.planDayId, db)) {
      if (x.superset && old.includes(x.superset)) await db.planExercises.update(x.id, { superset: undefined, updatedAt: now() })
    }
    if (!partner || is37(pe) || is37(partner)) return
    const superset = newId()
    for (const x of [id, partner.id]) await db.planExercises.update(x, { superset, updatedAt: now() })
  })
}

/** Ersetzt eine Planübung dauerhaft durch eine andere. Das Zielgewicht entfällt. Gibt den alten Stand zurück. */
export async function replacePlanExercise(id: string, exerciseId: string, db: IronymousDB = defaultDb): Promise<PlanExercise | undefined> {
  const pe = await db.planExercises.get(id)
  if (!pe) return undefined
  const target = transferTarget(pe, exerciseId, isTimed(await db.exercises.get(exerciseId)))
  await db.planExercises.put({ ...target, id: pe.id, planDayId: pe.planDayId, order: pe.order, deleted: 0, updatedAt: now() })
  return pe
}

/** Stellt einen früheren Stand einer Planübung wieder her (für „Rückgängig“). */
export async function restorePlanExercise(old: PlanExercise, db: IronymousDB = defaultDb) {
  await db.planExercises.put({ ...old, updatedAt: now() })
}

export async function deletePlanExercise(id: string, db: IronymousDB = defaultDb) {
  await db.planExercises.update(id, { deleted: 1, updatedAt: now() })
}

// ---------- Verlauf bearbeiten ----------

export async function updateSet(
  setId: string,
  changes: Partial<Pick<SetEntry, 'weightKg' | 'reps' | 'seconds' | 'rir'>>,
  db: IronymousDB = defaultDb,
) {
  if (changes.reps !== undefined && !(changes.reps > 0)) throw new Error('Ungültige Wiederholungen')
  if (changes.seconds !== undefined && !(changes.seconds > 0)) throw new Error('Ungültige Zeit')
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

// ---------- Körperwerte ----------

/** Feste ID je Tag, damit es auch nach dem Sync nur einen Eintrag pro Tag gibt. */
export const measurementId = (date: string) => `body-${date}`

export const WEIGHT_RANGE = { min: 20, max: 400 }
export const BODY_FAT_RANGE = { min: 2, max: 75 }

const inRange = (v: number | undefined, r: { min: number; max: number }) => v === undefined || (v >= r.min && v <= r.max)

/** Alle Körperwerte, älteste zuerst. */
export async function listMeasurements(db: IronymousDB = defaultDb): Promise<Measurement[]> {
  return alive(await db.measurements.orderBy('date').toArray())
}

/**
 * Trägt Körperwerte für einen Tag ein oder ändert den Eintrag dieses Tages. Nur die übergebenen
 * Felder ändern sich, `undefined` leert ein Feld. Mindestens ein Wert muss übrig bleiben.
 */
export async function saveMeasurement(
  date: string,
  changes: Partial<Pick<Measurement, 'weightKg' | 'bodyFatPct'>>,
  db: IronymousDB = defaultDb,
): Promise<Measurement> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Ungültiges Datum')
  return db.transaction('rw', db.measurements, async () => {
    const id = measurementId(date)
    const old = await db.measurements.get(id)
    const entry: Measurement = {
      ...(old && !old.deleted ? old : {}),
      ...changes,
      id,
      date,
      updatedAt: Math.max(now(), (old?.updatedAt ?? 0) + 1),
      deleted: 0,
    }
    if (entry.weightKg === undefined && entry.bodyFatPct === undefined) throw new Error('Kein Wert angegeben')
    if (!inRange(entry.weightKg, WEIGHT_RANGE)) throw new Error('Ungültiges Gewicht')
    if (!inRange(entry.bodyFatPct, BODY_FAT_RANGE)) throw new Error('Ungültiger Körperfettanteil')
    await db.measurements.put(entry)
    return entry
  })
}

/** Löscht einen Eintrag (weich) oder holt ihn mit `deleted = 0` zurück. */
export async function setMeasurementDeleted(id: string, deleted: 0 | 1, db: IronymousDB = defaultDb) {
  await db.measurements.update(id, { deleted, updatedAt: now() })
}

// ---------- Übungen ----------

/** Setzt oder leert die eigene Notiz einer Übung. */
export async function setExerciseNote(id: string, note: string, db: IronymousDB = defaultDb) {
  await db.exercises.update(id, { note: note.trim() || undefined, updatedAt: now() })
}

/** Stangengewicht nur für diese Übung; undefined = wie in den Einstellungen. */
export async function setExerciseBar(id: string, barKg: number | undefined, db: IronymousDB = defaultDb) {
  await db.exercises.update(id, { barKg, updatedAt: now() })
}

/** Ändert eine eigene Übung. Trainings und Pläne verweisen auf die ID und bleiben unverändert. */
export async function updateCustomExercise(
  id: string,
  changes: Pick<Exercise, 'name' | 'muscleGroup' | 'equipment'>,
  db: IronymousDB = defaultDb,
) {
  const ex = await db.exercises.get(id)
  if (!ex?.custom) throw new Error('Nur eigene Übungen lassen sich ändern.')
  const name = changes.name.trim()
  if (!name) throw new Error('Gib einen Namen ein.')
  const same = (e: Exercise) => e.id !== id && !e.deleted && e.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de')
  if ((await db.exercises.toArray()).some(same)) throw new Error(`„${name}“ gibt es schon.`)
  // „Auf Zeit“ kann bisher nur am Namen erkannt sein: festhalten, damit es sich beim Umbenennen nicht ändert
  await db.exercises.update(id, { ...changes, name, timed: isTimed(ex) ? 1 : 0, updatedAt: now() })
}
