import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import {
  addPastSet, addPlanDay, addPlanExercise, addSet, createPlan, deletePlan, draftPastSession, finishSession, getExerciseHistory, getPlanExercises,
  replacePlanExercise, restorePlanExercise, saveMeasurement, setExerciseNote, setPlanScheme, setPlanSuperset, setSessionSuperset, startSession,
  swapExerciseInSession, undoSwap, updateCustomExercise, updatePlan,
} from '../db/repo'
import { connect, loadConfig, saveConfig } from '../sync/sync'
import { buildExport, importRecords, parseExport } from './backup'
import { activeTargets, nextSuggestion, suggestNext } from './coach'
import { bodyShare, makeLoads } from './load'
import { estimateMinutes } from './plan'
import { dismissReview, loadDismissed, reviewPlans } from './review'
import { personalRecords, weeklySummary } from './stats'
import { sessionMinutes, summarizeSession } from './summary'
import { afterSupersetSet } from './superset'
import { compactSets } from './timed'

const DAY = 86_400_000
const PULL = 'seed-klimmzuege'
const DIPS = 'seed-dips'
const BENCH = 'seed-bankdruecken'
const ROW = 'seed-langhantelrudern'
let db: IronymousDB
let n = 0
beforeEach(() => {
  db = new IronymousDB(`imp-${++n}`)
  localStorage.clear()
})
afterEach(() => db.delete())

type Work = [exerciseId: string, kg: number, reps: number, sets?: number][]
/** Abgeschlossenes Training vor `ago` Tagen */
async function past(ago: number, work: Work, opts: { dayId?: string; deload?: boolean } = {}) {
  const s = await draftPastSession({ startedAt: Date.now() - ago * DAY - 3_600_000, minutes: 60, planDayId: opts.dayId }, db)
  if (opts.deload) s.deload = 1
  for (const [exerciseId, weightKg, reps, count = 3] of work) for (let i = 0; i < count; i++) await addPastSet(s, { exerciseId, weightKg, reps }, db)
  return (await db.sessions.get(s.id))!
}
const all = async () => {
  const [exercises, sessions, sets, plans, planDays, planExercises, measurements] = await Promise.all([
    db.exercises.toArray(), db.sessions.toArray(), db.sets.toArray(), db.plans.toArray(), db.planDays.toArray(), db.planExercises.toArray(), db.measurements.toArray(),
  ])
  return { exercises, sessions, sets, plans, planDays, planExercises, measurements }
}
async function planWith(ids: string[], sets = 3) {
  const plan = await createPlan('PPL', db)
  const day = await addPlanDay(plan.id, 'Tag', db)
  for (const exerciseId of ids) await addPlanExercise({ planDayId: day.id, exerciseId, sets, repMin: 8, repMax: 12 }, db)
  await db.planExercises.toCollection().modify({ updatedAt: 1 })
  return { plan, day, pes: await getPlanExercises(day.id, db) }
}

describe('Körpergewichtsübungen', () => {
  it('zählt den bewegten Anteil des Körpergewichts', async () => {
    await saveMeasurement('2026-01-01', { weightKg: 80 }, db)
    await past(7, [[PULL, 0, 5]])
    const b = await past(1, [[PULL, 0, 10]])
    const d = await all()
    const loads = makeLoads(d.exercises, d.measurements)
    const sum = summarizeSession(b, d.sessions, d.sets, loads)
    expect(sum.volume).toBe(2400)
    expect(sum.volumeChangePct).toBe(100)
    expect(sum.records).toMatchObject([{ exerciseId: PULL, reps: 10, e1rm: 106.7 }])
    expect(personalRecords(d.exercises, d.sessions, d.sets, undefined, loads)[0]).toMatchObject({ reps: 10, e1rm: 106.7 })
    expect(weeklySummary(d.sessions, d.sets, 4, undefined, loads).reduce((x, w) => x + w.volume, 0)).toBe(3600)
  })

  it('misst ohne eingetragenes Gewicht die Wiederholungen', async () => {
    await past(40, [[PULL, 0, 5]])
    const b = await past(1, [[PULL, 0, 10]])
    const d = await all()
    const loads = makeLoads(d.exercises, [])
    expect(loads.mode(PULL)).toBe('reps')
    expect(summarizeSession(b, d.sessions, d.sets, loads).records).toMatchObject([{ reps: 10, e1rm: 0 }])
    expect(personalRecords(d.exercises, d.sessions, d.sets, undefined, loads)[0]).toMatchObject({ e1rm: 0, reps: 10, trendPct: 100 })
  })

  it('macht aus einer schwankenden Waage keinen Bestwert', async () => {
    await saveMeasurement('2026-01-01', { weightKg: 80 }, db)
    await past(7, [[PULL, 0, 8]])
    const b = await past(1, [[PULL, 0, 8]])
    const d = await all()
    const loads = makeLoads(d.exercises, [...d.measurements, { ...d.measurements[0], id: 'x', date: new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10), weightKg: 84 }])
    expect(loads.kg(d.sets.find((s) => s.sessionId === b.id)!)).toBeGreaterThan(80)
    expect(summarizeSession(b, d.sessions, d.sets, loads).records).toEqual([])
  })

  it('steigert das Zusatzgewicht und schlägt es ohne Gewicht am oberen Ende vor', async () => {
    const dips = (await db.exercises.get(DIPS))!
    const t = { sets: 3, repMin: 8, repMax: 12 }
    await past(5, [[DIPS, 0, 12]])
    expect(suggestNext(await getExerciseHistory(DIPS, undefined, 8, db), t, dips)).toMatchObject({ kind: 'steigern', weightKg: 0, reps: 13, text: expect.stringContaining('2,5 kg Zusatzgewicht') })
    await past(3, [[DIPS, 20, 12]])
    expect(suggestNext(await getExerciseHistory(DIPS, undefined, 8, db), t, dips)).toMatchObject({ kind: 'steigern', weightKg: 22.5, reps: 8 })
  })

  it('kennt den Anteil nur, wo er sinnvoll ist', () => {
    const bw = (name: string) => bodyShare({ name, equipment: 'Körpergewicht' })
    expect([bw('Klimmzüge'), bw('Dips'), bw('Liegestütze'), bw('Crunches')]).toEqual([1, 1, 0.65, undefined])
    expect(bodyShare({ name: 'Dips', equipment: 'Maschine' })).toBeUndefined()
    expect(compactSets([{ weightKg: 0, reps: 8 }, { weightKg: 0, reps: 8 }])).toBe('2 × 8 Wdh.')
  })
})

describe('Coach-Tipp im Dashboard', () => {
  it('überspringt Deload-Trainings und gelöschte Pläne wie das Training', async () => {
    const { plan } = await planWith([BENCH])
    await past(9, [[BENCH, 80, 12]])
    await past(2, [[BENCH, 72.5, 8]], { deload: true })
    const bench = (await db.exercises.get(BENCH))!
    const d = await all()
    const target = activeTargets(d).get(BENCH)
    const inTraining = suggestNext(await getExerciseHistory(BENCH, undefined, 8, db), target?.target, bench)
    expect(nextSuggestion(bench, d, target)).toEqual(inTraining)
    expect(inTraining.weightKg).toBe(82.5)
    await deletePlan(plan.id, db)
    expect(activeTargets(await all()).size).toBe(0)
  })
})

describe('Vergessenes Beenden', () => {
  it('endet mit dem letzten Satz, auch bei alten Trainings', async () => {
    const s = await startSession(undefined, db)
    await db.sessions.update(s.id, { startedAt: Date.now() - DAY })
    const last = Date.now() - DAY + 50 * 60_000
    await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 60, reps: 8, createdAt: last }, db)
    await finishSession(s.id, db)
    expect((await db.sessions.get(s.id))!.endedAt).toBe(last)
    expect(sessionMinutes({ startedAt: Date.now() - DAY, endedAt: Date.now() }, await db.sets.toArray())).toBe(50)
  })
  it('lässt normales Beenden unverändert', async () => {
    const s = await startSession(undefined, db)
    await addSet({ sessionId: s.id, exerciseId: BENCH, weightKg: 60, reps: 8, createdAt: Date.now() - 20 * 60_000 }, db)
    await finishSession(s.id, db)
    expect(Date.now() - (await db.sessions.get(s.id))!.endedAt!).toBeLessThan(5000)
  })
})

describe('Supersatz', () => {
  const side = (id: string, done: number, planned = 3) => ({ id, done, planned })
  it('wechselt ohne Pause und pausiert nach beiden', () => {
    const o = ['a', 'b']
    expect(afterSupersetSet(side('a', 1), side('b', 0), o)).toEqual({ rest: false, next: 'b' })
    expect(afterSupersetSet(side('b', 1), side('a', 1), o)).toEqual({ rest: true, next: 'a' })
    expect(afterSupersetSet(side('b', 3), side('a', 3), o)).toEqual({ rest: true, next: null })
    // Ungleich viele Sätze: der Rest läuft mit normaler Pause weiter
    expect(afterSupersetSet(side('a', 3, 4), side('b', 2, 2), o)).toEqual({ rest: true, next: 'a' })
    expect(afterSupersetSet(side('a', 5, 0), side('b', 4, 0), o)).toEqual({ rest: false, next: 'b' })
  })

  it('kommt aus dem Plan ins Training, übersteht den Tausch und lässt sich lösen', async () => {
    const { day, pes } = await planWith([BENCH, ROW, PULL])
    await setPlanSuperset(pes[0].id, pes[1].id, db)
    const s = await startSession(day.id, db)
    expect(s.supersets).toEqual([[BENCH, ROW]])
    const undo = (await swapExerciseInSession(s.id, ROW, 'seed-latzug', db))!
    expect((await db.sessions.get(s.id))!.supersets).toEqual([[BENCH, 'seed-latzug']])
    expect(await undoSwap(undo, db)).toBe(true)
    expect((await db.sessions.get(s.id))!.supersets).toEqual([[BENCH, ROW]])
    await setSessionSuperset(s.id, ROW, PULL, db)
    expect((await db.sessions.get(s.id))!.supersets).toEqual([[ROW, PULL]])
    await setPlanSuperset(pes[0].id, undefined, db)
    expect((await getPlanExercises(day.id, db)).some((x) => x.superset)).toBe(false)
  })

  it('gilt nicht mit 3/7 und verkürzt die geschätzte Dauer', async () => {
    const { day, pes } = await planWith([BENCH, ROW], 5)
    const before = estimateMinutes(await getPlanExercises(day.id, db))
    await setPlanSuperset(pes[0].id, pes[1].id, db)
    expect(estimateMinutes(await getPlanExercises(day.id, db))).toBeLessThan(before)
    await setPlanScheme(pes[0].id, '3-7', db)
    expect((await startSession(day.id, db)).supersets).toBeUndefined()
  })
})

describe('Training nachtragen', () => {
  it('speichert erst mit dem ersten Satz und zählt zum Tag des Trainings', async () => {
    await past(1, [[BENCH, 100, 5]])
    const startedAt = Date.now() - 10 * DAY
    const s = await draftPastSession({ startedAt, minutes: 90 }, db)
    expect(await db.sessions.get(s.id)).toBeUndefined()
    for (let i = 0; i < 3; i++) await addPastSet(s, { exerciseId: BENCH, weightKg: 80, reps: 8 }, db)
    const sets = await db.sets.where('sessionId').equals(s.id).sortBy('setNumber')
    expect(sets.map((x) => x.setNumber)).toEqual([1, 2, 3])
    expect(sessionMinutes(s, sets)).toBe(90)
    // Das neuere Training bleibt das letzte
    expect((await getExerciseHistory(BENCH, undefined, 8, db)).at(-1)![0].weightKg).toBe(100)
  })
  it('lehnt die Zukunft ab', async () => {
    await expect(draftPastSession({ startedAt: Date.now() - 60_000, minutes: 60 }, db)).rejects.toThrow()
  })
})

describe('Export einlesen', () => {
  it('stellt Daten auf einem leeren Gerät wieder her und lädt sie erneut hoch', async () => {
    await past(1, [[BENCH, 100, 5]])
    const text = JSON.stringify(await buildExport(db))
    const other = new IronymousDB(`imp-other-${n}`)
    connect('A'.repeat(43))
    const cfg = loadConfig()
    if (cfg) saveConfig({ ...cfg, pushedUntil: 999 })
    const { records, sessions } = parseExport(text)
    expect(sessions).toBe(1)
    expect(await importRecords(records, other)).toBeGreaterThan(0)
    expect(await other.sets.count()).toBe(3)
    expect(cfg && loadConfig()!.pushedUntil).toBe(0)
    expect(await importRecords(records, other)).toBe(0)
    await other.delete()
  })
  it('behält neuere Einträge', async () => {
    const { records } = parseExport(JSON.stringify(await buildExport(db)))
    await setExerciseNote(BENCH, 'Sitz Stufe 4', db)
    await importRecords(records, db)
    expect((await db.exercises.get(BENCH))!.note).toBe('Sitz Stufe 4')
  })
  it('weist fremde und beschädigte Dateien ab', () => {
    expect(() => parseExport('x')).toThrow(/JSON/)
    expect(() => parseExport('null')).toThrow(/Exportdatei/)
    expect(() => parseExport('{"app":"ironymous","sets":[{"id":"1","updatedAt":1,"deleted":0}]}')).toThrow(/beschädigt/)
  })
})

describe('Eigene Übungen', () => {
  it('ändert nur eigene, verhindert Doppelte und behält „auf Zeit“', async () => {
    await db.exercises.add({ id: 'own', name: 'Side Plank', muscleGroup: 'Bauch', equipment: 'Körpergewicht', custom: 1, deleted: 0, updatedAt: 1 })
    const base = { muscleGroup: 'Bauch' as const, equipment: 'Körpergewicht' as const }
    await updateCustomExercise('own', { ...base, name: 'Seitlich halten' }, db)
    expect(await db.exercises.get('own')).toMatchObject({ name: 'Seitlich halten', timed: 1 })
    await expect(updateCustomExercise('own', { ...base, name: 'bankdrücken' }, db)).rejects.toThrow(/gibt es schon/)
    await expect(updateCustomExercise(BENCH, { ...base, name: 'x' }, db)).rejects.toThrow()
  })
})

describe('Plan-Check', () => {
  const review = async () => reviewPlans(await all())
  it('schlägt nichts vor, wenn der Plan passt', async () => {
    const { day } = await planWith([BENCH])
    for (let i = 0; i < 6; i++) await past(20 - 3 * i, [[BENCH, 60 + 2.5 * i, 10]], { dayId: day.id })
    expect(await review()).toEqual([])
  })
  it('macht einen dreifachen Tausch dauerhaft, mit Rückgängig', async () => {
    const { day, pes } = await planWith([BENCH])
    for (const ago of [9, 6, 3]) {
      const s = await startSession(day.id, db)
      await swapExerciseInSession(s.id, BENCH, 'seed-brustpresse', db)
      await addSet({ sessionId: s.id, exerciseId: 'seed-brustpresse', weightKg: 50, reps: 10 }, db)
      await finishSession(s.id, db)
      await db.sessions.update(s.id, { startedAt: Date.now() - ago * DAY })
    }
    const [item] = await review()
    expect(item).toMatchObject({ kind: 'swap', swapTo: 'seed-brustpresse' })
    const old = await replacePlanExercise(pes[0].id, item.swapTo!, db)
    expect((await getPlanExercises(day.id, db))[0]).toMatchObject({ exerciseId: 'seed-brustpresse', sets: 3 })
    expect((await review()).filter((x) => x.kind === 'swap')).toEqual([])
    await restorePlanExercise(old!, db)
    expect((await getPlanExercises(day.id, db))[0].exerciseId).toBe(BENCH)
  })
  it('erkennt ausgelassene Übungen und fehlende Sätze', async () => {
    const { day } = await planWith([BENCH, ROW])
    for (const ago of [9, 6, 3]) await past(ago, [[BENCH, 60 + 10 / ago, 10, 2]], { dayId: day.id })
    expect((await review()).map((x) => [x.kind, x.changes?.sets])).toEqual([['skip', undefined], ['sets', 2]])
  })
  it('erkennt Stagnation, aber nicht direkt nach einer Planänderung', async () => {
    const { day } = await planWith([BENCH])
    for (const ago of [20, 16, 12, 8, 4]) await past(ago, [[BENCH, 80, 9]], { dayId: day.id })
    expect(await review()).toMatchObject([{ kind: 'stagnation', changes: { repMin: 6, repMax: 10 } }])
    await db.planExercises.toCollection().modify({ updatedAt: Date.now() })
    expect(await review()).toEqual([])
  })
  it('achtet beim Muskelaufbau auf die Sätze pro Woche und auf veraltete Zielgewichte', async () => {
    const { plan, day, pes } = await planWith([BENCH])
    await updatePlan(plan.id, { goal: 'Muskelaufbau' }, db)
    for (const ago of [28, 21, 14, 7]) await past(ago, [[BENCH, 100 - ago, 10]], { dayId: day.id })
    expect(await review()).toMatchObject([{ kind: 'volume', changes: { sets: 4 } }])
    await db.planExercises.update(pes[0].id, { targetWeightKg: 60, updatedAt: Date.now() })
    expect(await review()).toMatchObject([{ kind: 'weight', changes: { targetWeightKg: 86 } }])
  })
  it('merkt sich „Nicht jetzt“ vier Wochen', () => {
    dismissReview('a', 0)
    expect(loadDismissed(DAY)).toEqual({ a: 0 })
    expect(loadDismissed(29 * DAY)).toEqual({})
  })
})
