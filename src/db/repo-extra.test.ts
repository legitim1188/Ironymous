import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from './db'
import {
  addPlanDay,
  addPlanExercise,
  addSet,
  createPlan,
  deleteSet,
  duplicatePlan,
  getPlanDays,
  getPlanExercises,
  getSessionSets,
  recentExerciseIds,
  reorderPlanExercises,
  restoreSet,
  startSession,
} from './repo'

let db: IronymousDB
let bench: string
let squat: string

beforeEach(async () => {
  db = new IronymousDB(`test-${crypto.randomUUID()}`)
  await db.open()
  bench = (await db.exercises.where('name').equals('Bankdrücken').first())!.id
  squat = (await db.exercises.where('name').equals('Kniebeuge').first())!.id
})
afterEach(async () => {
  await db.delete()
})

describe('Rückgängig und zuletzt genutzt', () => {
  it('holt einen gelöschten Satz zurück', async () => {
    const s = await startSession(undefined, db)
    const set = await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await deleteSet(set.id, db)
    expect(await getSessionSets(s.id, db)).toHaveLength(0)
    await restoreSet(set.id, db)
    expect(await getSessionSets(s.id, db)).toHaveLength(1)
  })

  it('listet zuletzt trainierte Übungen zuerst', async () => {
    const s = await startSession(undefined, db)
    await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await new Promise((r) => setTimeout(r, 2))
    await addSet({ sessionId: s.id, exerciseId: squat, weightKg: 100, reps: 5 }, db)
    expect(await recentExerciseIds(5, db)).toEqual([squat, bench])
  })
})

describe('Pläne sortieren und duplizieren', () => {
  it('sortiert Übungen und kopiert einen Plan vollständig', async () => {
    const plan = await createPlan('PPL', db)
    const day = await addPlanDay(plan.id, 'Push', db)
    const a = await addPlanExercise({ planDayId: day.id, exerciseId: bench }, db)
    const b = await addPlanExercise({ planDayId: day.id, exerciseId: squat }, db)
    await reorderPlanExercises([b.id, a.id], db)
    expect((await getPlanExercises(day.id, db)).map((x) => x.exerciseId)).toEqual([squat, bench])

    const copy = await duplicatePlan(plan.id, db)
    expect(copy?.name).toBe('PPL (Kopie)')
    const days = await getPlanDays(copy!.id, db)
    expect(days.map((d) => d.name)).toEqual(['Push'])
    expect((await getPlanExercises(days[0].id, db)).map((x) => x.exerciseId)).toEqual([squat, bench])
  })
})
