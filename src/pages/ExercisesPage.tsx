import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, newId } from '../db/db'
import type { Equipment, Exercise, MuscleGroup } from '../db/types'
import { isHoldName, isTimed } from '../lib/timed'
import Icon from '../components/Icon'
import { showToast } from '../ui/overlay'

const GROUPS: MuscleGroup[] = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Beine', 'Gesäß', 'Waden', 'Bauch']
const EQUIPMENT: Equipment[] = ['Langhantel', 'Kurzhantel', 'Maschine', 'Kabelzug', 'Körpergewicht', 'Sonstiges']

export default function ExercisesPage() {
  const exercises = useLiveQuery(() => db.exercises.where('deleted').equals(0).sortBy('name'))
  const [name, setName] = useState('')
  const [group, setGroup] = useState<MuscleGroup>('Brust')
  const [equipment, setEquipment] = useState<Equipment>('Langhantel')
  // Bei Halteübungen wie „Side Plank“ vorausgewählt, bis der Schalter selbst bedient wird
  const [timedChoice, setTimed] = useState<boolean | null>(null)
  const timed = timedChoice ?? isHoldName(name)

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
      timed: timed ? 1 : 0,
      deleted: 0,
      updatedAt: Date.now(),
    })
    setName('')
    setTimed(null)
  }

  async function toggleTimed(e: Exercise) {
    const next = isTimed(e) ? 0 : 1
    await db.exercises.update(e.id, { timed: next, updatedAt: Date.now() })
    showToast(`${e.name}: ${next ? 'auf Zeit' : 'mit Wiederholungen'}`)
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
        <label className="switch compact">
          <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />
          <span>Auf Zeit</span>
        </label>
        <button type="submit">Hinzufügen</button>
      </form>
      <p className="muted small">Tippe bei einer Übung auf „Wdh.“ oder „Zeit“, um zwischen Wiederholungen und Haltezeit zu wechseln.</p>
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
                  <button
                    className={isTimed(e) ? 'mode-toggle timed' : 'mode-toggle'}
                    aria-pressed={isTimed(e)}
                    aria-label={`${e.name} auf Zeit`}
                    onClick={() => void toggleTimed(e)}
                  >
                    {isTimed(e) ? 'Zeit' : 'Wdh.'}
                  </button>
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
