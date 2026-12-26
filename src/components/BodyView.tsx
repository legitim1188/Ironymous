import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { BODY_FAT_RANGE, listMeasurements, saveMeasurement, setMeasurementDeleted, WEIGHT_RANGE } from '../db/repo'
import type { Measurement } from '../db/types'
import { dateKeyToMs, parseDecimal, RANGES } from '../lib/body'
import { useToday } from '../lib/useToday'
import { showToast } from '../ui/overlay'
import { Skeleton } from '../ui/Skeleton'
import BodyCharts from './BodyCharts'
import Icon from './Icon'

const fmtDate = (key: string) =>
  new Date(dateKeyToMs(key)).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })
const text = (n?: number) => (n === undefined ? '' : String(n).replace('.', ','))
const LIST_LIMIT = 10

/** Gewicht und Körperfett eintragen und im Verlauf neben dem Training sehen. */
export default function BodyView() {
  const [weeks, setWeeks] = useState<number>(13)
  const [showAll, setShowAll] = useState(false)
  const data = useLiveQuery(async () => ({
    measurements: await listMeasurements(),
    sessions: (await db.sessions.toArray()).filter((s) => !s.deleted && s.endedAt),
    sets: (await db.sets.toArray()).filter((s) => !s.deleted),
    exercises: (await db.exercises.toArray()).filter((e) => !e.deleted),
  }))
  const today = useToday()
  /** Zum Bearbeiten angetippter Eintrag, sonst steht das Formular auf heute */
  const [editing, setEditing] = useState<{ date?: string; n: number }>({ n: 0 })
  const formDate = editing.date ?? today
  if (!data) return <Skeleton rows={3} title={false} />

  const newest = [...data.measurements].reverse()
  return (
    <div className="dashboard">
      <BodyForm key={`${formDate}-${editing.n}`} initialDate={formDate} today={today} measurements={data.measurements} />

      {newest.length === 0 ? (
        <p className="muted">Nach deinem ersten Eintrag siehst du hier den Verlauf zusammen mit deinem Training.</p>
      ) : (
        <>
          <div className="segmented body-range" role="radiogroup" aria-label="Zeitraum">
            {RANGES.map((r) => (
              <button
                key={r.weeks}
                role="radio"
                aria-checked={weeks === r.weeks}
                className={weeks === r.weeks ? 'chip active' : 'chip'}
                onClick={() => setWeeks(r.weeks)}
              >
                {r.label}
              </button>
            ))}
          </div>
          <BodyCharts {...data} weeks={weeks} />

          <h2>Einträge</h2>
          <div className="group">
            <ul className="list">
              {(showAll ? newest : newest.slice(0, LIST_LIMIT)).map((m) => (
                <li key={m.id}>
                  <button
                    className="body-entry"
                    aria-label={`Eintrag vom ${fmtDate(m.date)} bearbeiten`}
                    onClick={() => {
                      setEditing((e) => ({ date: m.date, n: e.n + 1 }))
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                    }}
                  >
                    <span className="muted small">{fmtDate(m.date)}</span>
                    <strong>
                      {[m.weightKg !== undefined && `${text(m.weightKg)} kg`, m.bodyFatPct !== undefined && `${text(m.bodyFatPct)} % Fett`]
                        .filter(Boolean)
                        .join(' · ')}
                    </strong>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Eintrag vom ${fmtDate(m.date)} löschen`}
                    onClick={() => {
                      void setMeasurementDeleted(m.id, 1)
                      showToast('Eintrag gelöscht', { label: 'Rückgängig', run: () => void setMeasurementDeleted(m.id, 0) })
                    }}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {newest.length > LIST_LIMIT && !showAll && (
            <button className="link" onClick={() => setShowAll(true)}>
              Alle {newest.length} Einträge anzeigen
            </button>
          )}
        </>
      )}
    </div>
  )
}

function BodyForm({ initialDate, today, measurements }: { initialDate: string; today: string; measurements: Measurement[] }) {
  const entryOf = (d: string) => measurements.find((m) => m.date === d)
  const [date, setDate] = useState(initialDate)
  /** Werte, die beim Laden des Tages im Formular standen. Gespeichert wird nur, was davon abweicht. */
  const [loaded, setLoaded] = useState(() => fields(entryOf(initialDate)))
  const [weight, setWeight] = useState(loaded.weight)
  const [fat, setFat] = useState(loaded.fat)
  const [error, setError] = useState('')
  const existing = entryOf(date)

  const pickDate = (d: string) => {
    setDate(d)
    setError('')
    const next = fields(entryOf(d))
    // Schon Getipptes behalten, wenn nur das Datum nachträglich korrigiert wird
    if (weight === loaded.weight) setWeight(next.weight)
    if (fat === loaded.fat) setFat(next.fat)
    setLoaded(next)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const weightKg = parseDecimal(weight)
    const bodyFatPct = parseDecimal(fat)
    const bad = (v: number | undefined, r: { min: number; max: number }) => v !== undefined && !(v >= r.min && v <= r.max)
    if (!date || date > today) return setError('Wähle ein Datum bis heute.')
    if (bad(weightKg, WEIGHT_RANGE)) return setError(`Gewicht bitte zwischen ${WEIGHT_RANGE.min} und ${WEIGHT_RANGE.max} kg.`)
    if (bad(bodyFatPct, BODY_FAT_RANGE)) return setError(`Körperfett bitte zwischen ${BODY_FAT_RANGE.min} und ${BODY_FAT_RANGE.max} %.`)
    if (weightKg === undefined && bodyFatPct === undefined) return setError('Trag Gewicht oder Körperfett ein.')
    try {
      const saved = await saveMeasurement(date, {
        ...(weight !== loaded.weight ? { weightKg } : {}),
        ...(fat !== loaded.fat ? { bodyFatPct } : {}),
      })
      const next = fields(saved)
      setLoaded(next)
      setWeight(next.weight)
      setFat(next.fat)
      setError('')
      showToast('Gespeichert')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern hat nicht geklappt.')
    }
  }

  return (
    <form className="card body-form" onSubmit={submit} noValidate>
      <label className="field">
        <span className="field-label">Datum</span>
        <input type="date" value={date} max={today} onChange={(e) => pickDate(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Gewicht (kg)</span>
        <input inputMode="decimal" autoComplete="off" placeholder="z. B. 82,4" value={weight} onChange={(e) => setWeight(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Körperfett (%)</span>
        <input inputMode="decimal" autoComplete="off" placeholder="z. B. 18,5" value={fat} onChange={(e) => setFat(e.target.value)} />
      </label>
      <button type="submit">{existing ? 'Ändern' : 'Eintragen'}</button>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

const fields = (m?: Measurement) => ({ weight: text(m?.weightKg), fat: text(m?.bodyFatPct) })
