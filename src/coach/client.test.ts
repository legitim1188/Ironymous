import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { addExerciseToSession, addPlanDay, addPlanExercise, addSet, createPlan, startSession, updatePlan } from '../db/repo'
import { applyProposal, findPlanMatches, wireContent } from './client'
import { planContext, sessionContext } from './context'

const proposal = { exercise: 'Bankdrücken', sets: 4, repMin: 6, repMax: 8, targetWeightKg: 62.5, reason: 'x' }

async function setup() {
  const db = new IronymousDB(`coach-${Math.random()}`)
  await db.open()
  return db
}

describe('Coach-Vorschläge übernehmen', () => {
  it('ändert die eine passende Übung im aktiven Plan', async () => {
    const db = await setup()
    const plan = await createPlan('Ganzkörper', db)
    const dayA = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: dayA.id, exerciseId: 'seed-bankdruecken' }, db)
    expect(await findPlanMatches('bankdrücken', db)).toHaveLength(1)
    const res = await applyProposal(proposal, undefined, db)
    expect(res.applied?.planExerciseId).toBe(pe.id)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ sets: 4, repMin: 6, repMax: 8, targetWeightKg: 62.5 })
    const none = await applyProposal({ ...proposal, exercise: 'Gibt es nicht' }, undefined, db)
    expect(none.applied).toBeNull()
    expect(none.choices).toHaveLength(0)
  })

  it('ändert bei mehreren Stellen nichts ohne Auswahl, dann nur die gewählte', async () => {
    const db = await setup()
    const plan = await createPlan('PPL', db)
    const push = await addPlanDay(plan.id, 'Push', db)
    const ok = await addPlanDay(plan.id, 'Oberkörper', db)
    const a = await addPlanExercise({ planDayId: push.id, exerciseId: 'seed-bankdruecken' }, db)
    const b = await addPlanExercise({ planDayId: ok.id, exerciseId: 'seed-bankdruecken' }, db)
    const res = await applyProposal(proposal, undefined, db)
    expect(res.applied).toBeNull()
    expect(res.choices.map((c) => c.label)).toEqual(expect.arrayContaining(['PPL · Push', 'PPL · Oberkörper']))
    expect((await db.planExercises.get(a.id))?.sets).not.toBe(4)

    await applyProposal(proposal, b.id, db)
    expect((await db.planExercises.get(b.id))?.sets).toBe(4)
    expect((await db.planExercises.get(a.id))?.sets).not.toBe(4)
  })

  it('nimmt den vom Coach genannten Tag und ignoriert inaktive Pläne', async () => {
    const db = await setup()
    const plan = await createPlan('PPL', db)
    const push = await addPlanDay(plan.id, 'Push', db)
    const ok = await addPlanDay(plan.id, 'Oberkörper', db)
    await addPlanExercise({ planDayId: push.id, exerciseId: 'seed-bankdruecken' }, db)
    const b = await addPlanExercise({ planDayId: ok.id, exerciseId: 'seed-bankdruecken' }, db)
    const res = await applyProposal({ ...proposal, day: 'oberkörper' }, undefined, db)
    expect(res.applied?.planExerciseId).toBe(b.id)

    await updatePlan(plan.id, { active: 0 }, db)
    expect(await findPlanMatches('Bankdrücken', db)).toHaveLength(0)
  })
})

describe('Coach im Kontext', () => {
  it('übernimmt Vorschläge nur innerhalb des angegebenen Plans, auch wenn er inaktiv ist', async () => {
    const db = await setup()
    const a = await createPlan('A', db)
    const b = await createPlan('B', db)
    const peA = await addPlanExercise({ planDayId: (await addPlanDay(a.id, 'Tag', db)).id, exerciseId: 'seed-bankdruecken' }, db)
    const peB = await addPlanExercise({ planDayId: (await addPlanDay(b.id, 'Tag', db)).id, exerciseId: 'seed-bankdruecken' }, db)
    expect((await applyProposal(proposal, undefined, db)).applied).toBeNull()
    await updatePlan(b.id, { active: 0 }, db)
    const res = await applyProposal({ ...proposal, sets: 5 }, undefined, db, b.id)
    expect(res.applied?.planExerciseId).toBe(peB.id)
    expect((await db.planExercises.get(peB.id))?.sets).toBe(5)
    expect((await db.planExercises.get(peA.id))?.sets).not.toBe(5)
  })

  it('schickt den Kontext vor der Frage mit, zeigt ihn aber nicht an', () => {
    expect(wireContent({ role: 'user', content: 'Wie weiter?', context: 'Im Training.' })).toBe('[Kontext: Im Training.]\n\nWie weiter?')
    expect(wireContent({ role: 'assistant', content: 'Antwort', context: 'x' })).toBe('Antwort')
  })

  it('beschreibt das laufende Training und den Plan ohne IDs', async () => {
    const db = await setup()
    const plan = await createPlan('PPL', db)
    const day = await addPlanDay(plan.id, 'Push', db)
    await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-bankdruecken', sets: 3, repMin: 6, repMax: 8 }, db)
    const session = await startSession(day.id, db)
    await addExerciseToSession(session.id, 'seed-bankdruecken', db)
    await addSet({ sessionId: session.id, exerciseId: 'seed-bankdruecken', weightKg: 60, reps: 8, rir: 2 }, db)
    const ctx = await sessionContext(session.id, 'seed-bankdruecken', db)
    expect(ctx).toContain('Tag „Push“ aus Plan „PPL“')
    expect(ctx).toMatch(/Bankdrücken \(Soll 3 × 6–8 Wdh\.[^)]*\): 60×8\(2\)/)
    expect(ctx).toContain('Übung „Bankdrücken“')
    expect(ctx).not.toContain(session.id)
    const pctx = await planContext(plan.id, day.id, db)
    expect(pctx).toContain('Plan „PPL“')
    expect(pctx).toContain('Push: Bankdrücken 3 × 6–8 Wdh.')
    expect(pctx).not.toContain(plan.id)
  })
})
