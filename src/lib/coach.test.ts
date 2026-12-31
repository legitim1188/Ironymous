import { describe, expect, it } from 'vitest'
import { buildSummary, groupBySession, increment, nextSuggestion, pauseDays, suggestNext } from './coach'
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

describe('Wiedereinstieg nach langer Pause', () => {
  const DAY = 86_400_000
  const day = (d: number, kg: number, reps: number, count = 3) =>
    Array.from({ length: count }, () => set(`d${d}`, kg, reps, { createdAt: (d + 1) * DAY }))

  it('steigt ab 3 Wochen leichter ein, statt zu steigern', () => {
    const h = [day(0, 60, 12)]
    expect(suggestNext(h, target, bench, { pauseDays: 20 })).toMatchObject({ kind: 'steigern', weightKg: 62.5 })
    expect(suggestNext(h, target, bench, { pauseDays: 21 })).toMatchObject({ kind: 'deload', weightKg: 55, reps: 8, text: '55 kg × 8: leichter einsteigen nach 3 Wochen Pause' })
    expect(suggestNext(h, target, bench, { pauseDays: 60 })).toMatchObject({ weightKg: 47.5 })
  })

  it('geht auch bei kleinen Gewichten mindestens einen Schritt runter', () => {
    const s = suggestNext([day(0, 6, 10)], target, { equipment: 'Kurzhantel', muscleGroup: 'Schultern' }, { pauseDays: 25 })
    expect(s.weightKg).toBe(4)
  })

  it('senkt bei Körpergewicht die Wiederholungen, mit Zusatzgewicht das Gewicht', () => {
    const pullup = { equipment: 'Körpergewicht' as const, muscleGroup: 'Rücken' as const }
    expect(suggestNext([day(0, 0, 10)], target, pullup, { pauseDays: 25 })).toMatchObject({ weightKg: 0, reps: 9 })
    expect(suggestNext([day(0, 2.5, 10)], target, pullup, { pauseDays: 25 })).toMatchObject({ weightKg: 0, reps: 8, text: expect.stringContaining('ohne Zusatzgewicht') })
  })

  it('verkürzt die Haltezeit und senkt das Gewicht bei 3/7', () => {
    const plank = { name: 'Plank', timed: 1 as const, equipment: 'Körpergewicht' as const, muscleGroup: 'Bauch' as const }
    const hold = [set('a', 0, 0, { seconds: 60 })]
    expect(suggestNext([hold], { ...target, secMin: 30, secMax: 60 }, plank, { pauseDays: 25 })).toMatchObject({ seconds: 55 })
    const mini = [3, 4, 5, 6, 7].map((r) => set('a', 50, r, { scheme: '3-7' }))
    expect(suggestNext([mini], { ...target, sets: 1, scheme: '3-7' }, bench, { pauseDays: 25 })).toMatchObject({ kind: 'deload', weightKg: 45 })
  })

  it('führt nach dem Einstieg zügig zum alten Gewicht zurück', () => {
    expect(suggestNext([day(0, 60, 12), day(25, 55, 8)], target, bench)).toMatchObject({ kind: 'steigern', weightKg: 60, reps: 8, text: '60 kg × 8: zurück zum Gewicht vor der Pause' })
    expect(suggestNext([day(0, 100, 8), day(70, 80, 8)], target, bench)).toMatchObject({ weightKg: 87.5, text: expect.stringContaining('Richtung 100 kg') })
    expect(suggestNext([day(0, 100, 8), day(70, 80, 8), day(73, 87.5, 8)], target, bench).weightKg).toBe(97.5)
    // Zu schwer: erst einmal halten
    expect(suggestNext([day(0, 60, 12), day(25, 55, 6)], target, bench)).toMatchObject({ kind: 'halten', weightKg: 55 })
    // Altes Gewicht wieder erreicht: normale Steigerung
    expect(suggestNext([day(0, 60, 12), day(25, 55, 8), day(28, 60, 8)], target, bench)).toMatchObject({ kind: 'wiederholungen', weightKg: 60, reps: 9 })
  })

  it('zählt Deload-Trainings als Training, Aufwärmsätze nicht', () => {
    const now = 40 * DAY
    expect(pauseDays([], now)).toBe(0)
    expect(pauseDays([...day(9, 60, 8), set('w', 20, 10, { warmup: 1, createdAt: 39 * DAY })], now)).toBe(30)
    const ex = { id: 'ex', name: 'Bankdrücken', ...bench, updatedAt: 0, deleted: 0 as const }
    const session = (id: string, d: number, deload?: 1) => ({ id, startedAt: d * DAY, endedAt: d * DAY + 1, exerciseIds: ['ex'], deload, updatedAt: 0, deleted: 0 as const })
    const data = { sessions: [session('d9', 10), session('d29', 30, 1)], sets: [...day(9, 60, 12), ...day(29, 55, 8)] }
    expect(nextSuggestion(ex as never, data, undefined, now)).toMatchObject({ kind: 'steigern', weightKg: 62.5 })
    expect(nextSuggestion(ex as never, { ...data, sessions: data.sessions.slice(0, 1) }, undefined, now)).toMatchObject({ kind: 'deload', weightKg: 55 })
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
