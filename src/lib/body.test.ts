import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { listMeasurements, saveMeasurement, setMeasurementDeleted } from '../db/repo'
import type { Measurement, Session, SetEntry } from '../db/types'
import { bodyTimeline, change, dateKeyToMs, leanMass, parseDecimal, toDateKey } from './body'

const m = (date: string, weightKg?: number, bodyFatPct?: number): Measurement => ({ id: `body-${date}`, date, weightKg, bodyFatPct, updatedAt: 1, deleted: 0 })

describe('Körperwerte berechnen', () => {
  it('liest Zahlen mit Komma und Punkt', () => {
    expect(parseDecimal('82,4')).toBe(82.4)
    expect(parseDecimal(' 82.46 ')).toBe(82.5)
    expect(parseDecimal('')).toBeUndefined()
    expect(parseDecimal('8a')).toBeNaN()
    expect(parseDecimal('-5')).toBeNaN()
  })

  it('wandelt Kalendertage verlustfrei um, auch um die Zeitumstellung', () => {
    for (const key of ['2026-01-01', '2026-03-29', '2026-10-25', '2026-12-31']) expect(toDateKey(dateKeyToMs(key))).toBe(key)
  })

  it('berechnet die fettfreie Masse nur mit beiden Werten', () => {
    expect(leanMass({ weightKg: 80, bodyFatPct: 20 })).toBe(64)
    expect(leanMass({ weightKg: 80 })).toBeUndefined()
  })

  it('legt Messungen und Training auf dieselbe Zeitachse', () => {
    const now = new Date(2026, 11, 26, 12).getTime() // Samstag, Woche ab 21.12.
    const start = new Date(2026, 11, 22, 18).getTime()
    const session = { id: 's', startedAt: start, endedAt: start + 1, exerciseIds: [], updatedAt: 1, deleted: 0 } as Session
    const set = { id: 'x', sessionId: 's', exerciseId: 'e', setNumber: 1, weightKg: 100, reps: 5, warmup: 0, createdAt: start, updatedAt: 1, deleted: 0 } as SetEntry
    const r = bodyTimeline([m('2026-12-26', 81, 18), m('2026-12-21', 82), m('2026-12-14', 83, 20), m('2026-01-01', 90)], [session], [set], 4, now)
    expect(r.points.map((p) => p.weightKg)).toEqual([83, 82, 81])
    expect(r.points.map((p) => p.weekSessions)).toEqual([0, 1, 1])
    expect(r.points[2].weekVolume).toBe(500)
    expect(r.training).toHaveLength(4)
    expect(r.training[3].avgWeightKg).toBe(81.5)
    expect(change(r.points, 'weightKg')).toEqual({ value: 81, delta: -2 })
    expect(change(r.points, 'bodyFatPct')).toEqual({ value: 18, delta: -2 })
    expect(change([], 'leanKg')).toBeUndefined()
  })
})

describe('Körperwerte speichern', () => {
  let db: IronymousDB
  beforeEach(() => {
    db = new IronymousDB(`test-body-${crypto.randomUUID()}`)
  })
  afterEach(() => db.delete())

  it('führt pro Tag einen Eintrag und ändert nur übergebene Felder', async () => {
    await saveMeasurement('2026-12-26', { weightKg: 82.4 }, db)
    await saveMeasurement('2026-12-26', { bodyFatPct: 18.5 }, db)
    await saveMeasurement('2026-12-20', { weightKg: 83 }, db)
    const list = await listMeasurements(db)
    expect(list.map((x) => [x.date, x.weightKg, x.bodyFatPct])).toEqual([
      ['2026-12-20', 83, undefined],
      ['2026-12-26', 82.4, 18.5],
    ])
  })

  it('lehnt leere und unsinnige Werte ab', async () => {
    await expect(saveMeasurement('2026-12-26', {}, db)).rejects.toThrow()
    await expect(saveMeasurement('2026-12-26', { weightKg: 824 }, db)).rejects.toThrow()
    await expect(saveMeasurement('2026-12-26', { bodyFatPct: NaN }, db)).rejects.toThrow()
    await expect(saveMeasurement('26.12.2026', { weightKg: 80 }, db)).rejects.toThrow()
  })

  it('löscht weich, holt zurück und übernimmt nach dem Löschen keine alten Werte', async () => {
    const { id } = await saveMeasurement('2026-12-26', { weightKg: 82, bodyFatPct: 18 }, db)
    await setMeasurementDeleted(id, 1, db)
    expect(await listMeasurements(db)).toEqual([])
    await setMeasurementDeleted(id, 0, db)
    expect(await listMeasurements(db)).toHaveLength(1)
    await setMeasurementDeleted(id, 1, db)
    await saveMeasurement('2026-12-26', { weightKg: 81 }, db)
    expect((await listMeasurements(db))[0].bodyFatPct).toBeUndefined()
  })
})
