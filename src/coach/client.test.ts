import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { addPlanDay, addPlanExercise, createPlan } from '../db/repo'
import { applyProposal, findPlanMatches } from './client'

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
