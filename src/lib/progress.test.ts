import { describe, expect, it } from 'vitest'
import { bestSet, estimateOneRepMax, volume } from './progress'

describe('estimateOneRepMax', () => {
  it('nutzt die Epley-Formel', () => {
    expect(estimateOneRepMax(100, 10)).toBe(133.3)
  })
  it('gibt bei einer Wiederholung das Gewicht zurück', () => {
    expect(estimateOneRepMax(120, 1)).toBe(120)
  })
  it('gibt 0 für leere Sätze', () => {
    expect(estimateOneRepMax(0, 5)).toBe(0)
    expect(estimateOneRepMax(50, 0)).toBe(0)
  })
})

describe('volume und bestSet', () => {
  const sets = [
    { weightKg: 40, reps: 10, warmup: 1 as const },
    { weightKg: 80, reps: 8, warmup: 0 as const },
    { weightKg: 85, reps: 5, warmup: 0 as const },
  ]
  it('ignoriert Aufwärmsätze beim Volumen', () => {
    expect(volume(sets)).toBe(80 * 8 + 85 * 5)
  })
  it('findet den stärksten Satz', () => {
    expect(bestSet(sets)?.weightKg).toBe(80)
  })
})
