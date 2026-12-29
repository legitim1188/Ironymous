import { describe, expect, it } from 'vitest'
import { buildSummary, groupBySession, increment, suggestNext } from './coach'
import type { SetEntry } from '../db/types'

let n = 0
const set = (sessionId: string, weightKg: number, reps: number, extra: Partial<SetEntry> = {}): SetEntry => ({
  id: `s${++n}`,
  sessionId,
  exerciseId: 'ex',
  setNumber: n,
  weightKg,
  reps,
  warmup: 0,
  createdAt: n,
  updatedAt: n,
  deleted: 0,
  ...extra,
})
const target = { sets: 3, repMin: 8, repMax: 12 }
const bench = { equipment: 'Langhantel' as const, muscleGroup: 'Brust' as const }

describe('suggestNext', () => {
  it('startet mit dem Planziel', () => {
    expect(suggestNext([], { ...target, targetWeightKg: 40 }, bench)).toMatchObject({ kind: 'start', weightKg: 40, reps: 8 })
  })

  it('steigert das Gewicht, wenn alle Sätze das obere Ende erreichen', () => {
    const s = suggestNext([[set('a', 60, 12), set('a', 60, 12), set('a', 60, 12)]], target, bench)
    expect(s).toMatchObject({ kind: 'steigern', weightKg: 62.5, reps: 8 })
  })

  it('steigert doppelt bei viel Reserve', () => {
    const s = suggestNext([[set('a', 60, 12, { rir: 3 }), set('a', 60, 12, { rir: 4 }), set('a', 60, 12, { rir: 3 })]], target, bench)
    expect(s.weightKg).toBe(65)
  })

  it('will sonst eine Wiederholung mehr', () => {
    const s = suggestNext([[set('a', 60, 10), set('a', 60, 9), set('a', 60, 9)]], target, bench)
    expect(s).toMatchObject({ kind: 'wiederholungen', weightKg: 60, reps: 10 })
  })

  it('ignoriert Aufwärmsätze', () => {
    const s = suggestNext([[set('a', 20, 15, { warmup: 1 }), set('a', 60, 12), set('a', 60, 12), set('a', 60, 12)]], target, bench)
    expect(s.weightKg).toBe(62.5)
  })

  it('hält das Gewicht unter der Spanne', () => {
    const s = suggestNext([[set('a', 70, 6), set('a', 70, 5), set('a', 70, 5)]], target, bench)
    expect(s).toMatchObject({ kind: 'halten', weightKg: 70, reps: 8 })
  })

  it('schlägt nach drei Trainings ohne Fortschritt einen Deload vor', () => {
    const h = ['a', 'b', 'c'].map((id) => [set(id, 80, 9), set(id, 80, 8), set(id, 80, 8)])
    expect(suggestNext(h, target, bench)).toMatchObject({ kind: 'deload', weightKg: 72.5, reps: 12 })
  })

  it('hält weniger Sätze nicht für Stillstand, wenn die Sätze besser werden', () => {
    const sets = (id: string, n: number, reps: number) => Array.from({ length: n }, () => set(id, 80, reps))
    expect(suggestNext([sets('a', 3, 9), sets('b', 3, 10), sets('c', 2, 11)], target, bench)).toMatchObject({ kind: 'wiederholungen', weightKg: 80, reps: 12 })
    expect(suggestNext([sets('a', 3, 10), sets('b', 3, 10), sets('c', 2, 10)], target, bench).kind).toBe('deload')
  })

  it('nutzt kleinere Schritte bei Isolationsübungen und Kurzhanteln', () => {
    expect(increment('Kabelzug', 'Trizeps')).toBe(1.25)
    expect(increment('Kurzhantel', 'Brust')).toBe(2)
    expect(increment('Körpergewicht', 'Rücken')).toBe(0)
  })
})

describe('groupBySession', () => {
  it('gruppiert nach Training in zeitlicher Reihenfolge', () => {
    const g = groupBySession([set('b', 1, 1, { createdAt: 50 }), set('a', 1, 1, { createdAt: 10 }), set('b', 1, 1, { createdAt: 60 })])
    expect(g.map((x) => x[0].sessionId)).toEqual(['a', 'b'])
    expect(g[1]).toHaveLength(2)
  })
})

describe('buildSummary', () => {
  it('enthält Übungen und Werte, aber keine IDs', () => {
    const now = Date.UTC(2026, 11, 18)
    const text = buildSummary(
      {
        exercises: [{ id: 'seed-bankdruecken', name: 'Bankdrücken', muscleGroup: 'Brust', equipment: 'Langhantel', custom: 0, updatedAt: 0, deleted: 0 }],
        sessions: [{ id: 'sess-uuid', startedAt: now - 86_400_000, endedAt: now, exerciseIds: [], updatedAt: 0, deleted: 0 }],
        sets: [{ ...set('sess-uuid', 60, 10, { rir: 2 }), exerciseId: 'seed-bankdruecken' }],
        plans: [],
        planDays: [],
        planExercises: [],
      },
      now,
    )
    expect(text).toContain('Bankdrücken [Brust, Langhantel]')
    expect(text).toContain('60×10(2)')
    expect(text).not.toContain('sess-uuid')
    expect(text).not.toContain('seed-')
  })
})

describe('suggestNext mit Top-Set, RIR-Ziel und Deload-Woche', () => {
  it('steigert beim Top-Set, sobald das eine schwere Satz oben ist', () => {
    const s = suggestNext(
      [[set('t', 100, 5), set('t', 90, 5), set('t', 90, 4)]],
      { sets: 3, repMin: 3, repMax: 5, scheme: 'topset' },
      bench,
    )
    expect(s).toMatchObject({ kind: 'steigern', weightKg: 102.5 })
  })
  it('steigert doppelt nur bei deutlich mehr Reserve als geplant', () => {
    const sets = (rir: number) => [[set('r', 60, 12, { rir }), set('r', 60, 12, { rir }), set('r', 60, 12, { rir })]]
    expect(suggestNext(sets(3), { ...target, rirTarget: 2 }, bench).weightKg).toBe(62.5)
    expect(suggestNext(sets(4), { ...target, rirTarget: 2 }, bench).weightKg).toBe(65)
  })
  it('schlägt in der Deload-Woche etwa 10 % weniger vor', () => {
    const s = suggestNext([[set('d', 100, 8)]], target, bench, { deload: true })
    expect(s).toMatchObject({ kind: 'deload', weightKg: 90, reps: 8 })
  })
})
