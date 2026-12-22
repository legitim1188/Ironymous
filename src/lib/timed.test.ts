import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { applyProposal } from '../coach/client'
import { sessionContext } from '../coach/context'
import { IronymousDB } from '../db/db'
import { addPlanDay, addPlanExercise, addSet, createPlan, startSession, updatePlanExercise, updateSet } from '../db/repo'
import type { Exercise, Session, SetEntry } from '../db/types'
import { buildSummary, suggestNext } from './coach'
import { describeTarget } from './plan'
import { exerciseHistory, personalRecords } from './stats'
import { summarizeSession } from './summary'
import { formatSeconds, formatSet, isTimed, secondsRange } from './timed'

const plank: Exercise = { id: 'seed-plank', name: 'Plank', muscleGroup: 'Bauch', equipment: 'Körpergewicht', custom: 0, updatedAt: 0, deleted: 0 }
let n = 0
const hold = (sessionId: string, seconds: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  id: `h${++n}`,
  sessionId,
  exerciseId: 'seed-plank',
  setNumber: n,
  weightKg: 0,
  reps: 0,
  seconds,
  warmup: 0,
  createdAt: n,
  updatedAt: n,
  deleted: 0,
  ...extra,
})
const target = { sets: 2, repMin: 8, repMax: 12, secMin: 30, secMax: 60 }

async function setup() {
  const db = new IronymousDB(`timed-${Math.random()}`)
  await db.open()
  return db
}

describe('Übungen auf Zeit', () => {
  it('erkennt Plank ab Werk, die eigene Einstellung geht vor', () => {
    expect(isTimed(plank)).toBe(true)
    expect(isTimed({ ...plank, timed: 0 })).toBe(false)
    expect(isTimed({ name: 'Bankdrücken' })).toBe(false)
    expect(isTimed({ name: 'Bankdrücken', timed: 1 })).toBe(true)
  })

  it('erkennt selbst angelegte Halteübungen am Namen', () => {
    for (const name of ['Plank', 'Planks', 'Side Plank', 'Plank seitlich', 'Unterarmstütz', 'Wandsitzen', 'Dead Hang']) expect(isTimed({ name }), name).toBe(true)
    for (const name of ['Plank Jacks', 'Plank Row', 'Plank to Push-up', 'Liegestütze', 'Beinheben hängend']) expect(isTimed({ name }), name).toBe(false)
    expect(isTimed({ name: 'Side Plank', timed: 0 })).toBe(false)
  })

  it('formatiert Zeiten, Sätze und Sollwerte', () => {
    expect(formatSeconds(45)).toBe('45 s')
    expect(formatSeconds(90)).toBe('1:30 min')
    expect(formatSet({ weightKg: 0, reps: 0, seconds: 45 })).toBe('45 s')
    expect(formatSet({ weightKg: 10, reps: 0, seconds: 45 })).toBe('10 kg × 45 s')
    expect(formatSet({ weightKg: 62.5, reps: 8 })).toBe('62,5 kg × 8')
    expect(describeTarget({ ...target, rirTarget: 2 }, true)).toBe('2 × 30–60 s')
    expect(secondsRange({ secMin: 90 })).toEqual({ min: 90, max: 90 })
    expect(secondsRange({ secMax: 20 })).toEqual({ min: 20, max: 20 })
  })

  it('steigert erst die Zeit, dann das Gewicht', () => {
    expect(suggestNext([], target, plank)).toMatchObject({ kind: 'start', seconds: 30 })
    expect(suggestNext([[hold('a', 45), hold('a', 40)]], target, plank)).toMatchObject({ kind: 'wiederholungen', seconds: 45, weightKg: 0 })
    expect(suggestNext([[hold('a', 60), hold('a', 65)]], target, plank)).toMatchObject({ kind: 'steigern', seconds: 65, weightKg: 0 })
    expect(suggestNext([[hold('a', 60, { weightKg: 10 }), hold('a', 60, { weightKg: 10 })]], target, plank)).toMatchObject({
      kind: 'steigern',
      seconds: 30,
      weightKg: 12.5,
    })
    expect(suggestNext([[hold('a', 60)]], target, plank)).toMatchObject({ kind: 'halten', seconds: 60 })
    expect(suggestNext([[hold('a', 60)]], target, plank, { deload: true })).toMatchObject({ kind: 'deload', seconds: 30 })
  })

  it('ignoriert alte Sätze mit Wiederholungen', () => {
    expect(suggestNext([[hold('a', 0, { seconds: undefined, reps: 12 })]], target, plank)).toMatchObject({ kind: 'start' })
  })

  it('zeigt Fortschritt und Bestwerte in Sekunden', () => {
    const now = Date.now()
    const day = 86_400_000
    const s = (id: string, ago: number): Session => ({ id, startedAt: now - ago * day, endedAt: now - ago * day + 1, exerciseIds: [], updatedAt: 0, deleted: 0 })
    const sessions = [s('a', 40), s('b', 2)]
    const sets = [hold('a', 40), hold('b', 60), hold('b', 50)]
    expect(exerciseHistory('seed-plank', sessions, sets).map((p) => p.seconds)).toEqual([40, 60])
    expect(personalRecords([plank], sessions, sets, now)[0]).toMatchObject({ seconds: 60, trendPct: 50 })
    expect(summarizeSession(sessions[1], sessions, sets)).toMatchObject({ volume: 0, records: [{ exerciseId: 'seed-plank', seconds: 60 }] })
    const text = buildSummary({ exercises: [plank], sessions, sets, plans: [], planDays: [], planExercises: [] }, now)
    expect(text).toContain('Plank [Bauch, Körpergewicht, auf Zeit]')
    expect(text).toContain('60s, 50s')
  })

  it('speichert Sekunden und übernimmt Sollzeiten ins Training', async () => {
    const db = await setup()
    const plan = await createPlan('Core', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-plank' }, db)
    await updatePlanExercise(pe.id, { secMin: 40, secMax: 80 }, db)
    const session = await startSession(day.id, db)
    expect(session.targets?.[0]).toMatchObject({ secMin: 40, secMax: 80 })
    const set = await addSet({ sessionId: session.id, exerciseId: 'seed-plank', weightKg: 0, reps: 0, seconds: 45 }, db)
    expect(set).toMatchObject({ reps: 0, seconds: 45 })
    await expect(addSet({ sessionId: session.id, exerciseId: 'seed-plank', weightKg: 0, reps: 5, seconds: 0 }, db)).rejects.toThrow()
    await updateSet(set.id, { seconds: 50 }, db)
    expect(await sessionContext(session.id, undefined, db)).toMatch(/Plank \(Soll \d × 40–80 s\): 50s/)
  })

  it('übernimmt Coach-Vorschläge mit Sekunden', async () => {
    const db = await setup()
    const plan = await createPlan('Core', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-plank' }, db)
    const p = { exercise: 'Plank', sets: 4, repMin: 0, repMax: 0, secMin: 45, secMax: 75, targetWeightKg: 0, reason: 'x' }
    await applyProposal(p, undefined, db)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ sets: 4, secMin: 45, secMax: 75, repMin: 8, repMax: 12 })
    await applyProposal({ ...p, exercise: 'Wandsitzen', muscleGroup: 'Beine', equipment: 'Körpergewicht' }, undefined, db)
    expect((await db.exercises.toArray()).find((e) => e.name === 'Wandsitzen')).toMatchObject({ timed: 1, muscleGroup: 'Beine' })
    // Übung mit Wiederholungen: Sekunden werden nicht übernommen
    const bench = await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-bankdruecken' }, db)
    await applyProposal({ ...p, exercise: 'Bankdrücken' }, undefined, db)
    const after = await db.planExercises.get(bench.id)
    expect(after).toMatchObject({ repMin: 8, repMax: 12 })
    expect(after?.secMin).toBeUndefined()
  })

  it('kennt keine 3/7-Methode bei Zeitübungen', async () => {
    const db = await setup()
    const plan = await createPlan('Core', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-plank' }, db)
    const p = { exercise: 'Plank', sets: 3, repMin: 0, repMax: 0, secMin: 40, secMax: 70, targetWeightKg: 0, reason: 'x', scheme: '3-7' as const }
    await applyProposal(p, undefined, db)
    const after = await db.planExercises.get(pe.id)
    expect(after).toMatchObject({ sets: 3, secMin: 40, secMax: 70 })
    expect(after?.scheme).not.toBe('3-7')
    expect(suggestNext([[hold('a', 45)]], { ...target, sets: 1, scheme: '3-7' }, plank)).toMatchObject({ seconds: 50 })
    expect(describeTarget({ ...target, scheme: '3-7' }, true)).toBe('2 × 30–60 s')
  })
})
