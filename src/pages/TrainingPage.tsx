import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getActiveSession, getPlanDays, listPlans, startSession } from '../db/repo'
import SessionView from '../components/SessionView'
import Icon from '../components/Icon'

export default function TrainingPage() {
  const active = useLiveQuery(async () => (await getActiveSession()) ?? null)
  const plans = useLiveQuery(async () => {
    const list = await listPlans()
    return Promise.all(list.map(async (p) => ({ plan: p, days: await getPlanDays(p.id) })))
  })
  const lastSession = useLiveQuery(async () =>
    (await db.sessions.orderBy('startedAt').reverse().toArray()).find((s) => s.endedAt && !s.deleted),
  )

  if (active === undefined) return null
  if (active) return <SessionView session={active} />

  return (
    <section>
      <h1>Training</h1>
      <button className="big-button" onClick={() => startSession()}>
        <Icon name="play" />
        Freies Training starten
      </button>

      <h2>Nach Plan</h2>
      {plans && plans.some((p) => p.days.length) ? (
        plans.map(({ plan, days }) =>
          days.map((day) => (
            <button key={day.id} className="day-button" onClick={() => startSession(day.id)}>
              <span>
                <span className="day-button-plan">{plan.name}</span>
                <span className="day-button-name">{day.name}</span>
              </span>
              <Icon name="chevron" />
            </button>
          )),
        )
      ) : (
        <p className="muted">
          Noch kein Plan angelegt. <Link to="/plaene">Plan anlegen</Link>
        </p>
      )}

      {lastSession && (
        <p className="muted small">Letztes Training: {new Date(lastSession.startedAt).toLocaleDateString('de-DE')}</p>
      )}
    </section>
  )
}
