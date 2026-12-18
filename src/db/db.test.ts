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
