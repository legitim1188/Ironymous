import { describe, expect, it } from 'vitest'
import { summarizeSession } from './summary'
import type { Session, SetEntry } from '../db/types'

const session = (id: string, startedAt: number, planDayId?: string): Session => ({
  id, startedAt, endedAt: startedAt + 45 * 60000, planDayId, exerciseIds: [], updatedAt: 0, deleted: 0,
})
let n = 0
const set = (sessionId: string, exerciseId: string, weightKg: number, reps: number, warmup = false): SetEntry => ({
  id: `s${n++}`, sessionId, exerciseId, setNumber: 1, weightKg, reps, warmup: warmup ? 1 : 0, createdAt: n, updatedAt: 0, deleted: 0,
})

describe('summarizeSession', () => {
  it('erkennt neue Bestwerte und vergleicht das Volumen mit dem gleichen Plantag', () => {
    const a = session('a', 1000, 'push')
    const b = session('b', 2000, 'push')
    const sets = [
      set('a', 'bench', 80, 8), set('a', 'bench', 80, 8),
      set('b', 'bench', 20, 10, true), set('b', 'bench', 85, 8), set('b', 'bench', 85, 8),
    ]
    const s = summarizeSession(b, [a, b], sets)
    expect(s.minutes).toBe(45)
    expect(s.workingSets).toBe(2)
    expect(s.volume).toBe(1360)
    expect(s.records).toHaveLength(1)
    expect(s.records[0].exerciseId).toBe('bench')
    expect(s.volumeChangePct).toBe(6.3)
  })

  it('meldet beim ersten Training keinen Rekord', () => {
    const a = session('a', 1000)
    const s = summarizeSession(a, [a], [set('a', 'bench', 60, 10)])
    expect(s.records).toEqual([])
    expect(s.volumeChangePct).toBeUndefined()
  })
})
