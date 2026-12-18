import { afterEach, describe, expect, it } from 'vitest'
import { IronymousDB } from './db'
import { SEED_EXERCISES } from './seed'

let db: IronymousDB

afterEach(async () => {
  await db?.delete()
})

describe('Datenbank', () => {
  it('legt beim ersten Start den Übungskatalog an', async () => {
    db = new IronymousDB('test-seed')
    await db.open()
    expect(await db.exercises.count()).toBe(SEED_EXERCISES.length)
  })

  it('hat keine doppelten Übungsnamen im Katalog', () => {
    const names = SEED_EXERCISES.map((e) => e.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('speichert keine personenbezogenen Felder', async () => {
    db = new IronymousDB('test-fields')
    await db.open()
    const ex = await db.exercises.toCollection().first()
    expect(Object.keys(ex!).sort()).toEqual(['custom', 'deleted', 'equipment', 'id', 'muscleGroup', 'name', 'updatedAt'])
  })
})

describe('Migration auf feste Übungs-IDs', () => {
  it('schreibt alte zufällige IDs samt Verweisen um', async () => {
    const name = `test-migrate-${crypto.randomUUID()}`
    // Datenbank im Zustand von Version 1 anlegen
    const { default: Dexie } = await import('dexie')
    const v1 = new Dexie(name)
    v1.version(1).stores({
      exercises: 'id, name, muscleGroup, deleted, updatedAt',
      plans: 'id, active, deleted, updatedAt',
      planDays: 'id, planId, deleted, updatedAt',
      planExercises: 'id, planDayId, exerciseId, deleted, updatedAt',
      sessions: 'id, startedAt, planDayId, deleted, updatedAt',
      sets: 'id, sessionId, exerciseId, [exerciseId+createdAt], deleted, updatedAt',
    })
    await v1.open()
    await v1.table('exercises').add({ id: 'zufall-1', name: 'Bankdrücken', muscleGroup: 'Brust', equipment: 'Langhantel', custom: 0, deleted: 0, updatedAt: 1 })
    await v1.table('exercises').add({ id: 'eigene-1', name: 'Meine Übung', muscleGroup: 'Brust', equipment: 'Sonstiges', custom: 1, deleted: 0, updatedAt: 1 })
    await v1.table('sessions').add({ id: 's1', startedAt: 1, exerciseIds: ['zufall-1', 'eigene-1'], deleted: 0, updatedAt: 1 })
    await v1.table('sets').add({ id: 'x1', sessionId: 's1', exerciseId: 'zufall-1', setNumber: 1, weightKg: 80, reps: 8, warmup: 0, createdAt: 1, deleted: 0, updatedAt: 1 })
    v1.close()

    db = new IronymousDB(name)
    await db.open()
    expect(await db.exercises.get('zufall-1')).toBeUndefined()
    expect((await db.exercises.get('seed-bankdruecken'))?.name).toBe('Bankdrücken')
    expect((await db.exercises.get('eigene-1'))?.name).toBe('Meine Übung')
    expect((await db.sets.get('x1'))?.exerciseId).toBe('seed-bankdruecken')
    expect((await db.sessions.get('s1'))?.exerciseIds).toEqual(['seed-bankdruecken', 'eigene-1'])
  })
})
