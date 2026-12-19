import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getActiveSession, getPlanDays, getPlanExercises, listPlans, startSession } from '../db/repo'
import SessionView from '../components/SessionView'
import SessionSummary from '../components/SessionSummary'
import Icon from '../components/Icon'
import { EmptyState, Skeleton } from '../ui/Skeleton'

export default function TrainingPage() {
  const [finishedId, setFinishedId] = useState<string | null>(null)
  const active = useLiveQuery(async () => (await getActiveSession()) ?? null)
  const plans = useLiveQuery(async () => {
    const list = await listPlans()
    return Promise.all(
      list.map(async (p) => ({
        plan: p,
        days: await Promise.all((await getPlanDays(p.id)).map(async (d) => ({ day: d, count: (await getPlanExercises(d.id)).length }))),
      })),
    )
  })
  const lastSession = useLiveQuery(async () =>
    (await db.sessions.orderBy('startedAt').reverse().toArray()).find((s) => s.endedAt && !s.deleted),
  )

  if (finishedId) return <SessionSummary sessionId={finishedId} onClose={() => setFinishedId(null)} />
  if (active === undefined || plans === undefined) return <Skeleton rows={3} />
  if (active) return <SessionView session={active} onFinished={setFinishedId} />

  const hasDays = plans.some((p) => p.days.length)
  return (
    <section>
      <h1>Training</h1>
      <button className="big-button" onClick={() => startSession()}>
        <Icon name="play" />
        Freies Training starten
      </button>

      <h2>Nach Plan</h2>
      {hasDays ? (
        plans.map(({ plan, days }) =>
          days.map(({ day, count }) => (
            <button key={day.id} className="day-button" onClick={() => startSession(day.id)}>
              <span>
                <span className="day-button-plan">{plan.name}</span>
                <span className="day-button-name">{day.name}</span>
                <span className="day-button-plan">
                  {count} {count === 1 ? 'Übung' : 'Übungen'}
                </span>
              </span>
              <Icon name="chevron" />
            </button>
          )),
        )
      ) : (
        <EmptyState icon="plans" title="Noch kein Trainingsplan">
          Lege unter <Link to="/plaene">Pläne</Link> einen Plan mit Trainingstagen an, zum Beispiel Push, Pull und Beine.
          Dann startest du hier mit einem Tipp und siehst deine Zielsätze.
        </EmptyState>
      )}

      {lastSession && (
        <p className="muted small">Letztes Training: {new Date(lastSession.startedAt).toLocaleDateString('de-DE')}</p>
      )}
    </section>
  )
}
