import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addExerciseToSession, finishSession, getPlanExercises, getSessionSets, setSessionSuperset, startSession, swapExerciseInSession, undoSwap } from '../db/repo'
import type { Exercise, Session } from '../db/types'
import ExerciseCard from './ExerciseCard'
import ExercisePicker from './ExercisePicker'
import PlanDayList from './PlanDayList'
import RestTimer from './RestTimer'
import Icon from './Icon'
import { requestSync } from '../sync/manager'
import { confirmDialog, showToast } from '../ui/overlay'
import { unlockAudio } from '../lib/feedback'
import { useSettings } from '../lib/settings'
import { useRest } from '../lib/rest'
import { is37, REPS_37 } from '../lib/method37'
import { afterSupersetSet, partnerOf } from '../lib/superset'
import { useWakeLock } from '../lib/useWakeLock'
import CoachButton from '../coach/CoachButton'
import { trainingTopic } from '../coach/topics'

/** So lange ohne neuen Satz: nachfragen, ob das Beenden vergessen wurde */
const STALE_MS = 3 * 3_600_000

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
  const [swapping, setSwapping] = useState<Exercise | null>(null)
  const [rest, setRest] = useRest(session.id)
  // Nur eine Übung ist offen: die gewählte, sonst die erste, die noch nicht fertig ist
  const [chosen, setChosen] = useState<string | null>(null)
  const { keepAwake } = useSettings()
  useWakeLock(keepAwake)

  // Beim Zurückkehren in die App neu prüfen, ob das Training vergessen wurde
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const update = () => setNowMs(Date.now())
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const lastActivity = Math.max(session.startedAt, ...sets.map((s) => s.createdAt))
  const stale = loadedSets !== undefined && nowMs - lastActivity > STALE_MS

  const started = new Date(session.startedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  const working = sets.filter((s) => !s.warmup).length
  // Auch Sätze zeigen, deren Übung nicht mehr in der Liste steht (z. B. „Rückgängig“ nach einem Tausch)
  const exerciseIds = [...new Set([...session.exerciseIds, ...sets.map((s) => s.exerciseId)])]
  const plannedOf = (id: string) => {
    const t = targets?.find((x) => x.exerciseId === id)
    return t ? t.sets * (is37(t) ? REPS_37.length : 1) : 0
  }
  const doneOf = (id: string) => sets.filter((s) => s.exerciseId === id && !s.warmup).length
  const isDone = (id: string) => plannedOf(id) > 0 && doneOf(id) >= plannedOf(id)
  const active = chosen && exerciseIds.includes(chosen) ? chosen : exerciseIds.find((id) => !isDone(id))
  const names = useLiveQuery(
    async () => new Map((await db.exercises.bulkGet(exerciseIds)).filter((e) => !!e).map((e) => [e.id, e.name])),
    [exerciseIds.join()],
  )
  const planOf = (id: string) => targets?.find((t) => t.exerciseId === id)
  /** Nächste Übung, mit der ein Supersatz möglich ist: noch offen, ohne Partner, ohne 3/7-Methode */
  const candidateFor = (id: string) =>
    exerciseIds
      .slice(exerciseIds.indexOf(id) + 1)
      .find((x) => !isDone(x) && !partnerOf(session.supersets, x) && !is37(planOf(x)))

  function setSaved(id: string, seconds: number, finished: boolean) {
    unlockAudio()
    const partner = partnerOf(session.supersets, id)
    if (partner && exerciseIds.includes(partner)) {
      const step = afterSupersetSet(
        { id, done: doneOf(id) + 1, planned: plannedOf(id) },
        { id: partner, done: doneOf(partner), planned: plannedOf(partner) },
        exerciseIds,
      )
      setRest(step.rest ? { startedAt: Date.now(), seconds: Math.max(seconds, planOf(partner)?.restSeconds ?? 0) } : null)
      setChosen(step.next)
      return
    }
    setRest({ startedAt: Date.now(), seconds })
    // Übung fertig: die nächste offene klappt auf
    if (finished) setChosen(null)
  }

  const plannedTotal = exerciseIds.reduce((n, id) => n + plannedOf(id), 0)
  const doneTotal = exerciseIds.reduce((n, id) => n + Math.min(doneOf(id), plannedOf(id)), 0)

  function supersetProps(id: string) {
    const partner = partnerOf(session.supersets, id)
    const candidate = is37(planOf(id)) ? undefined : candidateFor(id)
    return {
      partner: partner && names?.get(partner),
      candidate: candidate && names?.get(candidate),
      onLink: () => candidate && void setSessionSuperset(session.id, id, candidate),
      onUnlink: () => void setSessionSuperset(session.id, id),
    }
  }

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

  async function swap(old: Exercise, newId: string) {
    setSwapping(null)
    const undo = await swapExerciseInSession(session.id, old.id, newId)
    if (!undo) return
    const name = (await db.exercises.get(newId))?.name ?? 'neue Übung'
    showToast(`${old.name} gegen ${name} getauscht`, {
      label: 'Rückgängig',
      run: () =>
        void undoSwap(undo).then((ok) => {
          if (!ok) showToast('Der Tausch lässt sich nicht mehr zurücknehmen, weil sich das Training seitdem geändert hat.')
        }),
    })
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

      {stale && (
        <div className="card stale" role="status">
          <p>
            {sets.length > 0
              ? `Der letzte Satz war am ${new Date(lastActivity).toLocaleString('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' })} Uhr. Hast du vergessen, das Training zu beenden? Es endet dann mit diesem Satz.`
              : 'Dieses Training läuft schon länger und hat noch keinen Satz.'}
          </p>
          <button onClick={finish}>Training beenden</button>
        </div>
      )}

      {rest && (
        <RestTimer
          key={rest.startedAt}
          startedAt={rest.startedAt}
          seconds={rest.seconds}
          onAdjust={(d) => setRest((r) => (r ? { ...r, seconds: Math.max(5, r.seconds + d) } : r))}
          onDone={() => setRest(null)}
        />
      )}

      {exerciseIds.length === 0 && (
        <p className="muted">Füge deine erste Übung hinzu. Die Werte vom letzten Mal werden automatisch vorgeschlagen.</p>
      )}

      {exerciseIds.map((id) => (
        <ExerciseCard
          key={id}
          sessionId={session.id}
          exerciseId={id}
          sets={sets.filter((s) => s.exerciseId === id)}
          target={targets?.find((t) => t.exerciseId === id)}
          deload={session.deload === 1}
          planId={planId}
          onSwap={setSwapping}
          onHoldStart={() => setRest(null)}
          collapsed={id !== active}
          onExpand={() => setChosen(id)}
          superset={supersetProps(id)}
          onSetSaved={(seconds, finished) => setSaved(id, seconds, finished)}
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
          exclude={exerciseIds}
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            await addExerciseToSession(session.id, id)
            setChosen(id)
            setPicking(false)
          }}
        />
      )}

      {swapping && (
        <ExercisePicker
          title={`Ersatz für ${swapping.name}`}
          initialGroup={swapping.muscleGroup}
          exclude={exerciseIds}
          onClose={() => setSwapping(null)}
          onPick={(id) => void swap(swapping, id)}
        />
      )}
    </section>
  )
}
