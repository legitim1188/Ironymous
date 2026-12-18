import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

export default function DashboardPage() {
  const stats = useLiveQuery(async () => ({
    exercises: await db.exercises.where('deleted').equals(0).count(),
    sessions: await db.sessions.where('deleted').equals(0).count(),
    sets: await db.sets.where('deleted').equals(0).count(),
  }))
  return (
    <section>
      <h1>Dashboard</h1>
      <div className="tiles">
        <Tile label="Trainings" value={stats?.sessions} />
        <Tile label="Sätze" value={stats?.sets} />
        <Tile label="Übungen im Katalog" value={stats?.exercises} />
      </div>
      <p className="muted">Kraftkurven, Rekorde und Volumen je Übung folgen in Phase 2.</p>
    </section>
  )
}

function Tile({ label, value }: { label: string; value?: number }) {
  return (
    <div className="tile">
      <div className="tile-value">{value ?? '–'}</div>
      <div className="tile-label">{label}</div>
    </div>
  )
}
