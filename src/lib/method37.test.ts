import { describe, expect, it } from 'vitest'
import { suggestNext } from './coach'
import { completed37, format37, repsAt, restAfter } from './method37'
import { describeTarget } from './plan'
import type { SetEntry } from '../db/types'

let n = 0
const session = (id: string, kg: number, reps: number[], scheme?: '3-7'): SetEntry[] =>
  reps.map((r) => ({ id: `s${++n}`, sessionId: id, exerciseId: 'ex', setNumber: n, weightKg: kg, reps: r, warmup: 0, scheme, createdAt: n, updatedAt: n, deleted: 0 }))
const full = [3, 4, 5, 6, 7, 3, 4, 5, 6, 7]
const target = { sets: 2, repMin: 3, repMax: 7, scheme: '3-7' as const }
const bench = { equipment: 'Langhantel' as const, muscleGroup: 'Brust' as const }

describe('3/7-Methode', () => {
  it('kennt Wiederholungen und Pausen je Teilsatz', () => {
    expect(full.map((_, i) => repsAt(i))).toEqual(full)
    expect(full.map((_, i) => restAfter(i, 150))).toEqual([15, 15, 15, 15, 150, 15, 15, 15, 15, 150])
  })

  it('erkennt voll geschaffte Serien', () => {
    expect(completed37(session('a', 50, full), 2)).toBe(true)
    expect(completed37(session('a', 50, full.slice(0, 5)), 2)).toBe(false)
    expect(completed37(session('a', 50, [...full.slice(0, 9), 6]), 2)).toBe(false)
  })

  it('startet mit 70 % des geschätzten Maximums aus normalen Sätzen', () => {
    // 60 kg × 10 ergibt 80 kg 1RM, davon 70 % = 56, abgerundet auf 55
    expect(suggestNext([session('a', 60, [10, 9, 9])], target, bench)).toMatchObject({ kind: 'start', weightKg: 55, reps: 3 })
    expect(suggestNext([], { ...target, targetWeightKg: 45 }, bench)).toMatchObject({ kind: 'start', weightKg: 45 })
  })

  it('steigert erst nach zwei vollen Trainings mit gleichem Gewicht', () => {
    const one = session('a', 50, full, '3-7')
    expect(suggestNext([one], target, bench)).toMatchObject({ kind: 'halten', weightKg: 50 })
    expect(suggestNext([one, session('b', 50, full, '3-7')], target, bench)).toMatchObject({ kind: 'steigern', weightKg: 52.5 })
    expect(suggestNext([one, session('b', 52.5, full, '3-7')], target, bench)).toMatchObject({ kind: 'halten', weightKg: 52.5 })
  })

  it('schlägt nach drei Trainings ohne Fortschritt weniger Gewicht vor', () => {
    const h = ['a', 'b', 'c'].map((id) => session(id, 50, [3, 4, 5, 6, 6, 3, 4, 5, 5, 5], '3-7'))
    expect(suggestNext(h, target, bench)).toMatchObject({ kind: 'deload', weightKg: 45 })
  })

  it('hält 3/7 und normale Sätze in der Progression getrennt', () => {
    const h = [session('a', 60, [12, 12, 12]), session('b', 50, full, '3-7')]
    expect(suggestNext(h, { sets: 3, repMin: 8, repMax: 12 }, bench)).toMatchObject({ kind: 'steigern', weightKg: 62.5 })
  })

  it('beschreibt Soll und Sätze kurz', () => {
    expect(describeTarget(target)).toBe('3/7-Methode, 2 Serien mit 3-4-5-6-7 Wdh. (15 s Pause dazwischen)')
    expect(format37(session('a', 50, [3, 4, 5, 6, 7, 3, 4]))).toBe('50 kg × 3-4-5-6-7 · 50 kg × 3-4')
  })
})
