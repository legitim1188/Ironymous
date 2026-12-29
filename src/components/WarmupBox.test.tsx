import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { db } from '../db/db'
import { addExerciseToSession, addSet, finishSession, getActiveSession, getSessionSets, startSession } from '../db/repo'
import SessionView from './SessionView'

const idOf = async (name: string) => (await db.exercises.where('name').equals(name).first())!.id

beforeEach(async () => {
  await db.open()
  const bench = await idOf('Bankdrücken')
  const old = await startSession()
  await addSet({ sessionId: old.id, exerciseId: bench, weightKg: 80, reps: 8 })
  await finishSession(old.id)
  const s = await startSession()
  await addExerciseToSession(s.id, bench)
})
afterEach(async () => {
  cleanup()
  await db.delete()
})

it('hakt Aufwärmsätze ab und schlägt danach das Arbeitsgewicht vor', async () => {
  const session = (await getActiveSession())!
  render(
    <MemoryRouter>
      <SessionView session={session} onFinished={() => {}} />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Warmmachen/ }))
  fireEvent.click(screen.getByRole('button', { name: /Aufwärmsatz 1 mit 40 kg × 8 abhaken/ }))
  fireEvent.click(await screen.findByRole('button', { name: /Aufwärmsatz 2 mit 60 kg × 4 abhaken/ }))
  expect(await screen.findByText('Aufgewärmt.')).toBeTruthy()
  expect((await getSessionSets(session.id)).map((s) => [s.weightKg, s.reps, s.warmup])).toEqual([[40, 8, 1], [60, 4, 1]])
  expect(screen.getByRole('button', { name: /Satz 1 speichern/ }).textContent).toContain('80 kg')
})

it('rechnet mit dem von Hand eingestellten Gewicht', async () => {
  const session = (await getActiveSession())!
  render(
    <MemoryRouter>
      <SessionView session={session} onFinished={() => {}} />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Warmmachen/ }))
  fireEvent.change(screen.getByLabelText(/Gewicht/, { selector: 'input' }), { target: { value: '100' } })
  fireEvent.click(await screen.findByRole('button', { name: /Aufwärmsatz 1 mit 50 kg × 8 abhaken/ }))
  expect(await screen.findByRole('button', { name: /Aufwärmsatz 2 mit 75 kg × 4 abhaken/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Satz 1 speichern/ }).textContent).toContain('100 kg')
})
