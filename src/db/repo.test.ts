import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from './db'
import {
  addPlanDay,
  addPlanExercise,
  addSet,
  createPlan,
  deleteSet,
  finishSession,
  getActiveSession,
  getLastSetsForExercise,
  getSessionSets,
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

describe('Freies Training', () => {
  it('startet genau ein laufendes Training', async () => {
    const a = await startSession(undefined, db)
    const b = await startSession(undefined, db)
    expect(b.id).toBe(a.id)
    expect((await getActiveSession(db))?.id).toBe(a.id)
  })

  it('nummeriert Sätze je Übung und merkt sich die Übungsreihenfolge', async () => {
    const s = await startSession(undefined, db)
    await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await addSet({ sessionId: s.id, exerciseId: squat, weightKg: 100, reps: 5 }, db)
    const second = await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 7, rir: 1 }, db)
    expect(second.setNumber).toBe(2)
    expect((await db.sessions.get(s.id))!.exerciseIds).toEqual([bench, squat])
  })

  it('weist ungültige Sätze zurück', async () => {
    const s = await startSession(undefined, db)
    await expect(addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 0 }, db)).rejects.toThrow()
  })

  it('löscht Sätze weich', async () => {
    const s = await startSession(undefined, db)
    const set = await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await deleteSet(set.id, db)
    expect(await getSessionSets(s.id, db)).toHaveLength(0)
  })

  it('verwirft ein Training ohne Sätze beim Beenden', async () => {
    const s = await startSession(undefined, db)
    await finishSession(s.id, db)
    expect((await db.sessions.get(s.id))!.deleted).toBe(1)
    expect(await getActiveSession(db)).toBeUndefined()
  })

  it('liefert die Sätze vom letzten Mal', async () => {
    const first = await startSession(undefined, db)
    await addSet({ sessionId: first.id, exerciseId: bench, weightKg: 75, reps: 10 }, db)
    await addSet({ sessionId: first.id, exerciseId: bench, weightKg: 75, reps: 9 }, db)
    await finishSession(first.id, db)
    const second = await startSession(undefined, db)
    await addSet({ sessionId: second.id, exerciseId: bench, weightKg: 77.5, reps: 8 }, db)
    const last = await getLastSetsForExercise(bench, second.id, db)
    expect(last.map((s) => s.reps)).toEqual([10, 9])
  })
})

describe('Training nach Plan', () => {
  it('übernimmt die Übungen des Plantags in der richtigen Reihenfolge', async () => {
    const plan = await createPlan('Ganzkörper', db)
    const day = await addPlanDay(plan.id, 'Tag A', db)
    await addPlanExercise({ planDayId: day.id, exerciseId: squat }, db)
    await addPlanExercise({ planDayId: day.id, exerciseId: bench, repMin: 6, repMax: 8 }, db)
    const s = await startSession(day.id, db)
    expect(s.exerciseIds).toEqual([squat, bench])
    expect(s.planDayId).toBe(day.id)
  })
})

describe('Verlauf bearbeiten', () => {
  it('korrigiert Sätze und löscht ganze Trainings', async () => {
    const { updateSet, deleteSession } = await import('./repo')
    const s = await startSession(undefined, db)
    const set = await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await updateSet(set.id, { weightKg: 82.5 }, db)
    expect((await db.sets.get(set.id))!.weightKg).toBe(82.5)
    await expect(updateSet(set.id, { reps: 0 }, db)).rejects.toThrow()
    await deleteSession(s.id, db)
    expect((await db.sessions.get(s.id))!.deleted).toBe(1)
    expect(await getSessionSets(s.id, db)).toHaveLength(0)
  })
})
