import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { addPlanDay, addPlanExercise, addSet, createPlan, finishSession, startSession, updatePlan } from '../db/repo'
import { estimateMinutes } from '../lib/plan'
import PlanDayList from './PlanDayList'

let dayId: string
let planId: string

beforeEach(async () => {
  await db.open()
  const bench = (await db.exercises.where('name').equals('Bankdrücken').first())!.id
  const plan = await createPlan('PPL')
  planId = plan.id
  dayId = (await addPlanDay(plan.id, 'Push')).id
  await addPlanExercise({ planDayId: dayId, exerciseId: bench, sets: 4, repMin: 6, repMax: 8, restSeconds: 120 })
  const s = await startSession()
  await addSet({ sessionId: s.id, exerciseId: bench, weightKg: 80, reps: 8 })
  await finishSession(s.id)
})
afterEach(async () => {
  cleanup()
  await db.delete()
})

async function openPreview(onStart = vi.fn()) {
  render(
    <MemoryRouter>
      <PlanDayList title="Nach Plan" onStart={onStart} />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Push/ }))
  const dialog = within(await screen.findByRole('dialog'))
  await dialog.findByText('Push')
  return { onStart, dialog }
}

it('zeigt erst die Übungen und startet nur über den Knopf', async () => {
  const { onStart, dialog } = await openPreview()
  expect(dialog.getByText('Bankdrücken')).toBeTruthy()
  expect(dialog.getByText(/^4 × 6–8 Wdh\./)).toBeTruthy()
  expect(dialog.getByText(/Letztes Mal: 80 kg × 8/)).toBeTruthy()
  expect(onStart).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Training starten' }))
  expect(onStart).toHaveBeenCalledExactlyOnceWith(dayId)
})

it('zeigt die Empfehlung für heute, nach langer Pause leichter', async () => {
  const first = await openPreview()
  expect(first.dialog.getByText('Heute:').parentElement!.textContent).toBe('Heute: 80 kg × 8 in jedem geplanten Satz')
  cleanup()
  await db.sets.toCollection().modify((s) => void (s.createdAt -= 30 * 86_400_000))
  const { dialog } = await openPreview()
  expect(dialog.getByText('Heute:').parentElement!.textContent).toBe('Heute: 72,5 kg × 6: leichter einsteigen nach 4 Wochen Pause')
})

it('schließt ohne Start', async () => {
  const { onStart, dialog } = await openPreview()
  fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(onStart).not.toHaveBeenCalled()
})

it('zeigt in der Deload-Woche die halbierten Sätze', async () => {
  await updatePlan(planId, { blockWeeks: 4 })
  await db.plans.update(planId, { blockStartedAt: Date.now() - 22 * 86_400_000 })
  const { dialog } = await openPreview()
  expect(dialog.getByText(/^2 × 6–8 Wdh\./)).toBeTruthy()
  expect(dialog.getByText(/^Leichtere Woche: halbe Sätze/)).toBeTruthy()
})

it('schätzt die Dauer aus Sätzen, Haltezeit und Pausen', () => {
  const t = { exerciseId: 'a', sets: 4, repMin: 8, repMax: 10, restSeconds: 120 }
  expect(estimateMinutes([t, t, t])).toBe(30)
  expect(estimateMinutes([{ ...t, secMin: 30, secMax: 180 }], () => true)).toBe(20)
})
