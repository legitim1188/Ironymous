import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, newId } from '../db/db'
import type { Equipment, MuscleGroup } from '../db/types'
import Icon from '../components/Icon'
import { showToast } from '../ui/overlay'

const GROUPS: MuscleGroup[] = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Gesäß', 'Waden', 'Bauch']
const EQUIPMENT: Equipment[] = ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Sonstiges']

export default function ExercisesPage() {
  const exercises = useLiveQuery(() => db.exercises.where('deleted').equals(0).sortBy('name'))
  const [name, setName] = useState('')
  const [group, setGroup] = useState<MuscleGroup>('Brust')
  const [equipment, setEquipment] = useState<Equipment>('Langhantel')

  async function add(ev: FormEvent) {
    ev.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    await db.exercises.add({
      id: newId(),
      name: trimmed,
      muscleGroup: group,
      equipment,
      custom: 1,
      deleted: 0,
      updatedAt: Date.now(),
    })
    setName('')
  }

  async function remove(id: string) {
    await db.exercises.update(id, { deleted: 1, updatedAt: Date.now() })
    showToast('Übung entfernt', { label: 'Rückgängig', run: () => void db.exercises.update(id, { deleted: 0, updatedAt: Date.now() }) })
  }

  return (
    <section>
      <h1>Übungen</h1>
      <form className="row-form" onSubmit={add}>
        <input aria-label="Name der Übung" placeholder="Eigene Übung" value={name} onChange={(e) => setName(e.target.value)} />
        <select aria-label="Muskelgruppe" value={group} onChange={(e) => setGroup(e.target.value as MuscleGroup)}>
          {GROUPS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select aria-label="Gerät" value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment)}>
          {EQUIPMENT.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <button type="submit">Hinzufügen</button>
      </form>
      {GROUPS.map((g) => {
        const list = exercises?.filter((e) => e.muscleGroup === g) ?? []
        if (!list.length) return null
        return (
          <div key={g} className="group">
            <h2>{g}</h2>
            <ul className="list">
              {list.map((e) => (
                <li key={e.id}>
                  <span>{e.name}</span>
                  <span className="muted">{e.equipment}</span>
                  {e.custom ? (
                    <button className="icon-button" aria-label={`${e.name} entfernen`} onClick={() => remove(e.id)}>
                      <Icon name="x" size={18} />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
