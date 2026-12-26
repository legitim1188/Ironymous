import Dexie, { type EntityTable } from 'dexie'
import type { Exercise, Measurement, Plan, PlanDay, PlanExercise, Session, SetEntry } from './types'
import { SEED_EXERCISES, seedId } from './seed'

export class IronymousDB extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>
  plans!: EntityTable<Plan, 'id'>
  planDays!: EntityTable<PlanDay, 'id'>
  planExercises!: EntityTable<PlanExercise, 'id'>
  sessions!: EntityTable<Session, 'id'>
  sets!: EntityTable<SetEntry, 'id'>
  measurements!: EntityTable<Measurement, 'id'>

  constructor(name = 'ironymous') {
    super(name)
    this.version(1).stores({
      exercises: 'id, name, muscleGroup, deleted, updatedAt',
      plans: 'id, active, deleted, updatedAt',
      planDays: 'id, planId, deleted, updatedAt',
      planExercises: 'id, planDayId, exerciseId, deleted, updatedAt',
      sessions: 'id, startedAt, planDayId, deleted, updatedAt',
      sets: 'id, sessionId, exerciseId, [exerciseId+createdAt], deleted, updatedAt',
    })
    // Version 2: Standardübungen bekommen feste IDs (für den Sync), Verweise werden umgeschrieben
    this.version(2)
      .stores({})
      .upgrade(async (tx) => {
        const exercises = tx.table('exercises')
        const seedNames = new Set(SEED_EXERCISES.map((e) => e.name))
        const remap = new Map<string, string>()
        for (const ex of await exercises.toArray()) {
          if (ex.custom || !seedNames.has(ex.name)) continue
          const id = seedId(ex.name)
          if (ex.id === id) continue
          remap.set(ex.id, id)
          await exercises.delete(ex.id)
          await exercises.put({ ...ex, id, updatedAt: Date.now() })
        }
        if (remap.size === 0) return
        await tx
          .table('sets')
          .toCollection()
          .modify((s: { exerciseId: string; updatedAt: number }) => {
            const id = remap.get(s.exerciseId)
            if (id) Object.assign(s, { exerciseId: id, updatedAt: Date.now() })
          })
        await tx
          .table('planExercises')
          .toCollection()
          .modify((pe: { exerciseId: string; updatedAt: number }) => {
            const id = remap.get(pe.exerciseId)
            if (id) Object.assign(pe, { exerciseId: id, updatedAt: Date.now() })
          })
        await tx
          .table('sessions')
          .toCollection()
          .modify((s: { exerciseIds?: string[]; updatedAt: number }) => {
            if (s.exerciseIds?.some((x) => remap.has(x))) {
              s.exerciseIds = s.exerciseIds.map((x) => remap.get(x) ?? x)
              s.updatedAt = Date.now()
            }
          })
      })
    // Version 3: Körpergewicht und Körperfett
    this.version(3).stores({ measurements: 'id, date, deleted, updatedAt' })
    this.on('populate', (tx) => {
      tx.table('exercises').bulkAdd(
        SEED_EXERCISES.map((e) => ({ ...e, id: seedId(e.name), updatedAt: 0, deleted: 0, custom: 0 })),
      )
    })
  }
}

export const newId = (): string => crypto.randomUUID()

export const db = new IronymousDB()
