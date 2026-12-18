import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addSet, deleteSet, getExerciseHistory, getLastSetsForExercise } from '../db/repo'
import { suggestNext } from '../lib/coach'
import type { PlanExercise, SetEntry } from '../db/types'
import Stepper from './Stepper'
import Icon from './Icon'

interface Props {
  sessionId: string
  exerciseId: string
  sets: SetEntry[]
  target?: PlanExercise
  onSetSaved: (restSeconds: number) => void
}

const fmt = (n: number) => String(n).replace('.', ',')

/** Eine Übung im laufenden Training: bisherige Sätze, Werte vom letzten Mal und Eingabe des nächsten Satzes. */
export default function ExerciseCard({ sessionId, exerciseId, sets, target, onSetSaved }: Props) {
  const exercise = useLiveQuery(() => db.exercises.get(exerciseId), [exerciseId])
  const last = useLiveQuery(() => getLastSetsForExercise(exerciseId, sessionId), [exerciseId, sessionId])
  const history = useLiveQuery(() => getExerciseHistory(exerciseId, sessionId), [exerciseId, sessionId])
  const suggestion = history && suggestNext(history, target, exercise)
  // Vorbelegen: eigener letzter Satz in diesem Training, sonst Vorschlag des Coachs, sonst Werte vom letzten Mal
  const ref = sets.at(-1)
  const initialWeight = ref?.weightKg ?? (suggestion && suggestion.kind !== 'start' ? suggestion.weightKg : undefined) ?? last?.at(0)?.weightKg ?? target?.targetWeightKg ?? 0
  const initialReps = ref?.reps ?? suggestion?.reps ?? last?.at(0)?.reps ?? target?.repMin ?? 8

  const done = target && sets.length >= target.sets

  return (
    <article className={done ? 'card done' : 'card'}>
      <header className="card-head">
        <h3>{exercise?.name ?? '…'}</h3>
        {target && (
          <span className="pill">
            {done && <Icon name="check" size={14} />}
            {sets.length}/{target.sets} · {target.repMin}–{target.repMax} Wdh.
          </span>
        )}
      </header>
      {last && last.length > 0 && (
        <p className="muted small">
          Letztes Mal: {last.map((s) => `${fmt(s.weightKg)} kg × ${s.reps}`).join(' · ')}
        </p>
      )}
      {suggestion && (
        <p className={`coach-hint ${suggestion.kind}`}>
          <strong>Coach:</strong> {suggestion.text}
        </p>
      )}
      {sets.length > 0 && (
        <ol className="sets">
          {sets.map((s, i) => (
            <li key={s.id}>
              <span className="set-no">{i + 1}</span>
              <span className="set-val">
                {fmt(s.weightKg)} kg × {s.reps}
                {s.rir !== undefined && <span className="muted"> · RIR {s.rir}</span>}
              </span>
              <button className="icon-button" aria-label={`Satz ${i + 1} löschen`} onClick={() => deleteSet(s.id)}>
                <Icon name="x" size={18} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {last !== undefined && history !== undefined && (
        <EntryForm
          key={sets.length === 0 ? 'first' : 'next'}
          initialWeight={initialWeight}
          initialReps={initialReps}
          setNumber={sets.length + 1}
          onSave={async (weightKg, reps, rir) => {
            await addSet({ sessionId, exerciseId, weightKg, reps, rir })
            onSetSaved(target?.restSeconds ?? 90)
          }}
        />
      )}
    </article>
  )
}

function EntryForm(props: {
  initialWeight: number
  initialReps: number
  setNumber: number
  onSave: (weightKg: number, reps: number, rir?: number) => Promise<void>
}) {
  const [weight, setWeight] = useState(props.initialWeight)
  const [reps, setReps] = useState(props.initialReps)
  const [rir, setRir] = useState<number | undefined>(undefined)

  async function save() {
    if (reps <= 0) return
    await props.onSave(weight, reps, rir)
    setRir(undefined)
  }

  return (
    <>
      <div className="entry">
        <Stepper label="Gewicht" unit="kg" value={weight} step={2.5} onChange={setWeight} />
        <Stepper label="Wdh." value={reps} step={1} min={1} onChange={setReps} />
      </div>
      <div className="rir" role="group" aria-label="Wiederholungen in Reserve">
        <span className="muted small">RIR</span>
        {[0, 1, 2, 3, 4].map((n) => (
          <button
            key={n}
            type="button"
            className={rir === n ? 'chip active' : 'chip'}
            onClick={() => setRir(rir === n ? undefined : n)}
          >
            {n}
            {n === 4 ? '+' : ''}
          </button>
        ))}
      </div>
      <button className="big-button" onClick={save}>
        Satz {props.setNumber} speichern
      </button>
    </>
  )
}
