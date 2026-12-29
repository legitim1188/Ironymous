import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addExerciseToSession, addPastSet, draftPastSession, getLastSetsForExercise, getPlanDays, listPlans } from '../db/repo'
import type { Exercise, Session, SetEntry } from '../db/types'
import { toDateKey } from '../lib/body'
import { is37, repsAt } from '../lib/method37'
import { isTimed, secondsRange } from '../lib/timed'
import { useToday } from '../lib/useToday'
import ExercisePicker from './ExercisePicker'
import Icon from './Icon'

/** Formular für ein vergessenes Training. Gespeichert wird erst mit dem ersten Satz. */
export function PastSessionForm({ onDraft, onCancel }: { onDraft: (s: Session) => void; onCancel: () => void }) {
  const today = useToday()
  const [date, setDate] = useState(() => toDateKey(Date.now() - 86_400_000))
  const [time, setTime] = useState('18:00')
  const [minutes, setMinutes] = useState('60')
  const [dayId, setDayId] = useState('')
  const [error, setError] = useState('')
  const days = useLiveQuery(async () => {
    const plans = await listPlans()
    return (await Promise.all(plans.map(async (p) => (await getPlanDays(p.id)).map((d) => ({ id: d.id, label: `${p.name} · ${d.name}` }))))).flat()
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const min = parseInt(minutes, 10)
    const startedAt = new Date(`${date}T${time}`).getTime()
    if (!Number.isFinite(startedAt)) return setError('Wähle Datum und Uhrzeit.')
    if (!(min >= 1 && min <= 480)) return setError('Die Dauer muss zwischen 1 und 480 Minuten liegen.')
    if (startedAt + min * 60_000 > Date.now()) return setError('Das Training muss in der Vergangenheit liegen.')
    onDraft(await draftPastSession({ startedAt, minutes: min, planDayId: dayId || undefined }))
  }

  return (
    <form className="card body-form" onSubmit={submit} noValidate>
      <label className="field">
        <span className="field-label">Datum</span>
        <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Beginn</span>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Dauer (min)</span>
        <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </label>
      <label className="field past-day">
        <span className="field-label">Training</span>
        <select value={dayId} onChange={(e) => setDayId(e.target.value)}>
          <option value="">Freies Training</option>
          {days?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">Weiter zu den Sätzen</button>
      <button type="button" className="secondary" onClick={onCancel}>
        Abbrechen
      </button>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/** Fügt einen Satz hinzu, vorbelegt mit dem vorigen Satz, dem letzten Training oder dem Soll. Danach direkt in der Zeile änderbar. */
export function AddPastSetButton({ session, exercise, sets }: { session: Session; exercise: Exercise; sets: SetEntry[] }) {
  const [busy, setBusy] = useState(false)
  async function add() {
    if (busy) return
    setBusy(true)
    try {
      const target = session.targets?.find((t) => t.exerciseId === exercise.id)
      const working = sets.filter((s) => !s.warmup)
      const ref = working.at(-1) ?? (await getLastSetsForExercise(exercise.id, session.id)).find((s) => !s.warmup)
      const weightKg = ref?.weightKg ?? target?.targetWeightKg ?? 0
      if (isTimed(exercise)) {
        await addPastSet(session, { exerciseId: exercise.id, weightKg, reps: 0, seconds: ref?.seconds ?? secondsRange(target).min })
      } else if (is37(target)) {
        await addPastSet(session, { exerciseId: exercise.id, weightKg, reps: repsAt(working.length), scheme: '3-7' })
      } else {
        await addPastSet(session, { exerciseId: exercise.id, weightKg, reps: ref?.reps || target?.repMin || 8 })
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <button className="secondary add-past" aria-label={`Satz zu ${exercise.name} hinzufügen`} disabled={busy} onClick={add}>
      <Icon name="plus" size={18} /> Satz
    </button>
  )
}

/** Übung zu einem abgeschlossenen Training oder einem Entwurf hinzufügen. */
export function AddPastExercise({ session, exclude, onDraft }: { session: Session; exclude: string[]; onDraft?: (s: Session) => void }) {
  const [picking, setPicking] = useState(false)
  return (
    <>
      <button className="secondary" onClick={() => setPicking(true)}>
        <Icon name="plus" size={18} /> Übung
      </button>
      {picking && (
        <ExercisePicker
          exclude={exclude}
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            setPicking(false)
            if (await db.sessions.get(session.id)) await addExerciseToSession(session.id, id)
            else onDraft?.({ ...session, exerciseIds: [...session.exerciseIds, id] })
          }}
        />
      )}
    </>
  )
}
