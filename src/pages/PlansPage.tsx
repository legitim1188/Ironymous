import { useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import {
  applyGoalDefaults,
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
  setPlanScheme,
  setPlanSuperset,
  updatePlan,
  updatePlanExercise,
} from '../db/repo'
import type { Exercise, Plan, PlanDay, PlanExercise, PlanGoal, SetScheme } from '../db/types'
import { blockWeek, GOAL_DEFAULTS, GOAL_HINT, mondayOf } from '../lib/plan'
import { isTimed, secondsRange } from '../lib/timed'
import { supersetPairs } from '../lib/superset'
import { is37, MINI_REST_SECONDS, REPS_37 } from '../lib/method37'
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
              <span className="pill">{plan.goal}</span>
              {!plan.active && <span className="pill">inaktiv</span>}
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
          {openId === plan.id && <PlanEditor plan={plan} />}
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

const GOALS: PlanGoal[] = ['Kraft', 'Muskelaufbau', 'Allgemein']
const BLOCKS = [0, 4, 5, 6, 8]

function PlanSettings({ plan }: { plan: Plan }) {
  const block = blockWeek(plan)
  return (
    <div className="plan-settings">
      <label className="num-field">
        <span className="muted small">Ziel</span>
        <select
          value={plan.goal}
          onChange={async (e) => {
            const goal = e.target.value as PlanGoal
            await updatePlan(plan.id, { goal })
            const d = GOAL_DEFAULTS[goal]
            const ok = await confirmDialog({
              title: `Ziel „${goal}“`,
              message: `Neue Übungen bekommen ab jetzt ${GOAL_HINT[goal]} und als Ziel ${d.rirTarget} Wdh. in Reserve. Sollen auch die Übungen, die schon im Plan stehen, diese Werte bekommen?`,
              confirmLabel: 'Alle anpassen',
              cancelLabel: 'Nur neue',
            })
            if (!ok) return
            const n = await applyGoalDefaults(plan.id)
            showToast(`${n} ${n === 1 ? 'Übung' : 'Übungen'} angepasst`)
          }}
        >
          {GOALS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </label>
      <label className="num-field">
        <span className="muted small">Trainingsblock</span>
        <select
          value={plan.blockWeeks ?? 0}
          onChange={(e) => {
            const weeks = Number(e.target.value)
            void updatePlan(plan.id, { blockWeeks: weeks, blockStartedAt: weeks ? mondayOf(Date.now()) : undefined })
          }}
        >
          {BLOCKS.map((w) => (
            <option key={w} value={w}>
              {w === 0 ? 'Aus' : `${w} Wochen (${w - 1} + 1 leichtere)`}
            </option>
          ))}
        </select>
      </label>
      {block && (
        <span className="small">
          <span className={block.deload ? 'block-week deload' : 'block-week'}>
            Woche {block.week} von {block.of}
            {block.deload ? ' · leichtere Woche' : ''}
          </span>{' '}
          <button className="link" onClick={() => void updatePlan(plan.id, { blockStartedAt: mondayOf(Date.now()) })}>
            Neu starten
          </button>
        </span>
      )}
      <label className="switch compact">
        <input type="checkbox" checked={plan.active === 1} onChange={(e) => void updatePlan(plan.id, { active: e.target.checked ? 1 : 0 })} />
        <span>Aktiv (beim Training und beim Coach)</span>
      </label>
    </div>
  )
}

function PlanEditor({ plan }: { plan: Plan }) {
  const planId = plan.id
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
      <PlanSettings plan={plan} />
      {days && days.length > 0 && (
        <Sortable items={days} label={(d) => `Tag ${d.name}`} onReorder={(ids) => void reorderPlanDays(ids)} className="days">
          {(d, controls) => <DayEditor day={d} planName={plan.name} controls={controls} />}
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
  const exercises = useLiveQuery(async () => {
    const all = await db.exercises.toArray()
    return new Map(all.map((e) => [e.id, e]))
  })
  const [picking, setPicking] = useState(false)
  const paired = new Set(supersetPairs(items ?? []).flat())
  /** Partner im Supersatz, sonst die nächste Übung, wenn sie frei ist */
  const supersetOf = (pe: PlanExercise) => {
    const list = items ?? []
    const partner = paired.has(pe.exerciseId) ? list.find((x) => x.id !== pe.id && x.superset === pe.superset) : undefined
    const next = list[list.findIndex((x) => x.id === pe.id) + 1]
    const free = !partner && !is37(pe) && next && !is37(next) && !paired.has(next.exerciseId) ? next : undefined
    const nameOf = (x?: PlanExercise) => x && exercises?.get(x.exerciseId)?.name
    return { partner: nameOf(partner), candidate: nameOf(free), candidateId: free?.id }
  }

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
          label={(pe) => exercises?.get(pe.exerciseId)?.name ?? 'Übung'}
          onReorder={(ids) => void reorderPlanExercises(ids)}
        >
          {(pe, c) => <PlanExerciseRow pe={pe} exercise={exercises?.get(pe.exerciseId)} superset={supersetOf(pe)} controls={c} />}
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

function PlanExerciseRow({
  pe,
  exercise,
  superset,
  controls,
}: {
  pe: PlanExercise
  exercise?: Exercise
  superset: { partner?: string; candidate?: string; candidateId?: string }
  controls: ReactNode
}) {
  const name = exercise?.name ?? '…'
  const timed = isTimed(exercise)
  const range = secondsRange(pe)
  const num = (
    field: 'sets' | 'repMin' | 'repMax' | 'restSeconds' | 'secMin' | 'secMax',
    label: string,
    width = '3.5rem',
    value = pe[field],
  ) => (
    <label className="num-field">
      <span className="muted small">{label}</span>
      <input
        inputMode="numeric"
        style={{ width }}
        value={value}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10)
          if (Number.isFinite(v) && v > 0) updatePlanExercise(pe.id, { [field]: v })
        }}
      />
    </label>
  )
  const [weight, setWeight] = useState(pe.targetWeightKg !== undefined ? String(pe.targetWeightKg).replace('.', ',') : '')
  const method37 = !timed && is37(pe)
  return (
    <div className="plan-row">
      {controls}
      <span className="plan-row-name">
        {name}
        {timed && (
          <span className="muted small">
            auf Zeit · {range.min === range.max ? range.min : `${range.min}–${range.max}`} s halten
          </span>
        )}
        {superset.partner ? (
          <span className="superset-line small">
            <Icon name="link" size={16} />
            <span>Supersatz mit {superset.partner}</span>
            <button className="link small" aria-label={`Supersatz von ${name} lösen`} onClick={() => void setPlanSuperset(pe.id)}>
              Lösen
            </button>
          </span>
        ) : (
          superset.candidate && (
            <button className="link small superset-add" onClick={() => void setPlanSuperset(pe.id, superset.candidateId)}>
              <Icon name="link" size={16} />
              <span>Supersatz mit {superset.candidate}</span>
            </button>
          )
        )}
      </span>
      <span className="plan-row-fields">
        {num('sets', method37 ? 'Serien' : 'Sätze')}
        {timed ? (
          <>
            {num('secMin', 'Sek. von', undefined, range.min)}
            {num('secMax', 'bis Sek.', undefined, pe.secMax ?? range.max)}
          </>
        ) : method37 ? null : (
          <>
            {num('repMin', 'Wdh. von')}
            {num('repMax', 'bis')}
          </>
        )}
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
      {!timed && (
        <span className="plan-row-extra">
          <label className="num-field">
            <span className="muted small">Sätze als</span>
            <select
              value={pe.scheme ?? 'gerade'}
              onChange={(e) => {
                const scheme = e.target.value as SetScheme
                // Beim Wechsel von und zu 3/7 wird das Zielgewicht geleert
                if (method37 || scheme === '3-7') setWeight('')
                void setPlanScheme(pe.id, scheme)
              }}
            >
              <option value="gerade">Alle gleich schwer</option>
              <option value="topset">1 Top-Set + Back-off</option>
              <option value="3-7">3/7-Methode</option>
            </select>
          </label>
          {pe.scheme === 'topset' && (
            <label className="num-field">
              <span className="muted small">Back-off −%</span>
              <input
                inputMode="numeric"
                style={{ width: '4rem' }}
                value={pe.backoffPercent ?? 10}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10)
                  if (Number.isFinite(v) && v > 0 && v < 50) void updatePlanExercise(pe.id, { backoffPercent: v })
                }}
              />
            </label>
          )}
          {method37 && (
            <span className="muted small hint-37">
              Je Serie {REPS_37.join('-')} Wdh. mit gleichem Gewicht, {MINI_REST_SECONDS} s Pause dazwischen
            </span>
          )}
          {!method37 && <label className="num-field">
            <span className="muted small">Wdh. in Reserve</span>
            <select
              value={pe.rirTarget ?? ''}
              onChange={(e) => void updatePlanExercise(pe.id, { rirTarget: e.target.value === '' ? undefined : Number(e.target.value) })}
            >
              <option value="">–</option>
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>}
        </span>
      )}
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
