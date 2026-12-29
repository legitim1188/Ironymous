import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { deletePlanExercise, listMeasurements, replacePlanExercise, restorePlanExercise, updatePlanExercise } from '../db/repo'
import { makeLoads } from '../lib/load'
import { dismissReview, loadDismissed, reviewPlans, type ReviewItem } from '../lib/review'
import { showToast } from '../ui/overlay'
import Icon from './Icon'

const LIMIT = 3

/** Vorschläge des Coachs für den Plan. Erscheint nur, wenn es welche gibt. Mit `planDayId` nur für diesen Tag. */
export default function PlanReview({ planDayId }: { planDayId?: string }) {
  const [dismissed, setDismissed] = useState(() => loadDismissed())
  const data = useLiveQuery(async () => {
    const [exercises, sessions, sets, plans, planDays, planExercises, measurements] = await Promise.all([
      db.exercises.toArray(),
      db.sessions.toArray(),
      db.sets.toArray(),
      db.plans.toArray(),
      db.planDays.toArray(),
      db.planExercises.toArray(),
      listMeasurements(),
    ])
    return { exercises, sessions, sets, plans, planDays, planExercises, measurements }
  })
  const items = useMemo(() => (data ? reviewPlans(data, undefined, makeLoads(data.exercises, data.measurements)) : []), [data])
  if (!data) return null
  const open = items.filter((i) => !dismissed[i.id] && (!planDayId || i.planDayId === planDayId)).slice(0, LIMIT)
  if (open.length === 0) return null

  const place = (i: ReviewItem) =>
    `${data.plans.find((p) => p.id === i.planId)?.name} · ${data.planDays.find((d) => d.id === i.planDayId)?.name}`

  async function apply(i: ReviewItem) {
    const old = await db.planExercises.get(i.planExerciseId)
    if (!old) return
    if (i.swapTo) await replacePlanExercise(old.id, i.swapTo)
    else if (i.remove) await deletePlanExercise(old.id)
    else if (i.changes) await updatePlanExercise(old.id, i.changes)
    showToast('Plan angepasst', { label: 'Rückgängig', run: () => void restorePlanExercise(old) }, 8000)
  }

  return (
    <div className="card plan-review">
      <h3>
        <Icon name="coach" size={20} /> Coach: Vorschläge für deinen Plan
      </h3>
      <ul>
        {open.map((i) => (
          <li key={i.id}>
            <span className="muted small">{place(i)}</span>
            <strong>{i.title}</strong>
            <span className="small">{i.reason}</span>
            <span className="plan-review-actions">
              <button aria-label={`Übernehmen: ${i.title}`} onClick={() => void apply(i)}>
                Übernehmen
              </button>
              <button className="secondary" aria-label={`Nicht jetzt: ${i.title}`} onClick={() => setDismissed(dismissReview(i.id))}>
                Nicht jetzt
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
