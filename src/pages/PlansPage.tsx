import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  addPlanDay,
  addPlanExercise,
  createPlan,
  deletePlan,
  deletePlanDay,
  deletePlanExercise,
  getPlanDays,
  getPlanExercises,
  listPlans,
  updatePlanExercise,
} from '../db/repo'
import type { PlanDay, PlanExercise } from '../db/types'
import ExercisePicker from '../components/ExercisePicker'
import Icon from '../components/Icon'

export default function PlansPage() {
  const plans = useLiveQuery(() => listPlans())
  const [name, setName] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)

  async function add(ev: FormEvent) {
    ev.preventDefault()
    if (!name.trim()) return
    const plan = await createPlan(name)
    setName('')
    setOpenId(plan.id)
  }

  return (
    <section>
      <h1>Trainingspläne</h1>
      <form className="row-form" onSubmit={add}>
        <input placeholder="Neuer Plan, z. B. Push/Pull/Beine" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Anlegen</button>
      </form>
      {plans?.length === 0 && <p className="muted">Noch keine Pläne.</p>}
      {plans?.map((plan) => (
        <article key={plan.id} className="card">
          <header className="card-head">
            <button
              className="plan-title"
              aria-expanded={openId === plan.id}
              onClick={() => setOpenId(openId === plan.id ? null : plan.id)}
            >
              <Icon name="chevron" size={20} />
              <h3>{plan.name}</h3>
            </button>
            <button
              className="icon-button"
              aria-label={`Plan ${plan.name} löschen`}
              onClick={() => window.confirm(`Plan „${plan.name}“ löschen?`) && deletePlan(plan.id)}
            >
              <Icon name="trash" size={18} />
            </button>
          </header>
          {openId === plan.id && <PlanEditor planId={plan.id} />}
        </article>
      ))}
    </section>
  )
}

function PlanEditor({ planId }: { planId: string }) {
  const days = useLiveQuery(() => getPlanDays(planId), [planId])
  const [dayName, setDayName] = useState('')

  async function add(ev: FormEvent) {
    ev.preventDefault()
    if (!dayName.trim()) return
    await addPlanDay(planId, dayName)
    setDayName('')
  }

  return (
    <div>
      {days?.map((d) => <DayEditor key={d.id} day={d} />)}
      <form className="row-form" onSubmit={add}>
        <input placeholder="Trainingstag, z. B. Push" value={dayName} onChange={(e) => setDayName(e.target.value)} />
        <button type="submit" className="secondary">
          Tag hinzufügen
        </button>
      </form>
    </div>
  )
}

function DayEditor({ day }: { day: PlanDay }) {
  const items = useLiveQuery(() => getPlanExercises(day.id), [day.id])
  const names = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return new Map(all.map((e) => [e.id, e.name]))
  })
  const [picking, setPicking] = useState(false)

  return (
    <div className="day">
      <div className="card-head">
        <h4>{day.name}</h4>
        <button className="link" onClick={() => window.confirm(`Tag „${day.name}“ löschen?`) && deletePlanDay(day.id)}>
          Tag löschen
        </button>
      </div>
      <ul className="list">
        {items?.map((pe) => (
          <PlanExerciseRow key={pe.id} pe={pe} name={names?.get(pe.exerciseId) ?? '…'} />
        ))}
      </ul>
      <button className="secondary" onClick={() => setPicking(true)}>
        + Übung
      </button>
      {picking && (
        <ExercisePicker
          exclude={items?.map((i) => i.exerciseId)}
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            await addPlanExercise({ planDayId: day.id, exerciseId: id })
            setPicking(false)
          }}
        />
      )}
    </div>
  )
}

function PlanExerciseRow({ pe, name }: { pe: PlanExercise; name: string }) {
  const num = (field: 'sets' | 'repMin' | 'repMax' | 'restSeconds', label: string, width = '3.5rem') => (
    <label className="num-field">
      <span className="muted small">{label}</span>
      <input
        inputMode="numeric"
        style={{ width }}
        value={pe[field]}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10)
          if (Number.isFinite(v) && v > 0) updatePlanExercise(pe.id, { [field]: v })
        }}
      />
    </label>
  )
  return (
    <li className="plan-row">
      <span>{name}</span>
      {num('sets', 'Sätze')}
      {num('repMin', 'Wdh. von')}
      {num('repMax', 'bis')}
      {num('restSeconds', 'Pause s', '4.5rem')}
      <button className="icon-button" aria-label={`${name} entfernen`} onClick={() => deletePlanExercise(pe.id)}>
        <Icon name="x" size={18} />
      </button>
    </li>
  )
}
