import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getActiveSession, startSession } from '../db/repo'
import PlanDayList from '../components/PlanDayList'
import PlanReview from '../components/PlanReview'
import SessionView from '../components/SessionView'
import SessionSummary from '../components/SessionSummary'
import Icon from '../components/Icon'
import { EmptyState, Skeleton } from '../ui/Skeleton'

export default function TrainingPage() {
  const [finishedId, setFinishedId] = useState<string | null>(null)
  const active = useLiveQuery(async () => (await getActiveSession()) ?? null)
  const lastSession = useLiveQuery(async () =>
    (await db.sessions.orderBy('startedAt').reverse().toArray()).find((s) => s.endedAt && !s.deleted),
  )

  if (finishedId) return <SessionSummary sessionId={finishedId} onClose={() => setFinishedId(null)} />
  if (active === undefined) return <Skeleton rows={3} />
  if (active) return <SessionView key={active.id} session={active} onFinished={setFinishedId} />

  return (
    <section>
      <h1>Training</h1>
      <button className="big-button" onClick={() => startSession()}>
        <Icon name="play" />
        Freies Training starten
      </button>

      <PlanDayList
        title="Nach Plan"
        onStart={(dayId) => startSession(dayId)}
        empty={
          <>
            <h2>Nach Plan</h2>
            <EmptyState icon="plans" title="Noch kein Trainingsplan">
              Lege unter <Link to="/plaene">Pläne</Link> einen Plan mit Trainingstagen an, zum Beispiel Push, Pull und
              Beine. Hier siehst du dann vor dem Start alle Übungen mit deinen Zielsätzen. Inaktive Pläne erscheinen
              hier nicht.
            </EmptyState>
          </>
        }
      />

      <PlanReview />

      {lastSession && (
        <p className="muted small">Letztes Training: {new Date(lastSession.startedAt).toLocaleDateString('de-DE')}</p>
      )}
    </section>
  )
}
