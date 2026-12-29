import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { addExerciseToSession, addSet, finishSession, getActiveSession, startSession } from '../db/repo'
import { chime } from '../lib/feedback'
import TrainingPage from '../pages/TrainingPage'

vi.mock('../lib/feedback', () => ({ chime: vi.fn(), tick: vi.fn(), unlockAudio: vi.fn() }))

beforeEach(async () => {
  localStorage.clear()
  vi.mocked(chime).mockClear()
  await db.open()
  const bench = (await db.exercises.where('name').equals('Bankdrücken').first())!.id
  const old = await startSession()
  await addSet({ sessionId: old.id, exerciseId: bench, weightKg: 80, reps: 8 })
  await finishSession(old.id)
  await addExerciseToSession((await startSession()).id, bench)
})
afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await db.delete()
})

function renderApp() {
  render(
    <MemoryRouter initialEntries={['/training']}>
      <Link to="/training">Training</Link>
      <Link to="/daten">Daten</Link>
      <Routes>
        <Route path="/training" element={<TrainingPage />} />
        <Route path="/daten" element={<p>Datenseite</p>} />
      </Routes>
    </MemoryRouter>,
  )
}
const go = (name: string) => fireEvent.click(screen.getByRole('link', { name }))
const later = (ms: number) => {
  const at = Date.now() + ms
  vi.spyOn(Date, 'now').mockImplementation(() => at)
}
const secondsLeft = () => {
  const [, m, s] = screen.getByRole('timer').textContent!.match(/Pause (\d+):(\d+)/)!
  return Number(m) * 60 + Number(s)
}

async function saveSetAndLeave() {
  renderApp()
  fireEvent.click(await screen.findByRole('button', { name: /Satz 1 speichern/ }))
  await screen.findByRole('timer')
  fireEvent.click(screen.getByRole('button', { name: 'Pause 15 Sekunden länger' }))
  const left = secondsLeft()
  go('Daten')
  expect(screen.queryByRole('timer')).toBeNull()
  return left
}

it('läuft nach einem Seitenwechsel mit der richtigen Restzeit weiter', async () => {
  const before = await saveSetAndLeave()
  later(20_000)
  go('Training')
  await screen.findByRole('timer')
  expect(Math.abs(before - 20 - secondsLeft())).toBeLessThanOrEqual(2)
})

it('zeigt eine inzwischen abgelaufene Pause ohne verspäteten Ton', async () => {
  const before = await saveSetAndLeave()
  later((before + 30) * 1000)
  go('Training')
  expect(await screen.findByText('Pause vorbei')).toBeTruthy()
  expect(chime).not.toHaveBeenCalled()
})

it('bleibt weg, wenn die Pause beendet wurde oder das Training ein anderes ist', async () => {
  await saveSetAndLeave()
  go('Training')
  fireEvent.click(await screen.findByRole('button', { name: 'Weiter' }))
  go('Daten')
  go('Training')
  await screen.findByRole('button', { name: /Satz 2 speichern/ })
  expect(screen.queryByRole('timer')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: /Satz 2 speichern/ }))
  await screen.findByRole('timer')
  go('Daten')
  await finishSession((await getActiveSession())!.id)
  await startSession()
  go('Training')
  await screen.findByRole('heading', { name: 'Freies Training' })
  expect(screen.queryByRole('timer')).toBeNull()
})
