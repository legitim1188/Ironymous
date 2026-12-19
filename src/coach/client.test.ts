import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { addPlanDay, addPlanExercise, createPlan, updatePlan } from '../db/repo'
import { applyProposal, findPlanMatches } from './client'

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
