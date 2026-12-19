import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { addExerciseToSession, addPlanDay, addPlanExercise, addSet, createPlan, startSession } from '../db/repo'
import { applyProposal, findPlanMatches, wireContent } from './client'
import { planContext, sessionContext } from './context'

describe('Coach-Vorschläge übernehmen', () => {
  it('ändert passende Übungen im aktiven Plan', async () => {
    const db = new IronymousDB(`coach-${Math.random()}`)
    await db.open()
    const plan = await createPlan('Ganzkörper', db)
    const dayA = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: dayA.id, exerciseId: 'seed-bankdruecken' }, db)
    expect(await findPlanMatches('bankdrücken', db)).toHaveLength(1)
    const n = await applyProposal(
      { exercise: 'Bankdrücken', sets: 4, repMin: 6, repMax: 8, targetWeightKg: 62.5, reason: 'x' },
      db,
    )
    expect(n).toBe(1)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ sets: 4, repMin: 6, repMax: 8, targetWeightKg: 62.5 })
    expect(await applyProposal({ exercise: 'Gibt es nicht', sets: 3, repMin: 8, repMax: 12, targetWeightKg: 0, reason: '' }, db)).toBe(0)
  })
})

describe('Coach im Kontext', () => {
  it('übernimmt Vorschläge nur in den angegebenen Plan', async () => {
    const db = new IronymousDB(`coach-${Math.random()}`)
    await db.open()
    const a = await createPlan('A', db)
    const b = await createPlan('B', db)
    const peA = await addPlanExercise({ planDayId: (await addPlanDay(a.id, 'Tag', db)).id, exerciseId: 'seed-bankdruecken' }, db)
    const peB = await addPlanExercise({ planDayId: (await addPlanDay(b.id, 'Tag', db)).id, exerciseId: 'seed-bankdruecken' }, db)
    const n = await applyProposal({ exercise: 'Bankdrücken', sets: 5, repMin: 5, repMax: 5, targetWeightKg: 80, reason: '' }, db, b.id)
    expect(n).toBe(1)
    expect((await db.planExercises.get(peB.id))?.sets).toBe(5)
    expect((await db.planExercises.get(peA.id))?.sets).not.toBe(5)
  })

  it('schickt den Kontext vor der Frage mit, zeigt ihn aber nicht an', () => {
    expect(wireContent({ role: 'user', content: 'Wie weiter?', context: 'Im Training.' })).toBe('[Kontext: Im Training.]\n\nWie weiter?')
    expect(wireContent({ role: 'assistant', content: 'Antwort', context: 'x' })).toBe('Antwort')
  })

  it('beschreibt das laufende Training und den Plan ohne IDs', async () => {
    const db = new IronymousDB(`coach-${Math.random()}`)
    await db.open()
    const plan = await createPlan('PPL', db)
    const day = await addPlanDay(plan.id, 'Push', db)
    await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-bankdruecken' }, db)
    const session = await startSession(day.id, db)
    await addExerciseToSession(session.id, 'seed-bankdruecken', db)
    await addSet({ sessionId: session.id, exerciseId: 'seed-bankdruecken', weightKg: 60, reps: 8, rir: 2 }, db)
    const ctx = await sessionContext(session.id, 'seed-bankdruecken', db)
    expect(ctx).toContain('Tag „Push“ aus Plan „PPL“')
    expect(ctx).toContain('Bankdrücken (Soll 3×8–12): 60×8(2)')
    expect(ctx).toContain('Übung „Bankdrücken“')
    expect(ctx).not.toContain(session.id)
    const pctx = await planContext(plan.id, day.id, db)
    expect(pctx).toContain('Plan „PPL“')
    expect(pctx).toContain('Push: Bankdrücken 3×8–12')
    expect(pctx).not.toContain(plan.id)
  })
})
