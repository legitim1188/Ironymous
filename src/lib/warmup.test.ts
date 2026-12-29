import { describe, expect, it } from 'vitest'
import { SEED_EXERCISES } from '../db/seed'
import { profile, warmupFor, type WarmupExercise } from './warmup'

const all: WarmupExercise[] = SEED_EXERCISES.map((e) => ({ ...e, id: e.name }))
const sets = (exerciseId: string, n: number, extra: { warmup?: 0 | 1; scheme?: '3-7' } = {}) =>
  Array.from({ length: n }, () => ({ exerciseId, warmup: 0 as 0 | 1, ...extra }))
const run = (name: string, workKg: number, done: ReturnType<typeof sets> = [], target?: { repMin: number; scheme?: 'topset' | '3-7' }, stepKg = 2.5, barKg = 20) =>
  warmupFor({ exercise: all.find((e) => e.name === name)!, target, workKg, sessionSets: done, exercises: all, stepKg, barKg })
const text = (w: ReturnType<typeof run>) => w.sets.map((s) => `${s.weightKg}x${s.reps}`).join(' ')

describe('warmupFor', () => {
  it('wärmt eine kalte Grundübung mit zwei Sätzen auf', () => {
    const w = run('Bankdrücken', 80)
    expect(w.heat).toBe('kalt')
    expect(text(w)).toBe('40x8 60x4')
  })

  it('verkürzt für angewärmte Muskeln und lässt es bei warmen weg', () => {
    const bench = sets('Bankdrücken', 4)
    const shoulder = run('Kurzhantel-Schulterdrücken', 22, bench, undefined, 2)
    expect(shoulder.heat).toBe('angewärmt')
    expect(text(shoulder)).toBe('16x4')
    const triceps = run('Trizepsdrücken am Kabel', 25, [...bench, ...sets('Kurzhantel-Schulterdrücken', 3)])
    expect(triceps.heat).toBe('warm')
    expect(triceps.by).toEqual(['Bankdrücken', 'Kurzhantel-Schulterdrücken'])
    expect(triceps.sets).toEqual([])
    expect(run('Latzug', 60, bench).heat).toBe('kalt')
  })

  it('schwere Grundübungen: drei Sätze, warm bleibt der letzte', () => {
    expect(text(run('Kniebeuge', 100, [], { repMin: 3 }))).toBe('40x8 60x5 80x3')
    expect(text(run('Kniebeuge', 100, [], { repMin: 8, scheme: 'topset' }))).toBe('40x8 60x5 80x3')
    expect(text(run('Kniebeuge', 100, sets('Beinpresse', 4), { repMin: 3 }))).toBe('80x3')
  })

  it('3/7 gilt nicht als schwer, eine Serie zählt wie ein Satz', () => {
    expect(text(run('Bankdrücken', 60, [], { repMin: 3, scheme: '3-7' }))).toBe('30x8 45x4')
    expect(run('Butterfly', 40, sets('Bankdrücken', 10, { scheme: '3-7' })).heat).toBe('angewärmt')
    expect(run('Butterfly', 40, sets('Bankdrücken', 15, { scheme: '3-7' })).heat).toBe('warm')
  })

  it('Aufwärmsätze zählen halb, eigene Sätze der Übung nicht', () => {
    expect(run('Butterfly', 40, sets('Bankdrücken', 1, { warmup: 1 })).heat).toBe('kalt')
    expect(run('Butterfly', 40, sets('Bankdrücken', 2, { warmup: 1 })).heat).toBe('angewärmt')
    expect(run('Bankdrücken', 80, sets('Bankdrücken', 2, { warmup: 1 })).heat).toBe('kalt')
  })

  it('geht nie unter die leere Stange und nie knapp ans Arbeitsgewicht', () => {
    expect(text(run('Bankdrücken', 30))).toBe('20x8 22.5x4')
    expect(text(run('Bankdrücken', 20))).toBe('')
    expect(text(run('Bankdrücken', 0))).toBe('')
    expect(text(run('Klimmzüge', 20))).toBe('')
  })

  it('rechnet mit der Stange der Übung, auch mit 0 kg', () => {
    expect(text(run('Bankdrücken', 30, [], undefined, 2.5, 0))).toBe('15x8 22.5x4')
    expect(text(run('Bankdrücken', 4, [], undefined, 2.5, 0))).toBe('2.5x8')
    expect(text(run('Bankdrücken', 61, [], undefined, 2.5, 11))).toBe('28.5x8 43.5x4')
  })
})

it('unterscheidet Vorder- und Rückseite der Beine', () => {
  expect(profile({ name: 'Kniebeuge', muscleGroup: 'Beine' }).main).toBe('Oberschenkel vorn')
  expect(profile({ name: 'Beinbeuger liegend', muscleGroup: 'Beine' }).main).toBe('Oberschenkel hinten')
  expect(profile({ name: 'Rumänisches Kreuzheben', muscleGroup: 'Beine' }).main).toBe('Oberschenkel hinten')
  expect(profile({ name: 'Adduktoren-Maschine', muscleGroup: 'Beine' }).compound).toBe(false)
})
