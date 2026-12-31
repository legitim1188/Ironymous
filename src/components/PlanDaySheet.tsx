import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { getCoachBasis, getLastSetsForExercise, getPlanExercises } from '../db/repo'
import { suggestNext } from '../lib/coach'
import { format37 } from '../lib/method37'
import { blockWeek, describeTarget, estimateMinutes, snapshotTargets } from '../lib/plan'
import { compactSets, isTimed } from '../lib/timed'
import Icon from './Icon'

/** Vorschau eines Plantags: Übungen, Sollwerte und letzte Leistung. Erst der Knopf unten startet das Training. */
export default function PlanDaySheet({
  planDayId,
  onStart,
  onClose,
}: {
  planDayId: string
  onStart: () => void
  onClose: () => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const data = useLiveQuery(async () => {
    const day = await db.planDays.get(planDayId)
    const plan = day && (await db.plans.get(day.planId))
    const deload = plan ? (blockWeek(plan)?.deload ?? false) : false
    // Dieselbe Kopie wie beim Start, damit Vorschau und Training übereinstimmen
    const targets = snapshotTargets(await getPlanExercises(planDayId), deload)
    const items = await Promise.all(
      targets.map(async (target) => {
        const exercise = await db.exercises.get(target.exerciseId)
        const { history, pauseDays } = await getCoachBasis(target.exerciseId)
        return {
          target,
          exercise,
          last: (await getLastSetsForExercise(target.exerciseId)).filter((s) => !s.warmup),
          // Derselbe Vorschlag, mit dem das Training die Sätze vorbelegt
          today: suggestNext(history, target, exercise, { deload, pauseDays }),
        }
      }),
    )
    const lastSession = (await db.sessions.toArray())
      .filter((s) => s.planDayId === planDayId && s.endedAt && !s.deleted)
      .sort((a, b) => b.startedAt - a.startedAt)[0]
    return { day, plan, deload, items, lastAt: lastSession?.startedAt }
  }, [planDayId])

  useEffect(() => {
    const before = document.activeElement
    sheetRef.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const items = data?.items ?? []
  const timedIds = new Set(items.filter(({ exercise }) => isTimed(exercise)).map(({ target }) => target.exerciseId))
  const minutes = estimateMinutes(
    items.map(({ target }) => target),
    (t) => timedIds.has(t.exerciseId),
  )
  const sets = items.reduce((n, { target }) => n + target.sets, 0)

  return (
    <div className="day-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="sheet day-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="day-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head day-sheet-head">
          <div>
            <span className="muted small">{data?.plan?.name}</span>
            <h3 id="day-sheet-title">{data?.day?.name ?? '…'}</h3>
          </div>
          <button className="icon-button" aria-label="Schließen" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {data && (
          <div className="day-sheet-body">
            {items.length > 0 ? (
              <p className="muted small">
                {items.length} {items.length === 1 ? 'Übung' : 'Übungen'} · {sets} {sets === 1 ? 'Satz' : 'Sätze'} · ca. {minutes} min
                {data.lastAt && ` · zuletzt am ${new Date(data.lastAt).toLocaleDateString('de-DE')}`}
              </p>
            ) : (
              <p className="muted">
                Dieser Tag hat noch keine Übungen. Lege sie unter <Link to="/plaene">Pläne</Link> fest oder füge sie im
                Training hinzu.
              </p>
            )}
            {data.deload && <p className="block-week deload">Leichtere Woche: halbe Sätze, etwa 10 % weniger Gewicht</p>}
            <ol className="day-exercises">
              {items.map(({ target, exercise, last, today }) => (
                <li key={target.exerciseId}>
                  <span className="day-exercise-name">{exercise?.name ?? 'Unbekannte Übung'}</span>
                  <span>{describeTarget(target, isTimed(exercise))}</span>
                  <span className="muted small">
                    {exercise && `${exercise.muscleGroup} · ${exercise.equipment} · `}
                    {target.restSeconds} s Pause
                  </span>
                  {target.superset && (
                    <span className="superset-line small">
                      <Icon name="link" size={16} />
                      Supersatz mit {items.find((x) => x.target.superset === target.superset && x.target !== target)?.exercise?.name}
                    </span>
                  )}
                  {exercise?.note && <span className="small">Notiz: {exercise.note}</span>}
                  <span className={`coach-hint day-today ${today.kind}`}>
                    <strong>Heute:</strong> {today.text}
                  </span>
                  {last.length > 0 && (
                    <span className="muted small">
                      Letztes Mal: {last.every((s) => s.scheme === '3-7') ? format37(last) : compactSets(last)}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        <button className="big-button" onClick={onStart} disabled={!data}>
          <Icon name="play" />
          Training starten
        </button>
      </div>
    </div>
  )
}
