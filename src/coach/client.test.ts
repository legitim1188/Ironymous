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
    // Neue Übung (nicht im Katalog): wird als eigene Übung am einzigen Tag angelegt
    const fresh = await applyProposal({ ...proposal, exercise: 'Landmine Press', muscleGroup: 'Schultern', equipment: 'Langhantel' }, undefined, db)
    expect(fresh.applied?.label).toBe('Ganzkörper · A (neu)')
    const ex = (await db.exercises.toArray()).find((e) => e.name === 'Landmine Press')
    expect(ex).toMatchObject({ muscleGroup: 'Schultern', equipment: 'Langhantel', custom: 1 })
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

describe('Wochenprogramm vom Coach übernehmen', () => {
  it('legt Tage und Übungen in einem leeren Plan an', async () => {
    const db = await setup()
    const plan = await createPlan('Neu', db)
    const program = [
      { ...proposal, exercise: 'Bankdrücken', day: 'Push' },
      { ...proposal, exercise: 'kniebeuge', day: 'Beine', sets: 5, repMin: 5, repMax: 5, targetWeightKg: 0 },
      { ...proposal, exercise: 'Schrägbankdrücken', day: 'push' },
    ]
    for (const p of program) expect((await applyProposal(p, undefined, db, plan.id)).applied).not.toBeNull()
    const days = (await db.planDays.toArray()).filter((d) => d.planId === plan.id).sort((a, b) => a.order - b.order)
    expect(days.map((d) => d.name)).toEqual(['Push', 'Beine'])
    const pes = await db.planExercises.toArray()
    expect(pes.filter((pe) => pe.planDayId === days[0].id)).toHaveLength(2)
    expect(pes.find((pe) => pe.planDayId === days[1].id)).toMatchObject({ sets: 5, repMin: 5, repMax: 5 })
    // Katalogübung wiederverwendet, keine Kopie angelegt
    expect((await db.exercises.toArray()).filter((e) => e.name.toLowerCase() === 'kniebeuge')).toHaveLength(1)
  })

  it('fragt bei mehreren Tagen ohne Angabe nach dem Tag', async () => {
    const db = await setup()
    const plan = await createPlan('PPL', db)
    await addPlanDay(plan.id, 'Push', db)
    const pull = await addPlanDay(plan.id, 'Pull', db)
    const res = await applyProposal({ ...proposal, exercise: 'Latzug' }, undefined, db, plan.id)
    expect(res.applied).toBeNull()
    expect(res.choices.map((c) => c.label)).toEqual(['PPL · Push (neu)', 'PPL · Pull (neu)'])
    const chosen = await applyProposal({ ...proposal, exercise: 'Latzug' }, res.choices[1].planExerciseId, db, plan.id)
    expect(chosen.applied?.label).toBe('PPL · Pull (neu)')
    expect((await db.planExercises.toArray()).filter((pe) => pe.planDayId === pull.id)).toHaveLength(1)
  })

  it('legt ohne Plan-Bezug nichts an, wenn mehrere Pläne aktiv sind', async () => {
    const db = await setup()
    await createPlan('A', db)
    await createPlan('B', db)
    expect((await applyProposal({ ...proposal, day: 'Push' }, undefined, db)).applied).toBeNull()
    expect(await db.planDays.count()).toBe(0)
  })
})

describe('Vorschläge mit 3/7-Methode', () => {
  it('stellt eine Übung auf 3/7 um und wieder zurück', async () => {
    const db = await setup()
    const plan = await createPlan('P', db)
    const day = await addPlanDay(plan.id, 'A', db)
    const pe = await addPlanExercise({ planDayId: day.id, exerciseId: 'seed-bankdruecken' }, db)
    await applyProposal({ ...proposal, sets: 2, repMin: 3, repMax: 7, targetWeightKg: 50, scheme: '3-7' }, undefined, db)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ scheme: '3-7', sets: 2, repMin: 3, repMax: 7, targetWeightKg: 50, restSeconds: 150 })
    await applyProposal({ ...proposal, scheme: 'normal' }, undefined, db)
    expect(await db.planExercises.get(pe.id)).toMatchObject({ scheme: 'gerade', sets: 4, repMin: 6, repMax: 8, targetWeightKg: 62.5, restSeconds: 90 })
  })
})

describe('Coach-Programm als eigenen Plan anlegen', () => {
  it('legt den Plan mit dem genannten Namen an, auch aus einem anderen Plan heraus', async () => {
    const db = await setup()
    const ppl = await createPlan('PPL', db)
    await addPlanDay(ppl.id, 'Push', db)
    const mob = (exercise: string, day: string) =>
      ({ ...proposal, exercise, day, plan: 'Mobility', muscleGroup: 'Beine', equipment: 'Körpergewicht', repMin: 0, repMax: 0, secMin: 30, secMax: 45 })
    for (const p of [mob('90/90 Hüftrotation', 'Hüfte'), mob('Couch Stretch', 'Hüfte'), mob('Thoracic Opener', 'Oberkörper')]) {
      expect((await applyProposal(p, undefined, db, ppl.id)).applied?.label).toMatch(/^Mobility · /)
    }
    const plans = (await db.plans.toArray()).filter((x) => !x.deleted)
    expect(plans.map((x) => x.name).sort()).toEqual(['Mobility', 'PPL'])
    const mobility = plans.find((x) => x.name === 'Mobility')!
    const days = (await db.planDays.toArray()).filter((d) => d.planId === mobility.id).sort((a, b) => a.order - b.order)
    expect(days.map((d) => d.name)).toEqual(['Hüfte', 'Oberkörper'])
    expect((await db.planExercises.toArray()).filter((pe) => pe.planDayId === days[0].id)).toHaveLength(2)
    // PPL bleibt unverändert
    expect((await db.planDays.toArray()).filter((d) => d.planId === ppl.id)).toHaveLength(1)
  })
})
