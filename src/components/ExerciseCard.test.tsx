import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { db } from '../db/db'
import { addExerciseToSession, addSet, getActiveSession, getSessionSets, startSession } from '../db/repo'
import SessionView from './SessionView'

const BENCH = 'seed-bankdruecken'

beforeEach(async () => {
  await db.open()
  await addExerciseToSession((await startSession()).id, BENCH)
})
afterEach(async () => {
  cleanup()
  await db.delete()
})

async function show() {
  const session = (await getActiveSession())!
  render(
    <MemoryRouter>
      <SessionView session={session} onFinished={() => {}} />
    </MemoryRouter>,
  )
  return session
}

it('korrigiert einen gespeicherten Satz und übernimmt die Werte für den nächsten', async () => {
  const s = (await getActiveSession())!
  await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 60, reps: 8 })
  await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 600, reps: 8, rir: 1 })
  await show()
  fireEvent.click(await screen.findByRole('button', { name: 'Satz 2 mit 600 kg × 8 ändern' }))
  const form = within(screen.getByRole('form', { name: 'Satz 2 ändern' }))
  fireEvent.change(form.getByLabelText('Gewicht'), { target: { value: '62,5' } })
  fireEvent.click(form.getByRole('button', { name: /^1 Wiederholungen in Reserve/ }))
  fireEvent.click(form.getByRole('button', { name: 'Übernehmen' }))
  expect(await screen.findByRole('button', { name: 'Satz 2 mit 62,5 kg × 8 ändern' })).toBeTruthy()
  const sets = await getSessionSets(s.id)
  expect(sets.map((x) => [x.weightKg, x.reps, x.rir])).toEqual([[60, 8, undefined], [62.5, 8, undefined]])
  await waitFor(() => expect(screen.getByRole('button', { name: /Satz 3 speichern/ }).textContent).toContain('62,5 kg × 8'))
})

it('lässt die Eingabe in Ruhe, wenn ein früherer Satz geändert wird', async () => {
  const s = (await getActiveSession())!
  await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 60, reps: 8 })
  await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 70, reps: 8 })
  await show()
  fireEvent.click(await screen.findByRole('button', { name: 'Satz 1 mit 60 kg × 8 ändern' }))
  const form = within(screen.getByRole('form', { name: 'Satz 1 ändern' }))
  fireEvent.change(form.getByLabelText('Wdh.'), { target: { value: '9' } })
  fireEvent.click(form.getByRole('button', { name: 'Übernehmen' }))
  expect(await screen.findByRole('button', { name: 'Satz 1 mit 60 kg × 9 ändern' })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Satz 3 speichern/ }).textContent).toContain('70 kg × 8')
})

it('legt eine Notiz über das Menü der Übung an', async () => {
  await show()
  fireEvent.click(await screen.findByRole('button', { name: 'Mehr zu Bankdrücken' }))
  fireEvent.click(screen.getByRole('button', { name: 'Notiz hinzufügen' }))
  fireEvent.change(screen.getByLabelText('Notiz zu Bankdrücken'), { target: { value: 'Bank Stufe 3' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByRole('button', { name: /Notiz zu Bankdrücken bearbeiten: Bank Stufe 3/ })).toBeTruthy()
})
