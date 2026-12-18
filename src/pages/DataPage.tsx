import { db } from '../db/db'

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
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `ironymous-export-${data.exportedAt.slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function wipe() {
    if (!window.confirm('Wirklich alle Trainingsdaten auf diesem Gerät löschen?')) return
    await db.delete()
    window.location.reload()
  }

  return (
    <section>
      <h1>Daten</h1>
      <p>
        Alle Daten liegen nur auf diesem Gerät. Es gibt kein Konto, keinen Namen und keine E-Mail-Adresse. Die
        verschlüsselte Synchronisation zwischen iPhone und Laptop folgt in Phase 2.
      </p>
      <div className="stack">
        <button onClick={exportJson}>Alle Daten exportieren (JSON)</button>
        <button className="danger" onClick={wipe}>
          Alle Daten löschen
        </button>
      </div>
    </section>
  )
}
