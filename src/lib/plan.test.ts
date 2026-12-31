import { describe, expect, it } from 'vitest'
import { backoffWeight, blockWeek, describeTarget, mondayOf, nextDay, snapshotTargets } from './plan'
import type { PlanDay, PlanExercise } from '../db/types'

const WEEK = 7 * 86_400_000
const day = (id: string, order: number, deleted: 0 | 1 = 0): PlanDay => ({ id, planId: 'p', name: id, order, updatedAt: 0, deleted })
const pe = (exerciseId: string, order: number, extra: Partial<PlanExercise> = {}): PlanExercise => ({
  id: `pe-${exerciseId}-${order}`,
  planDayId: 'd',
  exerciseId,
  order,
  sets: 3,
  repMin: 8,
  repMax: 12,
  restSeconds: 90,
  updatedAt: 0,
  deleted: 0,
  ...extra,
})

describe('nextDay', () => {
  const days = [day('push', 0), day('pull', 1), day('beine', 2)]
  it('nimmt ohne Training den ersten Tag', () => {
    expect(nextDay(days, [])?.id).toBe('push')
  })
  it('nimmt den Tag nach dem zuletzt trainierten und fängt danach von vorn an', () => {
    const s = (planDayId: string, startedAt: number) => ({ planDayId, startedAt, endedAt: startedAt + 1, deleted: 0 as const })
    expect(nextDay(days, [s('push', 1), s('pull', 2)])?.id).toBe('beine')
    expect(nextDay(days, [s('pull', 1), s('beine', 2)])?.id).toBe('push')
  })
  it('ignoriert laufende, gelöschte und fremde Trainings', () => {
    expect(
      nextDay(days, [
        { planDayId: 'push', startedAt: 1, endedAt: 2, deleted: 0 },
        { planDayId: 'pull', startedAt: 3, deleted: 0 },
        { planDayId: 'beine', startedAt: 4, endedAt: 5, deleted: 1 },
        { planDayId: 'anderer-plan', startedAt: 6, endedAt: 7, deleted: 0 },
      ])?.id,
    ).toBe('pull')
  })
})

describe('blockWeek', () => {
  const start = mondayOf(new Date(2026, 0, 7).getTime())
  it('ist ohne Block leer', () => {
    expect(blockWeek({}, start)).toBeUndefined()
    expect(blockWeek({ blockWeeks: 0, blockStartedAt: start }, start)).toBeUndefined()
  })
  it('zählt die Wochen, die letzte ist Deload, danach beginnt der Block neu', () => {
    const plan = { blockWeeks: 5, blockStartedAt: start }
    expect(blockWeek(plan, start + 1)).toEqual({ week: 1, of: 5, deload: false })
    expect(blockWeek(plan, start + 4 * WEEK + 1)).toEqual({ week: 5, of: 5, deload: true })
    expect(blockWeek(plan, start + 5 * WEEK + 1)).toEqual({ week: 1, of: 5, deload: false })
  })
  it('mondayOf liefert den Montag', () => {
    expect(new Date(start).getDay()).toBe(1)
  })
})

describe('snapshotTargets', () => {
  it('kopiert die Sollwerte in Planreihenfolge und nimmt jede Übung nur einmal', () => {
    const t = snapshotTargets([pe('b', 1), pe('a', 0, { scheme: 'topset', rirTarget: 2 }), pe('a', 2, { sets: 9 })])
    expect(t.map((x) => x.exerciseId)).toEqual(['a', 'b'])
    expect(t[0]).toEqual({ exerciseId: 'a', sets: 3, repMin: 8, repMax: 12, restSeconds: 90, scheme: 'topset', rirTarget: 2 })
  })
  it('halbiert die Sätze in der Deload-Woche', () => {
    expect(snapshotTargets([pe('a', 0, { sets: 5 }), pe('b', 1, { sets: 1 })], true).map((x) => x.sets)).toEqual([3, 1])
  })
})

describe('Hilfen', () => {
  it('backoffWeight rundet auf die Steigerung', () => {
    expect(backoffWeight(100, 10, 2.5)).toBe(90)
    expect(backoffWeight(102.5, 15, 2.5)).toBe(87.5)
  })
  it('describeTarget', () => {
    expect(describeTarget({ sets: 3, repMin: 8, repMax: 12 })).toBe('3 × 8–12 Wdh.')
    expect(describeTarget({ sets: 3, repMin: 5, repMax: 5, scheme: 'topset', rirTarget: 1 })).toBe('1 Top-Set + 2 Back-off (−10 %), 5 Wdh., 1 in Reserve')
  })
})
