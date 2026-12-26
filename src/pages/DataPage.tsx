import { db } from '../db/db'
import SyncPanel from '../components/SyncPanel'
import { confirmDialog } from '../ui/overlay'

export default function DataPage() {
  async function exportJson() {
    const data = {
      app: 'ironymous',
      exportedAt: new Date().toISOString(),
      exercises: await db.exercises.toArray(),
      plans: await db.plans.toArray(),
      planDays: await db.planDays.toArray(),
      planExercises: await db.planExercises.toArray(),
      sessions: await db.sessions.toArray(),
      sets: await db.sets.toArray(),
      measurements: await db.measurements.toArray(),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `ironymous-export-${data.exportedAt.slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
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
        <button className="danger" onClick={wipe}>
          Alle Daten löschen
        </button>
      </div>
    </section>
  )
}
