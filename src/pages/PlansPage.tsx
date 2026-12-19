import { useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  addPlanDay,
  addPlanExercise,
  createPlan,
  deletePlan,
  deletePlanDay,
  deletePlanExercise,
  duplicatePlan,
  getPlanDays,
  getPlanExercises,
  listPlans,
  reorderPlanDays,
  reorderPlanExercises,
  restorePlanItem,
  updatePlanExercise,
} from '../db/repo'
import type { PlanDay, PlanExercise } from '../db/types'
import ExercisePicker from '../components/ExercisePicker'
import Icon from '../components/Icon'
import { confirmDialog, showToast } from '../ui/overlay'
import { EmptyState, Skeleton } from '../ui/Skeleton'
import CoachButton from '../coach/CoachButton'
import { dayTopic, planTopic } from '../coach/topics'

const move = <T,>(list: T[], from: number, to: number): T[] => {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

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

  if (!plans) return <Skeleton rows={2} />

  return (
    <section>
      <h1>Trainingspläne</h1>
      <form className="row-form" onSubmit={add}>
        <input
          aria-label="Name des neuen Plans"
          placeholder="Neuer Plan, z. B. Push/Pull/Beine"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit">Anlegen</button>
      </form>
      {plans.length === 0 && (
        <EmptyState icon="plans" title="Noch keine Pläne">
          So geht es: Gib oben einen Namen ein, lege dann Trainingstage an (z. B. Push, Pull, Beine) und füge jedem Tag
          Übungen mit Sätzen und Wiederholungen hinzu.
        </EmptyState>
      )}
      {plans.map((plan) => (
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
            <CoachButton small label="" topic={() => planTopic(plan.id, plan.name)} />
            <button
              className="icon-button neutral"
              aria-label={`Plan ${plan.name} duplizieren`}
              title="Duplizieren"
              onClick={async () => {
                const copy = await duplicatePlan(plan.id)
                if (copy) {
                  setOpenId(copy.id)
                  showToast(`„${copy.name}“ angelegt`)
                }
              }}
            >
              <Icon name="copy" size={18} />
            </button>
            <button
              className="icon-button"
              aria-label={`Plan ${plan.name} löschen`}
              title="Löschen"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: `Plan „${plan.name}“ löschen?`,
                  message: 'Deine bisherigen Trainings bleiben im Verlauf erhalten.',
                  confirmLabel: 'Löschen',
                  danger: true,
                })
                if (!ok) return
                await deletePlan(plan.id)
                showToast('Plan gelöscht', { label: 'Rückgängig', run: () => void restorePlanItem('plans', plan.id) })
              }}
            >
              <Icon name="trash" size={18} />
            </button>
          </header>
          {openId === plan.id && <PlanEditor planId={plan.id} planName={plan.name} />}
        </article>
      ))}
    </section>
  )
}

/** Sortierbare Liste: Ziehen am Griff (Laptop) oder Pfeile hoch/runter (iPhone, Tastatur). */
function Sortable<T extends { id: string }>(props: {
  items: T[]
  label: (item: T) => string
  onReorder: (ids: string[]) => void
  className?: string
  children: (item: T, controls: ReactNode) => ReactNode
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const ids = props.items.map((i) => i.id)
  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= ids.length || from === to) return
    props.onReorder(move(ids, from, to))
  }
  return (
    <ul className={`list sortable ${props.className ?? ''}`}>
      {props.items.map((item, i) => {
        const controls = (
          <span className="sort-controls">
            <span className="grip" aria-hidden="true" title="Ziehen zum Sortieren">
              <Icon name="grip" size={18} />
            </span>
            <button className="icon-button neutral" aria-label={`${props.label(item)} nach oben`} disabled={i === 0} onClick={() => reorder(i, i - 1)}>
              <Icon name="up" size={18} />
            </button>
            <button
              className="icon-button neutral"
              aria-label={`${props.label(item)} nach unten`}
              disabled={i === props.items.length - 1}
              onClick={() => reorder(i, i + 1)}
            >
              <Icon name="down" size={18} />
            </button>
          </span>
        )
        return (
          <li
            key={item.id}
            draggable
            className={`${dragIndex === i ? 'dragging' : ''} ${overIndex === i && dragIndex !== i ? 'drag-over' : ''}`}
            onDragStart={(e: DragEvent) => {
              setDragIndex(i)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setOverIndex(i)
            }}
            onDragEnd={() => {
              setDragIndex(null)
              setOverIndex(null)
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragIndex !== null) reorder(dragIndex, i)
              setDragIndex(null)
              setOverIndex(null)
            }}
          >
            {props.children(item, controls)}
          </li>
        )
      })}
    </ul>
  )
}

function PlanEditor({ planId, planName }: { planId: string; planName: string }) {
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
      {days && days.length > 0 && (
        <Sortable items={days} label={(d) => `Tag ${d.name}`} onReorder={(ids) => void reorderPlanDays(ids)} className="days">
          {(d, controls) => <DayEditor day={d} planName={planName} controls={controls} />}
        </Sortable>
      )}
      <form className="row-form add-day" onSubmit={add}>
        <input
          aria-label="Name des neuen Trainingstags"
          placeholder="Trainingstag, z. B. Push"
          value={dayName}
          onChange={(e) => setDayName(e.target.value)}
        />
        <button type="submit" className="secondary">
          Tag hinzufügen
        </button>
      </form>
    </div>
  )
}

function DayEditor({ day, planName, controls }: { day: PlanDay; planName: string; controls: ReactNode }) {
  const items = useLiveQuery(() => getPlanExercises(day.id), [day.id])
  const names = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return new Map(all.map((e) => [e.id, e.name]))
  })
  const [picking, setPicking] = useState(false)

  return (
    <div className="day">
      <div className="card-head">
        {controls}
        <h4>{day.name}</h4>
        <CoachButton small label="" topic={() => dayTopic(day.planId, planName, day.id, day.name)} />
        <button
          className="icon-button"
          aria-label={`Tag ${day.name} löschen`}
          onClick={async () => {
            const ok = await confirmDialog({ title: `Tag „${day.name}“ löschen?`, confirmLabel: 'Löschen', danger: true })
            if (!ok) return
            await deletePlanDay(day.id)
            showToast('Tag gelöscht', { label: 'Rückgängig', run: () => void restorePlanItem('planDays', day.id) })
          }}
        >
          <Icon name="trash" size={18} />
        </button>
      </div>
      {items && items.length > 0 ? (
        <Sortable
          items={items}
          label={(pe) => names?.get(pe.exerciseId) ?? 'Übung'}
          onReorder={(ids) => void reorderPlanExercises(ids)}
        >
          {(pe, c) => <PlanExerciseRow pe={pe} name={names?.get(pe.exerciseId) ?? '…'} controls={c} />}
        </Sortable>
      ) : (
        <p className="muted small">Noch keine Übungen an diesem Tag.</p>
      )}
      <button className="secondary" onClick={() => setPicking(true)}>
        <Icon name="plus" size={18} /> Übung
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

function PlanExerciseRow({ pe, name, controls }: { pe: PlanExercise; name: string; controls: ReactNode }) {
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
  const [weight, setWeight] = useState(pe.targetWeightKg !== undefined ? String(pe.targetWeightKg).replace('.', ',') : '')
  return (
    <div className="plan-row">
      {controls}
      <span className="plan-row-name">{name}</span>
      <span className="plan-row-fields">
        {num('sets', 'Sätze')}
        {num('repMin', 'Wdh. von')}
        {num('repMax', 'bis')}
        <label className="num-field">
          <span className="muted small">Ziel kg</span>
          <input
            inputMode="decimal"
            style={{ width: '4.5rem' }}
            placeholder="–"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            onBlur={() => {
              const v = parseFloat(weight.replace(',', '.'))
              void updatePlanExercise(pe.id, { targetWeightKg: Number.isFinite(v) && v >= 0 ? v : undefined })
            }}
          />
        </label>
        {num('restSeconds', 'Pause s', '4.5rem')}
      </span>
      <button
        className="icon-button"
        aria-label={`${name} entfernen`}
        onClick={() => {
          void deletePlanExercise(pe.id)
          showToast(`${name} entfernt`, { label: 'Rückgängig', run: () => void restorePlanItem('planExercises', pe.id) })
        }}
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  )
}
