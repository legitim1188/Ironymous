import { useState } from 'react'
import { updateSet } from '../db/repo'
import type { SetEntry } from '../db/types'
import ReserveChips from './ReserveChips'
import Stepper from './Stepper'

interface Props {
  set: SetEntry
  /** z. B. „Satz 2“ oder „Aufwärmsatz“ */
  title: string
  weightLabel: string
  stepKg: number
  /** RIR abfragen: nicht bei Aufwärmsätzen, Übungen auf Zeit und innerhalb einer 3/7-Serie */
  withReserve: boolean
  onSaved: (value: { weightKg: number; amount: number }) => void
  onClose: () => void
}

/** Einen gespeicherten Satz im laufenden Training korrigieren. */
export default function EditSet({ set, title, weightLabel, stepKg, withReserve, onSaved, onClose }: Props) {
  const timed = set.seconds !== undefined
  const [kg, setKg] = useState(set.weightKg)
  const [amount, setAmount] = useState(set.seconds ?? set.reps)
  const [rir, setRir] = useState(set.rir)
  const value = Math.round(amount)
  return (
    <form
      className="warmup-own edit-set"
      aria-label={`${title} ändern`}
      onSubmit={async (e) => {
        e.preventDefault()
        if (value <= 0) return
        await updateSet(set.id, { weightKg: kg, ...(timed ? { seconds: value } : { reps: value }), ...(withReserve ? { rir } : {}) })
        onSaved({ weightKg: kg, amount: value })
        onClose()
      }}
    >
      <p className="small">
        <strong>{title} ändern</strong>
      </p>
      <div className="entry">
        <Stepper label={weightLabel} unit="kg" value={kg} step={stepKg} onChange={setKg} />
        <Stepper label={timed ? 'Sekunden' : 'Wdh.'} value={amount} step={timed ? 5 : 1} min={1} onChange={setAmount} />
      </div>
      {withReserve && <ReserveChips value={rir} onChange={setRir} />}
      <div className="warmup-own-actions">
        <button type="button" className="secondary" onClick={onClose}>
          Abbrechen
        </button>
        <button type="submit" disabled={value <= 0}>
          Übernehmen
        </button>
      </div>
    </form>
  )
}
