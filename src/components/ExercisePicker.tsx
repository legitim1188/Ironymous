import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'

interface Props {
  onPick: (exerciseId: string) => void
  onClose: () => void
  exclude?: string[]
}

/** Übung aus dem Katalog suchen und auswählen. */
export default function ExercisePicker({ onPick, onClose, exclude = [] }: Props) {
  const [query, setQuery] = useState('')
  const exercises = useLiveQuery(() => db.exercises.where('deleted').equals(0).sortBy('name'))
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (exercises ?? []).filter(
      (e) => !exclude.includes(e.id) && (!q || e.name.toLowerCase().includes(q) || e.muscleGroup.toLowerCase().includes(q)),
    )
  }, [exercises, query, exclude])

  return (
    <div className="sheet" role="dialog" aria-label="Übung wählen">
      <div className="sheet-head">
        <input autoFocus placeholder="Übung suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="secondary" onClick={onClose}>
          Schließen
        </button>
      </div>
      <ul className="list pick-list">
        {filtered.map((e) => (
          <li key={e.id}>
            <button className="pick" onClick={() => onPick(e.id)}>
              <span>{e.name}</span>
              <span className="muted">
                {e.muscleGroup} · {e.equipment}
              </span>
            </button>
          </li>
        ))}
        {filtered.length === 0 && <li className="muted">Keine Übung gefunden.</li>}
      </ul>
    </div>
  )
}
