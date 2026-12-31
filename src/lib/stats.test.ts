import { describe, expect, it } from 'vitest'
import type { Exercise, Session, SetEntry } from '../db/types'
import { exerciseHistory, personalRecords, sumWeeks, weekStart, weeklySummary } from './stats'

const DAY = 86_400_000
const now = new Date('2026-12-18T12:00:00').getTime() // Freitag
const session = (id: string, daysAgo: number): Session => ({
  id, startedAt: now - daysAgo * DAY, endedAt: now - daysAgo * DAY + 3_600_000, exerciseIds: [], deleted: 0, updatedAt: 0,
})
let n = 0
const set = (sessionId: string, exerciseId: string, weightKg: number, reps: number, warmup = 0): SetEntry => ({
  id: `s${n++}`, sessionId, exerciseId, setNumber: 1, weightKg, reps, warmup: warmup as 0 | 1, createdAt: n, deleted: 0, updatedAt: 0,
})
const bench: Exercise = { id: 'b', name: 'Bankdrücken', muscleGroup: 'Brust', equipment: 'Langhantel', custom: 0, deleted: 0, updatedAt: 0 }

describe('weekStart', () => {
  it('liefert den Montag der Woche', () => {
    expect(new Date(weekStart(now)).getDay()).toBe(1)
    expect(new Date(weekStart(now)).getDate()).toBe(14)
  })
})

describe('Statistik', () => {
  const sessions = [session('a', 40), session('b', 10), session('c', 1)]
  const sets = [
    set('a', 'b', 40, 10, 1), // Aufwärmsatz zählt nicht
    set('a', 'b', 70, 8),
    set('b', 'b', 75, 8),
    set('c', 'b', 80, 6),
    set('c', 'b', 77.5, 8),
  ]

  it('zählt Trainings und Volumen je Woche', () => {
    const weeks = weeklySummary(sessions, sets, 12, now)
    expect(weeks).toHaveLength(12)
    expect(weeks.at(-1)).toMatchObject({ sessions: 1, volume: 80 * 6 + 77.5 * 8 })
    expect(weeks.reduce((s, w) => s + w.sessions, 0)).toBe(3)
  })

  it('fasst Trainings und Volumen je Zeitraum zusammen', () => {
    const weeks = weeklySummary(sessions, sets, 52, now)
    const thisWeek = 80 * 6 + 77.5 * 8
    expect(sumWeeks(weeks, 1)).toEqual({ start: weekStart(now), sessions: 1, volume: thisWeek })
    expect(sumWeeks(weeks, 3)).toMatchObject({ sessions: 2, volume: thisWeek + 75 * 8 })
    expect(sumWeeks(weeks, 4)).toMatchObject({ sessions: 2, volume: thisWeek + 75 * 8 })
    expect(sumWeeks(weeks, 52)).toMatchObject({ sessions: 3, volume: thisWeek + 75 * 8 + 70 * 8 })
  })

  it('baut den Verlauf je Übung ohne Aufwärmsätze', () => {
    const h = exerciseHistory('b', sessions, sets)
    expect(h.map((p) => p.topWeight)).toEqual([70, 75, 80])
    expect(h[0].sets).toBe(1)
    expect(h[2].e1rm).toBe(98.2) // 77,5 × (1 + 8/30)
  })

  it('findet Rekorde und den Trend', () => {
    const [pr] = personalRecords([bench], sessions, sets, now)
    expect(pr.weightKg).toBe(77.5)
    expect(pr.reps).toBe(8)
    expect(pr.trendPct).toBeCloseTo(((98.2 - 88.7) / 88.7) * 100, 0)
  })
})

describe('muscleHeatmap', () => {
  it('zählt Arbeitssätze je Muskelgruppe und Woche', async () => {
    const { muscleHeatmap } = await import('./stats')
    const now = new Date('2026-12-16T12:00:00').getTime()
    const ex: Exercise[] = [
      { id: 'b', name: 'Bank', muscleGroup: 'Brust', equipment: 'Langhantel', custom: 0, deleted: 0, updatedAt: 0 },
    ]
    const sess: Session[] = [{ id: 's', startedAt: now - 3600000, endedAt: now, exerciseIds: [], updatedAt: 0, deleted: 0 }]
    const mk = (warmup: 0 | 1): SetEntry => ({ id: crypto.randomUUID(), sessionId: 's', exerciseId: 'b', setNumber: 1, weightKg: 60, reps: 8, warmup, createdAt: 0, updatedAt: 0, deleted: 0 as const })
    const h = muscleHeatmap(ex, sess, [mk(0), mk(0), mk(1)], 4, now)
    expect(h.weekStarts).toHaveLength(4)
    expect(h.rows).toEqual([{ group: 'Brust', counts: [0, 0, 0, 2], total: 2 }])
  })
})
