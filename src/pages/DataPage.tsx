import { useRef } from 'react'
import { db } from '../db/db'
import { buildExport, importRecords, parseExport } from '../lib/backup'
import { requestSync } from '../sync/manager'
import SyncPanel from '../components/SyncPanel'
import { confirmDialog, showToast } from '../ui/overlay'

export default function DataPage() {
  async function exportJson() {
    const data = await buildExport()
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `ironymous-export-${data.exportedAt.slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const fileRef = useRef<HTMLInputElement>(null)
  async function importJson(file: File) {
    try {
      const { records, sessions, exportedAt } = parseExport(await file.text())
      const date = exportedAt ? ` vom ${new Date(exportedAt).toLocaleDateString('de-DE')}` : ''
      const ok = await confirmDialog({
        title: 'Export einlesen?',
        message: `Der Export${date} enthält ${sessions} ${sessions === 1 ? 'Training' : 'Trainings'}. Er wird mit deinen Daten zusammengeführt, neuere Einträge auf diesem Gerät bleiben.`,
        confirmLabel: 'Einlesen',
      })
      if (!ok) return
      // Erst einen laufenden Sync abwarten, damit er den Neustart des Hochladens nicht überschreibt
      await requestSync()
      const n = await importRecords(records)
      showToast(n > 0 ? `${n} Einträge übernommen` : 'Alles aus dem Export ist schon da')
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Einlesen hat nicht geklappt.')
    }
  }

  async function wipe() {
    const ok = await confirmDialog({
      title: 'Alle Daten löschen?',
      message: 'Alle Trainingsdaten auf diesem Gerät werden gelöscht und der Sync getrennt. Die verschlüsselte Kopie auf dem Server bleibt.',
      confirmLabel: 'Alles löschen',
      danger: true,
    })
    if (!ok) return
    await db.delete()
    localStorage.removeItem('ironymous.sync')
    window.location.reload()
  }

  return (
    <section>
      <h1>Daten</h1>
      <p>
        Alle Daten liegen auf deinen Geräten. Es gibt kein Konto, keinen Namen und keine E-Mail-Adresse.
      </p>
      <SyncPanel />
      <div className="stack">
        <button onClick={exportJson}>Alle Daten exportieren (JSON)</button>
        <button className="secondary" onClick={() => fileRef.current?.click()}>
          Export wieder einlesen
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Exportdatei wählen"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void importJson(file)
          }}
        />
        <button className="danger" onClick={wipe}>
          Alle Daten löschen
        </button>
      </div>
    </section>
  )
}
