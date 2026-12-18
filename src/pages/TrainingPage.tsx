import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

export default function TrainingPage() {
  const lastSession = useLiveQuery(() => db.sessions.orderBy('startedAt').last())
  return (
    <section>
      <h1>Training</h1>
      <button className="big-button" disabled title="Kommt in Phase 1">
        Freies Training starten
      </button>
      <button className="big-button secondary" disabled title="Kommt in Phase 1">
        Training nach Plan
      </button>
      <p className="muted">
        {lastSession
          ? `Letztes Training: ${new Date(lastSession.startedAt).toLocaleDateString('de-DE')}`
          : 'Noch kein Training erfasst. Das Eintragen von Sätzen kommt in Phase 1.'}
      </p>
    </section>
  )
}
