import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addSet, deleteSet, getExerciseHistory, getLastSetsForExercise, restoreSet } from '../db/repo'
import { increment, suggestNext } from '../lib/coach'
import { platesPerSide, useSettings } from '../lib/settings'
import { tick } from '../lib/feedback'
import { showToast } from '../ui/overlay'
import type { Exercise, PlanExercise, SetEntry } from '../db/types'
import Stepper from './Stepper'
import Icon from './Icon'
import CoachButton from '../coach/CoachButton'
import { exerciseTopic } from '../coach/topics'

interface Props {
  sessionId: string
  exerciseId: string
  sets: SetEntry[]
  target?: PlanExercise
  /** Plan des laufenden Trainings, für Coach-Vorschläge */
  planId?: string
  onSetSaved: (restSeconds: number) => void
}

const fmt = (n: number) => String(n).replace('.', ',')

function removeSet(s: SetEntry) {
  void deleteSet(s.id)
  showToast(`Satz ${fmt(s.weightKg)} kg × ${s.reps} gelöscht`, { label: 'Rückgängig', run: () => void restoreSet(s.id) })
}

/** Eine Übung im laufenden Training: bisherige Sätze, geplante Sätze zum Abhaken und Eingabe des nächsten Satzes. */
export default function ExerciseCard({ sessionId, exerciseId, sets, target, planId, onSetSaved }: Props) {
  const exercise = useLiveQuery(() => db.exercises.get(exerciseId), [exerciseId])
  const last = useLiveQuery(() => getLastSetsForExercise(exerciseId, sessionId), [exerciseId, sessionId])
  const history = useLiveQuery(() => getExerciseHistory(exerciseId, sessionId), [exerciseId, sessionId])
  const suggestion = history && suggestNext(history, target, exercise)
  const working = sets.filter((s) => !s.warmup)
  const lastWorking = last?.filter((s) => !s.warmup)
  // Vorbelegen: eigener letzter Satz in diesem Training, sonst Vorschlag des Coachs, sonst Werte vom letzten Mal
  const ref = sets.at(-1)
  const initialWeight =
    ref?.weightKg ??
    (suggestion && suggestion.kind !== 'start' ? suggestion.weightKg : undefined) ??
    lastWorking?.at(0)?.weightKg ??
    target?.targetWeightKg ??
    0
  const initialReps = ref?.reps ?? suggestion?.reps ?? lastWorking?.at(0)?.reps ?? target?.repMin ?? 8

  const done = target && working.length >= target.sets
  const labels = sets.map((s, i) => (s.warmup ? 'A' : String(sets.slice(0, i + 1).filter((x) => !x.warmup).length)))

  return (
    <article className={done ? 'card done' : 'card'} aria-label={exercise?.name}>
      <header className="card-head">
        <h3>{exercise?.name ?? '…'}</h3>
        {target && (
          <span className="pill">
            {done && <Icon name="check" size={14} />}
            {working.length}/{target.sets} · {target.repMin}–{target.repMax} Wdh.
          </span>
        )}
        <CoachButton
          small
          label=""
          topic={() => exerciseTopic(sessionId, exerciseId, exercise?.name ?? 'Übung', planId)}
        />
      </header>
      {lastWorking && lastWorking.length > 0 && (
        <p className="muted small">
          Letztes Mal: {lastWorking.map((s) => `${fmt(s.weightKg)} kg × ${s.reps}`).join(' · ')}
        </p>
      )}
      {suggestion && (
        <p className={`coach-hint ${suggestion.kind}`}>
          <strong>Coach:</strong> {suggestion.text}
        </p>
      )}
      {sets.length > 0 && (
        <ol className="sets" aria-label="Erledigte Sätze">
          {sets.map((s, i) => {
            const label = labels[i]
            return (
              <li key={s.id} className={s.warmup ? 'warmup' : undefined}>
                <span className="set-no" aria-label={s.warmup ? 'Aufwärmsatz' : `Satz ${label}`}>
                  {label}
                </span>
                <span className="set-val">
                  {fmt(s.weightKg)} kg × {s.reps}
                  {s.rir !== undefined && <span className="muted"> · RIR {s.rir}</span>}
                </span>
                <button className="icon-button" aria-label={`${s.warmup ? 'Aufwärmsatz' : `Satz ${label}`} löschen`} onClick={() => removeSet(s)}>
                  <Icon name="x" size={18} />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {last !== undefined && history !== undefined && (
        <EntryForm
          key={sets.length === 0 ? 'first' : 'next'}
          exercise={exercise}
          initialWeight={initialWeight}
          initialReps={initialReps}
          setNumber={working.length + 1}
          plannedLeft={target ? Math.max(0, target.sets - working.length) : 0}
          onSave={async (weightKg, reps, rir, warmup) => {
            await addSet({ sessionId, exerciseId, weightKg, reps, rir, warmup })
            tick()
            if (!warmup) onSetSaved(target?.restSeconds ?? 90)
          }}
        />
      )}
    </article>
  )
}

function EntryForm(props: {
  exercise?: Exercise
  initialWeight: number
  initialReps: number
  setNumber: number
  plannedLeft: number
  onSave: (weightKg: number, reps: number, rir: number | undefined, warmup: boolean) => Promise<void>
}) {
  const settings = useSettings()
  const [weight, setWeight] = useState(props.initialWeight)
  const [reps, setReps] = useState(props.initialReps)
  const [rir, setRir] = useState<number | undefined>(undefined)
  const [warmup, setWarmup] = useState(false)
  const [saving, setSaving] = useState(false)

  const step =
    settings.weightStep === 'auto' ? increment(props.exercise?.equipment, props.exercise?.muscleGroup) || 1.25 : settings.weightStep
  const isBarbell = props.exercise?.equipment === 'Langhantel'
  const plates = isBarbell ? platesPerSide(weight, settings.barKg, settings.plates) : undefined

  async function save() {
    if (reps <= 0 || saving) return
    setSaving(true)
    try {
      await props.onSave(weight, reps, rir, warmup)
      setRir(undefined)
      setWarmup(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {props.plannedLeft > 0 && (
        <ol className="sets planned" aria-label="Geplante Sätze">
          {Array.from({ length: props.plannedLeft }, (_, i) => (
            <li key={i}>
              <span className="set-no">{props.setNumber + i}</span>
              <span className="set-val muted">
                {fmt(weight)} kg × {reps}
              </span>
              {i === 0 && !warmup && (
                <button className="tick-button" aria-label={`Satz ${props.setNumber} mit ${fmt(weight)} kg × ${reps} abhaken`} onClick={save}>
                  <Icon name="check" size={20} />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="entry">
        <Stepper label="Gewicht" unit="kg" value={weight} step={step} onChange={setWeight} />
        <Stepper label="Wdh." value={reps} step={1} min={1} onChange={setReps} />
      </div>
      {plates && (
        <p className="plates small" aria-live="polite">
          {weight <= settings.barKg ? (
            <span className="muted">Leere Stange ({fmt(settings.barKg)} kg)</span>
          ) : (
            <>
              <span className="muted">Pro Seite:</span>
              {plates.plates.map((p, i) => (
                <span key={i} className="plate" data-kg={p}>
                  {fmt(p)}
                </span>
              ))}
              {plates.rest > 0 && <span className="muted">+ {fmt(plates.rest)} kg nicht steckbar</span>}
            </>
          )}
        </p>
      )}
      <div className="rir" role="group" aria-label="Wiederholungen in Reserve">
        <span className="muted small" aria-hidden="true">
          RIR
        </span>
        {[0, 1, 2, 3, 4].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={rir === n}
            aria-label={`${n}${n === 4 ? ' oder mehr' : ''} Wiederholungen in Reserve`}
            className={rir === n ? 'chip active' : 'chip'}
            onClick={() => setRir(rir === n ? undefined : n)}
          >
            {n}
            {n === 4 ? '+' : ''}
          </button>
        ))}
      </div>
      <label className="switch compact">
        <input type="checkbox" checked={warmup} onChange={(e) => setWarmup(e.target.checked)} />
        <span>Aufwärmsatz (zählt nicht zum Ziel)</span>
      </label>
      <button className="big-button" onClick={save} disabled={saving}>
        {warmup ? 'Aufwärmsatz speichern' : `Satz ${props.setNumber} speichern`}
      </button>
    </>
  )
}
