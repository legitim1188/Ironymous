import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from './db'
import {
  addPlanDay,
  addPlanExercise,
  applyGoalDefaults,
  addSet,
  createPlan,
  deleteSet,
  finishSession,
  getActiveSession,
  getExerciseHistory,
  getLastSetsForExercise,
  getSessionSets,
  setPlanScheme,
  setSession37,
  startSession,
  swapExerciseInSession,
  undoSwap,
  updatePlan,
  updatePlanExercise,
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

describe('Plan als Vorlage, Training als Protokoll', () => {
  it('kopiert die Sollwerte beim Start, spätere Planänderungen ändern das Training nicht', async () => {
    const plan = await createPlan('PPL', db)
    const d = await addPlanDay(plan.id, 'Push', db)
    const pe = await addPlanExercise({ planDayId: d.id, exerciseId: bench }, db)
    const s = await startSession(d.id, db)
    expect(s.planId).toBe(plan.id)
    expect(s.targets).toEqual([expect.objectContaining({ exerciseId: bench, sets: 3, repMin: 8, repMax: 12 })])
    await updatePlanExercise(pe.id, { sets: 6 }, db)
    expect((await db.sessions.get(s.id))?.targets?.[0].sets).toBe(3)
  })

  it('lässt dieselbe Übung nur einmal pro Tag zu', async () => {
    const plan = await createPlan('PPL', db)
    const d = await addPlanDay(plan.id, 'Push', db)
    const a = await addPlanExercise({ planDayId: d.id, exerciseId: bench }, db)
    const b = await addPlanExercise({ planDayId: d.id, exerciseId: bench }, db)
    expect(b.id).toBe(a.id)
    expect(await db.planExercises.count()).toBe(1)
  })

  it('nimmt Standardwerte aus dem Ziel und kann sie auf den ganzen Plan anwenden', async () => {
    const plan = await createPlan('Kraft', db)
    const d = await addPlanDay(plan.id, 'A', db)
    const first = await addPlanExercise({ planDayId: d.id, exerciseId: bench }, db)
    await updatePlan(plan.id, { goal: 'Kraft' }, db)
    const second = await addPlanExercise({ planDayId: d.id, exerciseId: squat }, db)
    expect(second).toMatchObject({ sets: 5, repMin: 3, repMax: 5, restSeconds: 180, rirTarget: 2 })
    expect(await applyGoalDefaults(plan.id, db)).toBe(2)
    expect(await db.planExercises.get(first.id)).toMatchObject({ sets: 5, repMin: 3, repMax: 5 })
  })

  it('startet in der Deload-Woche mit halben Sätzen und lässt das Training aus der Progression', async () => {
    const plan = await createPlan('Block', db)
    const d = await addPlanDay(plan.id, 'A', db)
    await addPlanExercise({ planDayId: d.id, exerciseId: bench, sets: 4 }, db)
    // Block mit 4 Wochen, vor gut 3 Wochen begonnen: jetzt Woche 4 = Deload
    await updatePlan(plan.id, { blockWeeks: 4, blockStartedAt: Date.now() - 3 * 7 * 86_400_000 - 1000 }, db)
    const s = await startSession(d.id, db)
    expect(s.deload).toBe(1)
    expect(s.targets?.[0].sets).toBe(2)
    await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 50, reps: 8 }, db)
    await finishSession(s.id, db)
    expect(await getExerciseHistory(bench, undefined, 4, db)).toEqual([])
  })
})

describe('3/7-Methode', () => {
  it('stellt eine Planübung um und wieder zurück', async () => {
    const plan = await createPlan('P', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: bench }, db)
    await updatePlanExercise(pe.id, { targetWeightKg: 80 }, db)
    await setPlanScheme(pe.id, '3-7', db)
    const on = await db.planExercises.get(pe.id)
    expect(on).toMatchObject({ scheme: '3-7', sets: 2, repMin: 3, repMax: 7, restSeconds: 150 })
    expect(on?.targetWeightKg).toBeUndefined()
    expect(await applyGoalDefaults(plan.id, db)).toBe(0)
    await setPlanScheme(pe.id, 'gerade', db)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ scheme: 'gerade', sets: 3, repMin: 8, repMax: 12 })
  })

  it('schaltet 3/7 nur für das laufende Training um', async () => {
    const plan = await createPlan('P', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: bench }, db)
    await addPlanExercise({ planDayId: day.id, exerciseId: squat }, db)
    const s = await startSession(day.id, db)
    const targetOf = async (id: string) => (await db.sessions.get(s.id))?.targets?.find((t) => t.exerciseId === id)
    await setSession37(s.id, bench, true, db)
    expect(await targetOf(bench)).toMatchObject({ scheme: '3-7', sets: 2 })
    expect(await targetOf(squat)).toMatchObject({ sets: 3 })
    expect((await db.planExercises.get(pe.id))?.scheme).toBeUndefined()
    const set = await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 50, reps: 3, scheme: '3-7' }, db)
    expect(set.scheme).toBe('3-7')
    await setSession37(s.id, bench, false, db)
    expect(await targetOf(bench)).toMatchObject({ sets: 3, repMin: 8 })
  })
})

describe('Übung im Training tauschen', () => {
  let row: string
  let dayId: string
  beforeEach(async () => {
    row = (await db.exercises.toArray()).find((e) => e.id !== bench && e.id !== squat && e.id !== 'seed-plank')!.id
    const plan = await createPlan('Test', db)
    dayId = (await addPlanDay(plan.id, 'A', db)).id
    const pe = await addPlanExercise({ planDayId: dayId, exerciseId: bench, sets: 4, repMin: 6, repMax: 8, restSeconds: 150 }, db)
    await updatePlanExercise(pe.id, { targetWeightKg: 80 }, db)
    await addPlanExercise({ planDayId: dayId, exerciseId: squat }, db)
  })
  const load = async (id: string) => (await db.sessions.get(id))!
  const target = async (id: string, ex: string) => (await load(id)).targets?.find((t) => t.exerciseId === ex)

  it('ersetzt eine Übung ohne Sätze an derselben Stelle und lässt den Plan unverändert', async () => {
    const s = await startSession(dayId, db)
    await swapExerciseInSession(s.id, bench, row, db)
    expect((await load(s.id)).exerciseIds).toEqual([row, squat])
    const t = await target(s.id, row)
    expect(t).toMatchObject({ sets: 4, repMin: 6, repMax: 8, restSeconds: 150, replaces: bench })
    expect(t?.targetWeightKg).toBeUndefined()
    expect(await target(s.id, bench)).toBeUndefined()
    const planned = await db.planExercises.where('planDayId').equals(dayId).toArray()
    expect(planned.map((p) => p.exerciseId).sort()).toEqual([bench, squat].sort())
  })

  it('behält eingetragene Sätze und gibt der neuen Übung die restlichen', async () => {
    const s = await startSession(dayId, db)
    await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await swapExerciseInSession(s.id, bench, row, db)
    expect((await load(s.id)).exerciseIds).toEqual([bench, row, squat])
    expect((await target(s.id, bench))?.sets).toBe(1)
    expect((await target(s.id, row))?.sets).toBe(3)
    expect(await getSessionSets(s.id, db)).toHaveLength(1)
  })

  it('stellt beim Zurücktauschen die Sollwerte des Plans wieder her', async () => {
    const s = await startSession(dayId, db)
    await swapExerciseInSession(s.id, bench, row, db)
    await swapExerciseInSession(s.id, row, bench, db)
    expect((await load(s.id)).exerciseIds).toEqual([bench, squat])
    const t = await target(s.id, bench)
    expect(t).toMatchObject({ sets: 4, targetWeightKg: 80 })
    expect(t?.replaces).toBeUndefined()
  })

  it('nimmt den Tausch zurück, aber nicht mehr nach dem ersten Satz', async () => {
    const s = await startSession(dayId, db)
    const first = await swapExerciseInSession(s.id, bench, row, db)
    expect(await undoSwap(first!, db)).toBe(true)
    expect((await load(s.id)).exerciseIds).toEqual([bench, squat])
    expect((await target(s.id, bench))?.targetWeightKg).toBe(80)
    const second = await swapExerciseInSession(s.id, bench, row, db)
    await addSet({ sessionId: s.id, exerciseId: row, weightKg: 50, reps: 8 }, db)
    expect(await undoSwap(second!, db)).toBe(false)
    expect((await load(s.id)).exerciseIds).toEqual([row, squat])
  })

  it('tauscht nicht gegen eine Übung, die schon im Training ist', async () => {
    const s = await startSession(dayId, db)
    expect(await swapExerciseInSession(s.id, bench, squat, db)).toBeUndefined()
    expect((await load(s.id)).exerciseIds).toEqual([bench, squat])
  })

  it('passt 3/7-Vorgaben beim Tausch gegen eine Übung auf Zeit an', async () => {
    const s = await startSession(dayId, db)
    await setSession37(s.id, bench, true, db)
    await swapExerciseInSession(s.id, bench, 'seed-plank', db)
    const t = await target(s.id, 'seed-plank')
    expect(t?.scheme).toBeUndefined()
    expect(t).toMatchObject({ sets: 2, restSeconds: 90 })
  })

  it('kennt nach dem Aus- und Einschalten von 3/7 die Sollwerte der ersetzten Übung', async () => {
    const s = await startSession(dayId, db)
    await swapExerciseInSession(s.id, bench, row, db)
    await setSession37(s.id, row, true, db)
    await setSession37(s.id, row, false, db)
    const t = await target(s.id, row)
    expect(t).toMatchObject({ sets: 4, repMin: 6, replaces: bench })
    expect(t?.targetWeightKg).toBeUndefined()
  })

  it('tauscht auch im freien Training ohne Sollwerte', async () => {
    const s = await startSession(undefined, db)
    await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 }, db)
    await swapExerciseInSession(s.id, bench, row, db)
    expect((await load(s.id)).exerciseIds).toEqual([bench, row])
    expect((await load(s.id)).targets).toEqual([])
  })
})

describe('Plantag trotz offenem Training starten', () => {
  async function planDay(name = 'Push') {
    const plan = await createPlan('Plan', db)
    const day = await addPlanDay(plan.id, name, db)
    await addPlanExercise({ planDayId: day.id, exerciseId: bench }, db)
    return day
  }

  it('verwirft ein leeres Training und startet den Plantag', async () => {
    const day = await planDay()
    const empty = await startSession(undefined, db)
    const s = await startSession(day.id, db)
    expect(s.id).not.toBe(empty.id)
    expect(s.planDayId).toBe(day.id)
    expect(s.exerciseIds).toEqual([bench])
    expect((await db.sessions.get(empty.id))!.deleted).toBe(1)
    expect((await getActiveSession(db))?.id).toBe(s.id)
  })

  it('behält ein Training mit Sätzen, auch wenn es nur Aufwärmsätze sind', async () => {
    const day = await planDay()
    const open = await startSession(undefined, db)
    await addSet({ sessionId: open.id, exerciseId: squat, weightKg: 20, reps: 10, warmup: true }, db)
    expect((await startSession(day.id, db)).id).toBe(open.id)
    expect((await db.sessions.get(open.id))!.deleted).toBe(0)
    expect(await getSessionSets(open.id, db)).toHaveLength(1)
  })

  it('startet denselben Plantag nicht doppelt, auch nicht bei Doppeltipp', async () => {
    const day = await planDay()
    await startSession(undefined, db)
    const [a, b] = await Promise.all([startSession(day.id, db), startSession(day.id, db)])
    expect(b.id).toBe(a.id)
    expect(await db.sessions.filter((s) => !s.deleted).count()).toBe(1)
  })
})
