import { db as defaultDb, type IronymousDB } from '../db/db'
import { decryptJson, deriveVault, encryptJson, generateCode, normalizeCode } from './crypto'

/** Tabellen, die synchronisiert werden. Alle haben id, updatedAt und deleted. */
export const SYNC_TABLES = ['exercises', 'plans', 'planDays', 'planExercises', 'sessions', 'sets', 'measurements'] as const
/** Erhöhen, wenn SYNC_TABLES wächst: Dann holt jedes Gerät einmal alles neu (siehe syncNow). */
const SYNC_SCHEMA = 2
type TableName = (typeof SYNC_TABLES)[number]
type Row = { id: string; updatedAt: number }

interface Batch {
  v: 1
  records: { t: TableName; r: Row }[]
}

export interface SyncConfig {
  code: string
  /** Letzte vom Server geholte Blocknummer */
  lastSeq: number
  /** Höchster lokal bereits hochgeladener updatedAt-Wert */
  pushedUntil: number
  lastSyncAt?: number
  /** Stand von SYNC_SCHEMA beim letzten Sync, fehlt bei älteren Kopplungen */
  schema?: number
}

const STORAGE_KEY = 'ironymous.sync'
export const SYNC_URL = '/api/sync.php'

export function loadConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as SyncConfig) : null
  } catch {
    return null
  }
}

export function saveConfig(cfg: SyncConfig | null) {
  if (cfg) localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg))
  else localStorage.removeItem(STORAGE_KEY)
  window.dispatchEvent(new Event('ironymous-sync-config'))
}

/** Koppelt dieses Gerät mit einem Code. Gibt false zurück, wenn der Code ungültig ist. */
export function connect(codeInput: string): boolean {
  const code = normalizeCode(codeInput)
  if (!code) return false
  saveConfig({ code, lastSeq: 0, pushedUntil: 0, schema: SYNC_SCHEMA })
  return true
}

type Transport = (body: Record<string, unknown>) => Promise<unknown>

const httpTransport: Transport = async (body) => {
  const res = await fetch(SYNC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Sync-Fehler ${res.status}`)
  return json
}

/**
 * Legt auf dem Server einen neuen Sync an und koppelt dieses Gerät damit. Der Einladungscode wird
 * nur dafür gebraucht und nicht gespeichert. Wirft einen Fehler, wenn der Server ablehnt.
 */
export async function createSync(invite: string, transport: Transport = httpTransport): Promise<void> {
  const code = generateCode()
  const { id, token } = await deriveVault(code)
  await transport({ op: 'create', id, token, invite: invite.trim() })
  connect(code)
}

/** Übernimmt fremde Datensätze, wenn sie neuer sind (Last-Write-Wins). Gibt die Anzahl der Änderungen zurück. */
export async function mergeRecords(records: Batch['records'], db: IronymousDB = defaultDb): Promise<number> {
  let changed = 0
  await db.transaction('rw', SYNC_TABLES.map((t) => db.table(t)), async () => {
    for (const { t, r } of records) {
      if (!SYNC_TABLES.includes(t) || !r?.id) continue
      const table = db.table<Row, string>(t)
      const local = await table.get(r.id)
      if (!local || r.updatedAt > local.updatedAt) {
        await table.put(r)
        changed++
      }
    }
  })
  return changed
}

/** Sammelt alle lokal geänderten Datensätze seit `since`. */
export async function collectChanges(since: number, db: IronymousDB = defaultDb) {
  const records: Batch['records'] = []
  let max = since
  for (const t of SYNC_TABLES) {
    const rows = await db.table<Row, string>(t).where('updatedAt').above(since).toArray()
    for (const r of rows) {
      records.push({ t, r })
      max = Math.max(max, r.updatedAt)
    }
  }
  return { records, max }
}

export interface SyncResult {
  pushed: number
  pulled: number
}

/** Ein Sync-Durchlauf: erst eigene Änderungen hochladen, dann fremde holen und einspielen. */
export async function syncNow(
  cfg: SyncConfig,
  opts: { db?: IronymousDB; transport?: Transport } = {},
): Promise<{ cfg: SyncConfig; result: SyncResult }> {
  const db = opts.db ?? defaultDb
  const send = opts.transport ?? httpTransport
  const { id, token, key } = await deriveVault(cfg.code)
  let { lastSeq, pushedUntil } = cfg
  // Eine ältere App-Version überspringt Datensätze unbekannter Tabellen, zählt sie aber als geholt.
  // Nach dem Update deshalb einmal von vorn holen. Last-Write-Wins macht das gefahrlos.
  if ((cfg.schema ?? 1) < SYNC_SCHEMA) lastSeq = 0

  // 1. Hochladen (in Blöcken, damit große Erst-Synchronisationen nicht das Limit sprengen)
  const { records, max } = await collectChanges(pushedUntil, db)
  for (let i = 0; i < records.length; i += 2000) {
    const blob = await encryptJson(key, { v: 1, records: records.slice(i, i + 2000) } satisfies Batch)
    await send({ op: 'push', id, token, blob })
  }
  pushedUntil = max

  // 2. Herunterladen und einspielen
  let pulled = 0
  for (;;) {
    const res = (await send({ op: 'pull', id, token, since: lastSeq })) as {
      items: { seq: number; blob: string }[]
      last: number
      more?: boolean
    }
    for (const item of res.items) {
      const batch = await decryptJson<Batch>(key, item.blob)
      pulled += await mergeRecords(batch.records, db)
      lastSeq = item.seq
    }
    if (!res.more) break
  }

  const next: SyncConfig = { ...cfg, lastSeq, pushedUntil, lastSyncAt: Date.now(), schema: SYNC_SCHEMA }
  return { cfg: next, result: { pushed: records.length, pulled } }
}
