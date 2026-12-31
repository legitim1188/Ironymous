import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { getPlanDays, getPlanExercises, listPlans } from '../db/repo'
import { blockWeek, nextDay } from '../lib/plan'
import Icon from './Icon'
import PlanDaySheet from './PlanDaySheet'

/** Alle Tage der aktiven Pläne. Ein Tipp zeigt die Vorschau, erst dort startet das Training. Gibt es keine, erscheint `empty`. */
export default function PlanDayList({
  title,
  excludeDayId,
  onStart,
  empty = null,
}: {
  title: string
  /** Tag, der nicht angeboten wird (z. B. weil er gerade läuft) */
  excludeDayId?: string
  onStart: (planDayId: string) => void
  empty?: ReactNode
}) {
  const [previewId, setPreviewId] = useState<string | null>(null)
  const closePreview = useCallback(() => setPreviewId(null), [])
  const plans = useLiveQuery(async () => {
    const list = (await listPlans()).filter((p) => p.active)
    const sessions = await db.sessions.toArray()
    return Promise.all(
      list.map(async (p) => {
        const planDays = await getPlanDays(p.id)
        return {
          plan: p,
          next: nextDay(planDays, sessions)?.id,
          block: blockWeek(p),
          days: await Promise.all(planDays.map(async (d) => ({ day: d, count: (await getPlanExercises(d.id)).length }))),
        }
      }),
    )
  })
  if (!plans) return null

  const visible = plans
    .map((p) => ({ ...p, shown: p.days.filter(({ day }) => day.id !== excludeDayId) }))
    .filter((p) => p.shown.length > 0)
  if (visible.length === 0) return empty

  return (
    <>
      <h2>{title}</h2>
      {visible.map(({ plan, days, shown, next, block }) => (
        <div key={plan.id} className="plan-group">
          {block && (
            <p className={block.deload ? 'block-week deload' : 'block-week'}>
              {plan.name}: Woche {block.week} von {block.of}
              {block.deload && ' · Leichtere Woche: halbe Sätze, etwa 10 % weniger Gewicht'}
            </p>
          )}
          {shown.map(({ day, count }) => (
            <button
              key={day.id}
              className={day.id === next ? 'day-button next' : 'day-button'}
              aria-haspopup="dialog"
              onClick={() => setPreviewId(day.id)}
            >
              <span>
                <span className="day-button-plan">
                  {plan.name}
                  {day.id === next && days.length > 1 && <span className="pill next-pill">Als Nächstes</span>}
                </span>
                <span className="day-button-name">{day.name}</span>
                <span className="day-button-plan">
                  {count} {count === 1 ? 'Übung' : 'Übungen'}
                </span>
              </span>
              <Icon name="chevron" />
            </button>
          ))}
        </div>
      ))}
      {previewId && <PlanDaySheet planDayId={previewId} onStart={() => onStart(previewId)} onClose={closePreview} />}
    </>
  )
}
