import { db as defaultDb, type IronymousDB } from '../db/db'
import { loadConfig, mergeRecords, saveConfig, SYNC_TABLES } from '../sync/sync'

type Records = Parameters<typeof mergeRecords>[0]

export async function buildExport(db: IronymousDB = defaultDb) {
  const tables = await Promise.all(SYNC_TABLES.map(async (t) => [t, await db.table(t).toArray()] as const))
  return { app: 'ironymous', exportedAt: new Date().toISOString(), ...Object.fromEntries(tables) }
}

const isText = (v: unknown) => typeof v === 'string' && v !== ''
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
/** Felder, ohne die die App mit einem Datensatz nicht umgehen kann */
const REQUIRED: Record<(typeof SYNC_TABLES)[number], Record<string, (v: unknown) => boolean>> = {
  exercises: { name: isText, muscleGroup: isText, equipment: isText },
  plans: { name: isText, goal: isText },
  planDays: { planId: isText, name: isText, order: isNumber },
  planExercises: { planDayId: isText, exerciseId: isText, order: isNumber, sets: isNumber, repMin: isNumber, repMax: isNumber, restSeconds: isNumber },
  sessions: { startedAt: isNumber, exerciseIds: (v) => Array.isArray(v) && v.every(isText) },
  sets: { sessionId: isText, exerciseId: isText, setNumber: isNumber, weightKg: isNumber, reps: isNumber, createdAt: isNumber },
  measurements: { date: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) },
}

/** Liest und prüft eine Exportdatei. Wirft einen Fehler mit verständlicher Meldung, bevor etwas geändert wird. */
export function parseExport(text: string): { records: Records; sessions: number; exportedAt?: string } {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.')
  }
  if (data?.app !== 'ironymous') throw new Error('Das ist keine Exportdatei von Ironymous.')
  const records: Records = []
  for (const t of SYNC_TABLES) {
    const rows = data[t]
    // Ältere Exporte kennen noch nicht alle Tabellen
    if (rows === undefined) continue
    if (!Array.isArray(rows)) throw new Error('Die Datei ist beschädigt. Es wurde nichts geändert.')
    for (const r of rows) {
      const ok =
        r && isText(r.id) && isNumber(r.updatedAt) && (r.deleted === 0 || r.deleted === 1) && Object.entries(REQUIRED[t]).every(([k, check]) => check(r[k]))
      if (!ok) throw new Error('Die Datei ist beschädigt. Es wurde nichts geändert.')
      records.push({ t, r })
    }
  }
  const sessions = records.filter(({ t, r }) => t === 'sessions' && !(r as unknown as { deleted: number }).deleted).length
  return { records, sessions, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : undefined }
}

/** Spielt einen Export ein. Neuere Einträge auf dem Gerät bleiben. Gibt die Anzahl der übernommenen Datensätze zurück. */
export async function importRecords(records: Records, db: IronymousDB = defaultDb): Promise<number> {
  const changed = await mergeRecords(records, db)
  // Eingespielte Datensätze sind älter als der letzte Upload: einmal alles neu hochladen, damit die anderen Geräte sie bekommen
  const cfg = loadConfig()
  if (cfg && changed > 0) saveConfig({ ...cfg, pushedUntil: 0 })
  return changed
}
