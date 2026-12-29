import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addSet, getSessionSets } from '../db/repo'
import type { Exercise, ExerciseTarget } from '../db/types'
import { tick } from '../lib/feedback'
import { useSettings } from '../lib/settings'
import { formatSet, isTimed } from '../lib/timed'
import { warmupFor } from '../lib/warmup'
import Icon from './Icon'
import Stepper from './Stepper'

const list = new Intl.ListFormat('de-DE', { type: 'conjunction' })

interface Props {
  sessionId: string
  exercise: Exercise
  target?: ExerciseTarget
  /** Gewicht des ersten Arbeitssatzes */
  workKg: number
  stepKg: number
}

/** „Warmmachen“ vor dem ersten Arbeitssatz: Aufwärmsätze zum Abhaken, Hinweis auf schon warme Muskeln und eigene Aufwärmsätze. */
export default function WarmupBox({ sessionId, exercise, target, workKg, stepKg }: Props) {
  const settings = useSettings()
  const [open, setOpen] = useState(false)
  const [own, setOwn] = useState(false)
  const [saving, setSaving] = useState(false)
  const data = useLiveQuery(
    async () => ({ sets: await getSessionSets(sessionId), exercises: await db.exercises.toArray() }),
    [sessionId],
  )
  if (!data) return null

  const timed = isTimed(exercise)
  const { main, heat, by, sets } = warmupFor({
    exercise,
    target,
    workKg,
    sessionSets: data.sets,
    exercises: data.exercises,
    stepKg,
    barKg: exercise.barKg ?? settings.barKg,
  })
  const warmups = data.sets.filter((s) => s.exerciseId === exercise.id && s.warmup)
  // Offen ist, was schwerer ist als alles bisher: Ein leichter eigener Satz ersetzt so keinen schweren
  const reached = Math.max(-1, ...warmups.map((s) => s.weightKg))
  const left = timed ? [] : sets.filter((s) => s.weightKg > reached)
  const names = list.format(by)
  const known = workKg > 0 || exercise.equipment === 'Körpergewicht'

  async function save(s: { weightKg: number; reps: number; seconds?: number }) {
    if (saving) return
    setSaving(true)
    try {
      await addSet({ sessionId, exerciseId: exercise.id, ...s, warmup: true })
      tick()
      setOwn(false)
    } finally {
      setSaving(false)
    }
  }

  const ownSet = own ? (
    <OwnWarmup
      exercise={exercise}
      timed={timed}
      stepKg={stepKg}
      initialKg={left[0]?.weightKg ?? warmups.at(-1)?.weightKg ?? 0}
      initialReps={left[0]?.reps ?? 8}
      saving={saving}
      onSave={save}
      onCancel={() => setOwn(false)}
    />
  ) : (
    <button type="button" className="link small warmup-own-link" onClick={() => setOwn(true)}>
      <Icon name="plus" size={16} />
      Eigenen Aufwärmsatz eintragen
    </button>
  )

  if (left.length === 0) {
    const status =
      warmups.length > 0 ? (
        <>
          <strong>Aufgewärmt.</strong> Jetzt {workKg > 0 ? `mit ${workKg.toLocaleString('de-DE')} kg ` : ''}loslegen.
        </>
      ) : heat !== 'kalt' && known && !timed ? (
        <>
          <strong>
            {main}: schon {heat}
          </strong>{' '}
          durch {names}. Direkt loslegen.
        </>
      ) : null
    return (
      <div className="warmup-none">
        {status && (
          <p className="warmup-ok">
            <Icon name="flame" size={18} />
            <span>{status}</span>
          </p>
        )}
        {ownSet}
      </div>
    )
  }

  return (
    <div className="warmup-box">
      <button type="button" className="warmup-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="flame" size={20} />
        <span>
          Warmmachen
          <span className="muted small">
            {left.length} {left.length === 1 ? 'Satz' : 'Sätze'} · ca. {left.length} min
          </span>
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {open && (
        <>
          <p className="muted small">
            {heat === 'kalt' ? `${main}: heute noch nicht aufgewärmt.` : `${main}: schon ${heat} durch ${names}, darum kürzer.`}
          </p>
          <ol className="sets" aria-label="Empfohlene Aufwärmsätze">
            {left.map((s, i) => {
              const no = sets.indexOf(s) + 1
              return (
                <li key={no}>
                  <span className="set-no">A{no}</span>
                  <span className="set-val">{formatSet(s)}</span>
                  {i === 0 && (
                    <button
                      className="tick-button"
                      aria-label={`Aufwärmsatz ${no} mit ${formatSet(s)} abhaken`}
                      disabled={saving}
                      onClick={() => void save(s)}
                    >
                      <Icon name="check" size={20} />
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
          {ownSet}
        </>
      )}
    </div>
  )
}

function OwnWarmup(props: {
  exercise: Exercise
  timed: boolean
  stepKg: number
  initialKg: number
  initialReps: number
  saving: boolean
  onSave: (s: { weightKg: number; reps: number; seconds?: number }) => Promise<void>
  onCancel: () => void
}) {
  const [kg, setKg] = useState(props.initialKg)
  const [reps, setReps] = useState(props.initialReps)
  const [seconds, setSeconds] = useState(15)
  return (
    <form
      className="warmup-own"
      aria-label="Eigener Aufwärmsatz"
      onSubmit={(e) => {
        e.preventDefault()
        void props.onSave(props.timed ? { weightKg: kg, reps: 0, seconds } : { weightKg: kg, reps })
      }}
    >
      <p className="small">
        <strong>Eigener Aufwärmsatz</strong>
      </p>
      <div className="entry">
        <Stepper label={props.exercise.equipment === 'Körpergewicht' ? 'Zusatz kg' : 'Gewicht'} unit="kg" value={kg} step={props.stepKg} onChange={setKg} />
        {props.timed ? (
          <Stepper label="Sekunden" value={seconds} step={5} min={1} onChange={setSeconds} />
        ) : (
          <Stepper label="Wdh." value={reps} step={1} min={1} onChange={setReps} />
        )}
      </div>
      <div className="warmup-own-actions">
        <button type="button" className="secondary" onClick={props.onCancel}>
          Abbrechen
        </button>
        <button type="submit" disabled={props.saving}>
          Speichern
        </button>
      </div>
    </form>
  )
}
