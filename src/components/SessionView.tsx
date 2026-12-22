import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addExerciseToSession, finishSession, getPlanExercises, getSessionSets, startSession } from '../db/repo'
import type { Session } from '../db/types'
import ExerciseCard from './ExerciseCard'
import ExercisePicker from './ExercisePicker'
import PlanDayList from './PlanDayList'
import RestTimer from './RestTimer'
import Icon from './Icon'
import { requestSync } from '../sync/manager'
import { confirmDialog } from '../ui/overlay'
import { unlockAudio } from '../lib/feedback'
import { useSettings } from '../lib/settings'
import { is37, REPS_37 } from '../lib/method37'
import { useWakeLock } from '../lib/useWakeLock'
import CoachButton from '../coach/CoachButton'
import { trainingTopic } from '../coach/topics'

export default function SessionView({ session, onFinished }: { session: Session; onFinished: (id: string) => void }) {
  const loadedSets = useLiveQuery(() => getSessionSets(session.id), [session.id])
  const sets = loadedSets ?? []
  // Sollwerte aus der Kopie im Training; nur ältere Trainings ohne Kopie lesen den Plan
  const liveTargets = useLiveQuery(
    async () => (session.planDayId && !session.targets ? getPlanExercises(session.planDayId) : []),
    [session.planDayId, session.targets],
  )
  const targets = session.targets ?? liveTargets
  const day = useLiveQuery(
    async () => (session.planDayId ? await db.planDays.get(session.planDayId) : undefined),
    [session.planDayId],
  )
  const dayName = day?.name
  const planId = session.planId ?? day?.planId
  const [picking, setPicking] = useState(false)
  const [rest, setRest] = useState<{ startedAt: number; seconds: number } | null>(null)
  // Nur eine Übung ist offen: die gewählte, sonst die erste, die noch nicht fertig ist
  const [chosen, setChosen] = useState<string | null>(null)
  const { keepAwake } = useSettings()
  useWakeLock(keepAwake)

  const started = new Date(session.startedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  const working = sets.filter((s) => !s.warmup).length
  const plannedOf = (id: string) => {
    const t = targets?.find((x) => x.exerciseId === id)
    return t ? t.sets * (is37(t) ? REPS_37.length : 1) : 0
  }
  const doneOf = (id: string) => sets.filter((s) => s.exerciseId === id && !s.warmup).length
  const isDone = (id: string) => plannedOf(id) > 0 && doneOf(id) >= plannedOf(id)
  const active = chosen && session.exerciseIds.includes(chosen) ? chosen : session.exerciseIds.find((id) => !isDone(id))
  const plannedTotal = session.exerciseIds.reduce((n, id) => n + plannedOf(id), 0)
  const doneTotal = session.exerciseIds.reduce((n, id) => n + Math.min(doneOf(id), plannedOf(id)), 0)

  async function finish() {
    const ok = await confirmDialog({
      title: 'Training beenden?',
      message: sets.length === 0 ? 'Es ist noch kein Satz eingetragen. Das leere Training wird verworfen.' : `${working} ${working === 1 ? 'Satz wird' : 'Sätze werden'} gespeichert.`,
      confirmLabel: 'Beenden',
      cancelLabel: 'Weiter',
    })
    if (!ok) return
    await finishSession(session.id)
    void requestSync()
    if (sets.length > 0) onFinished(session.id)
  }

  /** Wechselt aus einem Training ohne Sätze direkt zu einem Plantag. */
  async function switchToDay(planDayId: string) {
    const added = session.exerciseIds.filter((id) => !targets?.some((t) => t.exerciseId === id))
    if (added.length > 0) {
      const ok = await confirmDialog({
        title: 'Zum Plan wechseln?',
        message: `Es ist noch kein Satz eingetragen. ${added.length === 1 ? 'Die hinzugefügte Übung wird' : 'Die hinzugefügten Übungen werden'} aus diesem Training verworfen.`,
        confirmLabel: 'Wechseln',
        cancelLabel: 'Abbrechen',
      })
      if (!ok) return
    }
    await startSession(planDayId)
    void requestSync()
  }

  return (
    <section className={rest ? 'session resting' : 'session'}>
      <div className="session-head">
        <div>
          <h1>{dayName ?? 'Freies Training'}</h1>
          <p className="muted small">
            Seit {started} Uhr · {working} {working === 1 ? 'Satz' : 'Sätze'}
            {session.deload === 1 && <span className="pill deload-pill">Deload-Woche</span>}
          </p>
        </div>
        <div className="session-actions">
          <CoachButton topic={() => trainingTopic(session.id, dayName, planId)} />
          <button className="secondary" onClick={finish}>
            Beenden
          </button>
        </div>
      </div>

      {plannedTotal > 0 && (
        <div
          className="session-progress"
          role="progressbar"
          aria-label="Fortschritt im Training"
          aria-valuemin={0}
          aria-valuemax={plannedTotal}
          aria-valuenow={doneTotal}
        >
          <span style={{ width: `${(doneTotal / plannedTotal) * 100}%` }} />
        </div>
      )}

      {rest && (
        <RestTimer
          startedAt={rest.startedAt}
          seconds={rest.seconds}
          onAdjust={(d) => setRest((r) => (r ? { ...r, seconds: Math.max(5, r.seconds + d) } : r))}
          onDone={() => setRest(null)}
        />
      )}

      {session.exerciseIds.length === 0 && (
        <p className="muted">Füge deine erste Übung hinzu. Die Werte vom letzten Mal werden automatisch vorgeschlagen.</p>
      )}

      {session.exerciseIds.map((id) => (
        <ExerciseCard
          key={id}
          sessionId={session.id}
          exerciseId={id}
          sets={sets.filter((s) => s.exerciseId === id)}
          target={targets?.find((t) => t.exerciseId === id)}
          deload={session.deload === 1}
          planId={planId}
          onHoldStart={() => setRest(null)}
          collapsed={id !== active}
          onExpand={() => setChosen(id)}
          onSetSaved={(seconds, finished) => {
            unlockAudio()
            setRest({ startedAt: Date.now(), seconds })
            // Übung fertig: die nächste offene klappt auf
            if (finished) setChosen(null)
          }}
        />
      ))}

      <button className="big-button secondary" onClick={() => setPicking(true)}>
        <Icon name="plus" />
        Übung hinzufügen
      </button>

      {loadedSets?.length === 0 && (
        <PlanDayList
          title={session.planDayId ? 'Anderen Tag starten' : 'Nach Plan starten'}
          excludeDayId={session.planDayId}
          onStart={switchToDay}
        />
      )}

      {picking && (
        <ExercisePicker
          exclude={session.exerciseIds}
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            await addExerciseToSession(session.id, id)
            setChosen(id)
            setPicking(false)
          }}
        />
      )}
    </section>
  )
}
