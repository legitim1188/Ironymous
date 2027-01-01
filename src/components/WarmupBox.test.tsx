import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  const second = await screen.findByRole<HTMLButtonElement>('button', { name: /Aufwärmsatz 2 mit 60 kg × 4 abhaken/ })
  // Der Satz erscheint, kurz bevor das Speichern des ersten fertig ist. Bis dahin ist der Knopf gesperrt.
  await waitFor(() => expect(second.disabled).toBe(false))
  fireEvent.click(second)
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

it('trägt eigene Aufwärmsätze ein, auch ohne Empfehlung', async () => {
  const session = (await getActiveSession())!
  const pullUps = await idOf('Klimmzüge')
  await db.sessions.update(session.id, { exerciseIds: [pullUps] })
  render(
    <MemoryRouter>
      <SessionView session={(await getActiveSession())!} onFinished={() => {}} />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Eigenen Aufwärmsatz eintragen' }))
  expect(screen.queryByRole('checkbox')).toBeNull()
  const form = within(screen.getByRole('form', { name: 'Eigener Aufwärmsatz' }))
  fireEvent.change(form.getByLabelText(/Wdh/, { selector: 'input' }), { target: { value: '5' } })
  fireEvent.click(form.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText('Aufgewärmt.')).toBeTruthy()
  expect((await getSessionSets(session.id)).map((s) => [s.weightKg, s.reps, s.warmup])).toEqual([[0, 5, 1]])
  // Zählt nicht als Arbeitssatz und startet keine Pause
  expect(screen.getByRole('button', { name: /Satz 1 speichern/ })).toBeTruthy()
  expect(screen.queryByText(/Pause/)).toBeNull()
})

it('ein leichter eigener Satz lässt die Empfehlung stehen', async () => {
  const session = (await getActiveSession())!
  await addSet({ sessionId: session.id, exerciseId: await idOf('Bankdrücken'), weightKg: 20, reps: 10, warmup: true })
  render(
    <MemoryRouter>
      <SessionView session={session} onFinished={() => {}} />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Warmmachen.*2 Sätze/ }))
  expect(screen.getByRole('button', { name: /Aufwärmsatz 1 mit 40 kg/ })).toBeTruthy()
})

it('stellt die Stange nur für diese Übung um', async () => {
  const session = (await getActiveSession())!
  const bench = await idOf('Bankdrücken')
  render(
    <MemoryRouter>
      <SessionView session={session} onFinished={() => {}} />
    </MemoryRouter>,
  )
  const plates = () => [...document.querySelectorAll('.plate')].map((p) => p.textContent)
  const select = await screen.findByRole('combobox', { name: 'Stange bei Bankdrücken' })
  expect(plates()).toEqual(['25', '5'])
  fireEvent.change(select, { target: { value: '0' } })
  await waitFor(() => expect(plates()).toEqual(['25', '15']))
  expect((await db.exercises.get(bench))!.barKg).toBe(0)
  fireEvent.change(select, { target: { value: 'standard' } })
  await waitFor(() => expect(plates()).toEqual(['25', '5']))
  expect((await db.exercises.get(bench))!.barKg).toBeUndefined()
})
