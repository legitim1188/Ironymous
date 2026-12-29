import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addSet, getSessionSets } from '../db/repo'
import type { Exercise, ExerciseTarget } from '../db/types'
import { tick } from '../lib/feedback'
import { useSettings } from '../lib/settings'
import { formatSet } from '../lib/timed'
import { warmupFor } from '../lib/warmup'
import Icon from './Icon'

const list = new Intl.ListFormat('de-DE', { type: 'conjunction' })

interface Props {
  sessionId: string
  exercise: Exercise
  target?: ExerciseTarget
  /** Gewicht des ersten Arbeitssatzes */
  workKg: number
  stepKg: number
}

/** „Warmmachen“ vor dem ersten Arbeitssatz: Aufwärmsätze zum Abhaken oder der Hinweis, dass der Muskel schon warm ist. */
export default function WarmupBox({ sessionId, exercise, target, workKg, stepKg }: Props) {
  const { barKg } = useSettings()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const data = useLiveQuery(
    async () => ({ sets: await getSessionSets(sessionId), exercises: await db.exercises.toArray() }),
    [sessionId],
  )
  if (!data) return null

  const { main, heat, by, sets } = warmupFor({
    exercise,
    target,
    workKg,
    sessionSets: data.sets,
    exercises: data.exercises,
    stepKg,
    barKg,
  })
  const done = data.sets.filter((s) => s.exerciseId === exercise.id && s.warmup).length
  const names = list.format(by)

  if (sets.length === 0) {
    // Ohne bekanntes Gewicht lässt sich nichts empfehlen, der Coach rät dann schon zum leichten Start
    if (heat === 'kalt' || (workKg === 0 && exercise.equipment !== 'Körpergewicht')) return null
    return (
      <p className="warmup-ok">
        <Icon name="flame" size={18} />
        <span>
          <strong>
            {main}: schon {heat}
          </strong>{' '}
          durch {names}. Direkt loslegen.
        </span>
      </p>
    )
  }

  if (done >= sets.length) {
    return (
      <p className="warmup-ok">
        <Icon name="flame" size={18} />
        <span>
          <strong>Aufgewärmt.</strong> Jetzt mit {workKg.toLocaleString('de-DE')} kg loslegen.
        </span>
      </p>
    )
  }

  async function save(s: { weightKg: number; reps: number }) {
    if (saving) return
    setSaving(true)
    try {
      await addSet({ sessionId, exerciseId: exercise.id, ...s, warmup: true })
      tick()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="warmup-box">
      <button type="button" className="warmup-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="flame" size={20} />
        <span>
          Warmmachen
          <span className="muted small">
            {sets.length} {sets.length === 1 ? 'Satz' : 'Sätze'} · ca. {sets.length} min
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
            {sets.map((s, i) =>
              // Erledigte stehen darunter bei den Sätzen, wo sie sich auch löschen lassen
              i < done ? null : (
                <li key={i}>
                  <span className="set-no">A{i + 1}</span>
                  <span className="set-val">{formatSet(s)}</span>
                  {i === done && (
                    <button
                      className="tick-button"
                      aria-label={`Aufwärmsatz ${i + 1} mit ${formatSet(s)} abhaken`}
                      disabled={saving}
                      onClick={() => void save(s)}
                    >
                      <Icon name="check" size={20} />
                    </button>
                  )}
                </li>
              ),
            )}
          </ol>
        </>
      )}
    </div>
  )
}
