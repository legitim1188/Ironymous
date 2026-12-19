import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { deleteSession, deleteSet, restoreSet, updateSet } from '../db/repo'
import { confirmDialog, showToast } from '../ui/overlay'
import { EmptyState, Skeleton } from '../ui/Skeleton'
import { Link } from 'react-router-dom'
import type { Session, SetEntry } from '../db/types'
import { volume } from '../lib/progress'
import Icon from '../components/Icon'
import { describeTarget } from '../lib/plan'

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })

export default function HistoryPage() {
  const data = useLiveQuery(async () => {
    const sessions = (await db.sessions.orderBy('startedAt').reverse().toArray()).filter((s) => !s.deleted && s.endedAt)
    const sets = (await db.sets.toArray()).filter((s) => !s.deleted)
    const days = new Map((await db.planDays.toArray()).map((d) => [d.id, d.name]))
    const names = new Map((await db.exercises.toArray()).map((e) => [e.id, e.name]))
    return { sessions, sets, days, names }
  })
  const [open, setOpen] = useState<string | null>(null)
  if (!data) return <Skeleton rows={5} />

  return (
    <section>
      <h1>Verlauf</h1>
      {data.sessions.length === 0 && (
        <EmptyState icon="history" title="Noch keine Trainings">
          Sobald du ein Training beendest, erscheint es hier. Du kannst Sätze nachträglich korrigieren.{' '}
          <Link to="/training">Training starten</Link>
        </EmptyState>
      )}
      {data.sessions.map((s) => {
        const sets = data.sets.filter((x) => x.sessionId === s.id)
        const minutes = s.endedAt ? Math.round((s.endedAt - s.startedAt) / 60000) : 0
        return (
          <article key={s.id} className="card">
            <button
              className="row-toggle"
              aria-expanded={open === s.id}
              onClick={() => setOpen(open === s.id ? null : s.id)}
            >
              <span className="row-toggle-main">
                <strong>
                  {(s.planDayId && data.days.get(s.planDayId)) || 'Freies Training'}
                  {s.deload === 1 && <span className="pill deload-pill">Deload</span>}
                </strong>
                <span className="muted small">{fmtDate(s.startedAt)}</span>
              </span>
              <span className="row-toggle-meta muted small">
                {sets.length} Sätze · {volume(sets).toLocaleString('de-DE')} kg · {minutes} min
              </span>
              <Icon name="chevron" size={20} />
            </button>
            {open === s.id && <SessionDetail session={s} sets={sets} names={data.names} />}
          </article>
        )
      })}
    </section>
  )
}

function SessionDetail({ session, sets, names }: { session: Session; sets: SetEntry[]; names: Map<string, string> }) {
  const order = [...new Set([...session.exerciseIds, ...sets.map((s) => s.exerciseId)])].filter((id) =>
    sets.some((s) => s.exerciseId === id),
  )
  return (
    <div className="detail">
      {order.map((exId) => (
        <div key={exId}>
          <h4>{names.get(exId) ?? 'Unbekannte Übung'}</h4>
          {(() => {
            const t = session.targets?.find((x) => x.exerciseId === exId)
            return t ? <p className="muted small target-line">Soll: {describeTarget(t)}</p> : null
          })()}
          <table className="table compact">
            <tbody>
              {sets
                .filter((s) => s.exerciseId === exId)
                .sort((a, b) => a.setNumber - b.setNumber)
                .map((s, i) => (
                  <SetRow key={s.id} set={s} index={i + 1} />
                ))}
            </tbody>
          </table>
        </div>
      ))}
      <button
        className="danger"
        onClick={async () => {
          const ok = await confirmDialog({
            title: 'Training löschen?',
            message: 'Das Training wird mit allen Sätzen gelöscht, auch auf deinen anderen Geräten.',
            confirmLabel: 'Löschen',
            danger: true,
          })
          if (ok) await deleteSession(session.id)
        }}
      >
        Training löschen
      </button>
    </div>
  )
}

function SetRow({ set, index }: { set: SetEntry; index: number }) {
  const [weight, setWeight] = useState(String(set.weightKg).replace('.', ','))
  const [reps, setReps] = useState(String(set.reps))
  const save = () => {
    const w = parseFloat(weight.replace(',', '.'))
    const r = parseInt(reps, 10)
    if (Number.isFinite(w) && w >= 0 && r > 0 && (w !== set.weightKg || r !== set.reps)) {
      void updateSet(set.id, { weightKg: w, reps: r })
    }
  }
  return (
    <tr>
      <td className="muted">{index}.</td>
      <td>
        <input aria-label="Gewicht in kg" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} onBlur={save} /> kg
      </td>
      <td>
        × <input aria-label="Wiederholungen" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} onBlur={save} />
      </td>
      <td className="muted">{set.rir !== undefined ? `RIR ${set.rir}` : ''}</td>
      <td>
        <button className="icon-button" aria-label={`Satz ${index} löschen`} onClick={() => {
            void deleteSet(set.id)
            showToast('Satz gelöscht', { label: 'Rückgängig', run: () => void restoreSet(set.id) })
          }}>
          <Icon name="x" size={18} />
        </button>
      </td>
    </tr>
  )
}
