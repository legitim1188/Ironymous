import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IronymousDB } from '../db/db'
import { addSet, saveMeasurement, startSession, finishSession } from '../db/repo'
import { decryptJson, deriveVault, encryptJson, generateCode, normalizeCode } from './crypto'
import { createSync, loadConfig, saveConfig, syncNow, type SyncConfig } from './sync'

/** Simuliert den PHP-Server im Speicher und merkt sich, was er zu sehen bekommt. */
function fakeServer() {
  const vaults = new Map<string, { token: string; log: string[] }>()
  const seen: string[] = []
  const transport = async (body: Record<string, unknown>) => {
    seen.push(JSON.stringify(body))
    const id = body.id as string
    let v = vaults.get(id)
    if (!v) {
      if (body.op !== 'push') return { items: [], last: 0 }
      v = { token: body.token as string, log: [] }
      vaults.set(id, v)
    }
    if (v.token !== body.token) throw new Error('Zugriff verweigert')
    if (body.op === 'push') {
      v.log.push(body.blob as string)
      return { seq: v.log.length }
    }
    const since = body.since as number
    return { items: v.log.slice(since).map((blob, i) => ({ seq: since + i + 1, blob })), last: v.log.length }
  }
  return { transport, seen }
}

describe('Verschlüsselung', () => {
  it('erzeugt gültige, zufällige Codes', () => {
    const a = generateCode()
    expect(normalizeCode(a)).toBe(a)
    expect(normalizeCode(` ${a.slice(0, 20)} ${a.slice(20)} `)).toBe(a)
    expect(generateCode()).not.toBe(a)
    expect(normalizeCode('zu-kurz')).toBeNull()
  })

  it('leitet stabile IDs ab und verschlüsselt umkehrbar', async () => {
    const code = generateCode()
    const a = await deriveVault(code)
    const b = await deriveVault(code)
    expect(a.id).toBe(b.id)
    expect(a.id).toMatch(/^[a-f0-9]{64}$/)
    expect(a.token).not.toBe(a.id)
    const blob = await encryptJson(a.key, { hallo: 'welt' })
    expect(await decryptJson(b.key, blob)).toEqual({ hallo: 'welt' })
  })

  it('kann mit einem anderen Code nicht entschlüsseln', async () => {
    const a = await deriveVault(generateCode())
    const b = await deriveVault(generateCode())
    const blob = await encryptJson(a.key, { x: 1 })
    await expect(decryptJson(b.key, blob)).rejects.toThrow()
  })
})

describe('Neuen Sync anlegen', () => {
  afterEach(() => saveConfig(null))

  it('koppelt erst, wenn der Server den Einladungscode annimmt', async () => {
    const refuse = async () => {
      throw new Error('Der Einladungscode stimmt nicht')
    }
    await expect(createSync('falsch', refuse)).rejects.toThrow('Einladungscode')
    expect(loadConfig()).toBeNull()

    const seen: Record<string, unknown>[] = []
    await createSync(' geheim ', async (body) => seen.push(body))
    const cfg = loadConfig()!
    expect(seen).toEqual([expect.objectContaining({ op: 'create', invite: 'geheim', id: (await deriveVault(cfg.code)).id })])
    expect(JSON.stringify(cfg)).not.toContain('geheim')
  })
})

describe('Sync zwischen iPhone und Laptop', () => {
  let phone: IronymousDB
  let laptop: IronymousDB
  beforeEach(async () => {
    phone = new IronymousDB(`phone-${crypto.randomUUID()}`)
    laptop = new IronymousDB(`laptop-${crypto.randomUUID()}`)
    await Promise.all([phone.open(), laptop.open()])
  })
  afterEach(async () => {
    await Promise.all([phone.delete(), laptop.delete()])
  })

  it('überträgt ein Training vom iPhone auf den Laptop, ohne Klartext an den Server zu geben', async () => {
    const server = fakeServer()
    const code = generateCode()
    let phoneCfg: SyncConfig = { code, lastSeq: 0, pushedUntil: 0 }
    let laptopCfg: SyncConfig = { code, lastSeq: 0, pushedUntil: 0 }

    const bench = (await phone.exercises.where('name').equals('Bankdrücken').first())!
    const s = await startSession(undefined, phone)
    await addSet({ sessionId: s.id, exerciseId: bench.id, weightKg: 82.5, reps: 6 }, phone)
    await finishSession(s.id, phone)

    phoneCfg = (await syncNow(phoneCfg, { db: phone, transport: server.transport })).cfg
    const res = await syncNow(laptopCfg, { db: laptop, transport: server.transport })
    laptopCfg = res.cfg

    const sets = await laptop.sets.toArray()
    expect(sets).toHaveLength(1)
    expect(sets[0].weightKg).toBe(82.5)
    // Der Server sieht weder Übungsnamen noch Gewichte noch den Code
    const wire = server.seen.join('\n')
    expect(wire).not.toContain('Bankdrücken')
    expect(wire).not.toContain('82.5')
    expect(wire).not.toContain(code)
  })

  it('übernimmt die neuere Änderung (Last-Write-Wins) in beide Richtungen', async () => {
    const server = fakeServer()
    const code = generateCode()
    let p: SyncConfig = { code, lastSeq: 0, pushedUntil: 0 }
    let l: SyncConfig = { code, lastSeq: 0, pushedUntil: 0 }
    p = (await syncNow(p, { db: phone, transport: server.transport })).cfg
    l = (await syncNow(l, { db: laptop, transport: server.transport })).cfg

    // Auf dem Laptop eine Übung umbenennen
    const ex = (await laptop.exercises.where('name').equals('Kniebeuge').first())!
    await laptop.exercises.update(ex.id, { name: 'Kniebeuge (Low Bar)', updatedAt: Date.now() + 1000 })
    l = (await syncNow(l, { db: laptop, transport: server.transport })).cfg
    p = (await syncNow(p, { db: phone, transport: server.transport })).cfg

    expect((await phone.exercises.get(ex.id))!.name).toBe('Kniebeuge (Low Bar)')
    expect(p.lastSeq).toBe(l.lastSeq)
    // Standardübungen haben auf beiden Geräten dieselben IDs: keine Dubletten
    expect(await phone.exercises.count()).toBe(await laptop.exercises.count())
  })

  it('holt Körperwerte nach, die eine ältere App-Version übersprungen hat', async () => {
    const server = fakeServer()
    const code = generateCode()
    await saveMeasurement('2026-12-26', { weightKg: 82.4, bodyFatPct: 18.5 }, phone)
    const p = (await syncNow({ code, lastSeq: 0, pushedUntil: 0 }, { db: phone, transport: server.transport })).cfg

    // Der Laptop hat den Block mit alter Version schon als geholt markiert (Konfiguration ohne schema)
    const old: SyncConfig = { code, lastSeq: p.lastSeq, pushedUntil: 0 }
    const l = (await syncNow(old, { db: laptop, transport: server.transport })).cfg
    expect((await laptop.measurements.toArray()).map((m) => [m.weightKg, m.bodyFatPct])).toEqual([[82.4, 18.5]])

    // Danach wird nicht jedes Mal alles neu geholt
    server.seen.length = 0
    await syncNow(l, { db: laptop, transport: server.transport })
    expect(JSON.parse(server.seen.find((x) => x.includes('"pull"'))!).since).toBe(l.lastSeq)
    expect(server.seen.join('\n')).not.toContain('82.4')
  })
})
