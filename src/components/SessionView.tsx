import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addExerciseToSession, finishSession, getPlanExercises, getSessionSets } from '../db/repo'
import type { Session } from '../db/types'
import ExerciseCard from './ExerciseCard'
import ExercisePicker from './ExercisePicker'
import RestTimer from './RestTimer'
import { requestSync } from '../sync/manager'

export default function SessionView({ session }: { session: Session }) {
  const sets = useLiveQuery(() => getSessionSets(session.id), [session.id]) ?? []
  const targets = useLiveQuery(
    async () => (session.planDayId ? getPlanExercises(session.planDayId) : []),
    [session.planDayId],
  )
  const dayName = useLiveQuery(
    async () => (session.planDayId ? (await db.planDays.get(session.planDayId))?.name : undefined),
    [session.planDayId],
  )
  const [picking, setPicking] = useState(false)
  const [rest, setRest] = useState<{ startedAt: number; seconds: number } | null>(null)

  const started = new Date(session.startedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })

  async function finish() {
    if (!window.confirm('Training beenden?')) return
    await finishSession(session.id)
    void requestSync()
  }

  return (
    <section>
      <div className="session-head">
        <div>
          <h1>{dayName ?? 'Freies Training'}</h1>
          <p className="muted small">
            Seit {started} Uhr · {sets.length} {sets.length === 1 ? 'Satz' : 'Sätze'}
          </p>
        </div>
        <button className="secondary" onClick={finish}>
          Beenden
        </button>
      </div>

      {rest && <RestTimer startedAt={rest.startedAt} seconds={rest.seconds} onDone={() => setRest(null)} />}

      {session.exerciseIds.map((id) => (
        <ExerciseCard
          key={id}
          sessionId={session.id}
          exerciseId={id}
          sets={sets.filter((s) => s.exerciseId === id)}
          target={targets?.find((t) => t.exerciseId === id)}
          onSetSaved={(seconds) => setRest({ startedAt: Date.now(), seconds })}
        />
      ))}

      <button className="big-button secondary" onClick={() => setPicking(true)}>
        + Übung hinzufügen
      </button>

      {picking && (
        <ExercisePicker
          exclude={session.exerciseIds}
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            await addExerciseToSession(session.id, id)
            setPicking(false)
          }}
        />
      )}
    </section>
  )
}
