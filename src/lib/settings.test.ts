import { describe, expect, it } from 'vitest'
import { platesPerSide } from './settings'

const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25]

describe('platesPerSide', () => {
  it('teilt das Gewicht auf beide Seiten auf', () => {
    expect(platesPerSide(100, 20, PLATES)).toEqual({ plates: [25, 15], rest: 0 })
    expect(platesPerSide(62.5, 20, PLATES)).toEqual({ plates: [20, 1.25], rest: 0 })
  })
  it('leere Stange braucht keine Scheiben', () => {
    expect(platesPerSide(20, 20, PLATES)).toEqual({ plates: [], rest: 0 })
  })
  it('meldet einen Rest, wenn es nicht aufgeht', () => {
    expect(platesPerSide(21, 20, PLATES).rest).toBe(1)
  })
})
