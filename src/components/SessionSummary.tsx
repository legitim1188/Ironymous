import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { summarizeSession } from '../lib/summary'
import { makeLoads } from '../lib/load'
import { formatSet } from '../lib/timed'
import Icon from './Icon'
import PlanReview from './PlanReview'

const kg = (n: number) => `${n.toLocaleString('de-DE')} kg`

/** Abschluss-Screen nach dem Training. */
export default function SessionSummary({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const data = useLiveQuery(async () => {
    const session = await db.sessions.get(sessionId)
    if (!session) return null
    const [sessions, sets, exercises, measurements, dayName] = await Promise.all([
      db.sessions.toArray(),
      db.sets.toArray(),
      db.exercises.toArray(),
      db.measurements.toArray(),
      session.planDayId ? db.planDays.get(session.planDayId).then((d) => d?.name) : undefined,
    ])
    return {
      summary: summarizeSession(session, sessions, sets, makeLoads(exercises, measurements)),
      names: new Map(exercises.map((e) => [e.id, e.name])),
      planDayId: session.planDayId,
      title: dayName ?? 'Freies Training',
    }
  }, [sessionId])

  if (!data) return null
  const { summary: s, names, title, planDayId } = data
  return (
    <section className="summary-screen">
      <div className="summary-hero">
        <span className="summary-badge">
          <Icon name="check" size={32} />
        </span>
        <h1>Stark gemacht!</h1>
        <p className="muted">{title} ist gespeichert.</p>
      </div>
      <div className="tiles">
        <div className="tile">
          <div className="tile-value">{s.minutes} min</div>
          <div className="tile-label">Dauer</div>
        </div>
        <div className="tile">
          <div className="tile-value">{s.workingSets}</div>
          <div className="tile-label">
            Sätze · {s.exercises} {s.exercises === 1 ? 'Übung' : 'Übungen'}
          </div>
        </div>
        <div className="tile">
          <div className="tile-value">{kg(s.volume)}</div>
          <div className="tile-label">
            Volumen
            {s.volumeChangePct !== undefined && (
              <span className={s.volumeChangePct >= 0 ? 'up' : 'down'}>
                {' '}
                {s.volumeChangePct > 0 ? '+' : ''}
                {s.volumeChangePct.toLocaleString('de-DE')} % zum letzten Mal
              </span>
            )}
          </div>
        </div>
      </div>
      {s.records.length > 0 && (
        <div className="panel records">
          <h3>
            <Icon name="trophy" size={20} /> Neue Bestwerte
          </h3>
          <ul className="list">
            {s.records.map((r) => (
              <li key={r.exerciseId}>
                <span>{names.get(r.exerciseId)}</span>
                <span className="muted small">{formatSet(r)}</span>
                <span className="up small">{r.seconds !== undefined ? 'Längste Zeit' : r.e1rm === 0 ? 'Meiste Wdh.' : `1RM ${kg(r.e1rm)}`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {planDayId && <PlanReview planDayId={planDayId} />}
      <button className="big-button" onClick={onClose}>
        Fertig
      </button>
    </section>
  )
}
