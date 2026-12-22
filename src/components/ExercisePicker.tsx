import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { recentExerciseIds } from '../db/repo'
import type { Equipment, Exercise, MuscleGroup } from '../db/types'
import { isTimed } from '../lib/timed'
import Icon from './Icon'

interface Props {
  onPick: (exerciseId: string) => void
  onClose: () => void
  exclude?: string[]
  title?: string
  /** Vorausgewählter Filter, z. B. beim Tauschen einer Übung */
  initialGroup?: MuscleGroup
}

const GROUPS: MuscleGroup[] = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Gesäß', 'Waden', 'Bauch']
const EQUIPMENT: Equipment[] = ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Sonstiges']

/** Übung aus dem Katalog suchen und auswählen: zuletzt genutzte oben, Filter nach Muskelgruppe und Gerät. */
export default function ExercisePicker({ onPick, onClose, exclude = [], title = 'Übung wählen', initialGroup }: Props) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<MuscleGroup | null>(initialGroup ?? null)
  const [equipment, setEquipment] = useState<Equipment | null>(null)
  const exercises = useLiveQuery(() => db.exercises.where('deleted').equals(0).sortBy('name'))
  const recentIds = useLiveQuery(() => recentExerciseIds(6)) ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (exercises ?? []).filter(
      (e) =>
        !exclude.includes(e.id) &&
        (!group || e.muscleGroup === group) &&
        (!equipment || e.equipment === equipment) &&
        (!q || e.name.toLowerCase().includes(q) || e.muscleGroup.toLowerCase().includes(q)),
    )
  }, [exercises, query, exclude, group, equipment])
  const filtering = Boolean(query.trim() || group || equipment)
  const recent = filtering ? [] : recentIds.map((id) => filtered.find((e) => e.id === id)).filter((e): e is Exercise => !!e)
  const rest = filtered.filter((e) => !recent.includes(e))

  const row = (e: Exercise) => (
    <li key={e.id}>
      <button className="pick" onClick={() => onPick(e.id)}>
        <span>{e.name}</span>
        <span className="muted">
          {e.muscleGroup} · {e.equipment}
          {isTimed(e) ? ' · auf Zeit' : ''}
        </span>
      </button>
    </li>
  )

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-head">
        <input
          autoFocus
          type="search"
          aria-label="Übung suchen"
          placeholder={title === 'Übung wählen' ? 'Übung suchen' : title}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="icon-button" aria-label="Schließen" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="filter-row" role="group" aria-label="Muskelgruppe">
        {GROUPS.map((g) => (
          <button key={g} aria-pressed={group === g} className={group === g ? 'chip active' : 'chip'} onClick={() => setGroup(group === g ? null : g)}>
            {g}
          </button>
        ))}
      </div>
      <div className="filter-row" role="group" aria-label="Gerät">
        {EQUIPMENT.map((g) => (
          <button
            key={g}
            aria-pressed={equipment === g}
            className={equipment === g ? 'chip active' : 'chip'}
            onClick={() => setEquipment(equipment === g ? null : g)}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="pick-list">
        {recent.length > 0 && (
          <>
            <h2>Zuletzt genutzt</h2>
            <ul className="list">{recent.map(row)}</ul>
            <h2>Alle Übungen</h2>
          </>
        )}
        <ul className="list">
          {rest.map(row)}
          {filtered.length === 0 && <li className="muted">Keine Übung gefunden. Eigene Übungen legst du unter „Übungen“ an.</li>}
        </ul>
      </div>
    </div>
  )
}
