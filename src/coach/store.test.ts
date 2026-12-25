import { describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { addPlanDay, createPlan } from '../db/repo'

describe('Coach-Antwort als neuen Plan anlegen', () => {
  it('legt den Plan auch an, wenn die Vorschläge schon in einen anderen Plan übernommen wurden', async () => {
    await db.open()
    const ppl = await createPlan('PPL')
    await addPlanDay(ppl.id, 'Push')
    const p = (exercise: string, day: string) => ({
      exercise, day, sets: 3, repMin: 0, repMax: 0, secMin: 30, secMax: 45, targetWeightKg: 0, reason: '',
      muscleGroup: 'Beine', equipment: 'Körpergewicht',
    })
    localStorage.setItem('ironymous.coach.chat', JSON.stringify([
      { role: 'user', content: 'Mobility bitte', planId: ppl.id },
      { role: 'assistant', content: 'Hier', planId: ppl.id, proposals: [p('Couch Stretch', 'Hüfte'), p('Wall Slides', 'Oberkörper')] },
    ]))
    vi.resetModules()
    const store = await import('./store')
    // Erst normal übernommen: landet im offenen Plan PPL
    await store.applyAllCoachProposals(1)
    expect(store.getCoachState().messages[1].proposals?.every((x) => x.applied)).toBe(true)
    expect((await db.plans.toArray()).filter((x) => !x.deleted)).toHaveLength(1)
    // Dann als eigenen Plan
    await store.applyAllCoachProposals(1, 'Mobility')
    const mobility = (await db.plans.toArray()).find((x) => x.name === 'Mobility')
    expect(mobility).toBeDefined()
    const days = (await db.planDays.toArray()).filter((d) => d.planId === mobility!.id)
    expect(days.map((d) => d.name).sort()).toEqual(['Hüfte', 'Oberkörper'])
    expect(store.getCoachState().messages[1].proposals?.[0].appliedTo).toBe('Mobility · Hüfte (neu)')
  })
})
