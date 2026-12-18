import Dexie, { type EntityTable } from 'dexie'
import type { Exercise, Plan, PlanDay, PlanExercise, Session, SetEntry } from './types'
import { SEED_EXERCISES } from './seed'

export class IronymousDB extends Dexie {
  exercises!: EntityTable<Exercise, 'id'>
  plans!: EntityTable<Plan, 'id'>
  planDays!: EntityTable<PlanDay, 'id'>
  planExercises!: EntityTable<PlanExercise, 'id'>
  sessions!: EntityTable<Session, 'id'>
  sets!: EntityTable<SetEntry, 'id'>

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
    this.on('populate', (tx) => {
      const now = Date.now()
      tx.table('exercises').bulkAdd(
        SEED_EXERCISES.map((e) => ({ ...e, id: newId(), updatedAt: now, deleted: 0, custom: 0 })),
      )
    })
  }
}

export const newId = (): string => crypto.randomUUID()

export const db = new IronymousDB()
