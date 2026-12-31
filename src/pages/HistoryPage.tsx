import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { deleteSession, deleteSet, restoreSet, updateSet } from '../db/repo'
import { confirmDialog, showToast } from '../ui/overlay'
import { EmptyState, Skeleton } from '../ui/Skeleton'
import { Link, useNavigate } from 'react-router-dom'
import BodyView from '../components/BodyView'
import type { Exercise, Session, SetEntry } from '../db/types'
import { volume } from '../lib/progress'
import Icon from '../components/Icon'
import { describeTarget } from '../lib/plan'
import { makeLoads } from '../lib/load'
import { sessionMinutes } from '../lib/summary'
import { AddPastExercise, AddPastSetButton, PastSessionForm } from '../components/PastSession'
import { isTimed, formatReserve } from '../lib/timed'

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })

const VIEWS = [
  { key: 'trainings', label: 'Trainings', to: '/verlauf' },
  { key: 'koerper', label: 'Körper', to: '/verlauf/koerper' },
] as const

export default function HistoryPage({ view = 'trainings' }: { view?: (typeof VIEWS)[number]['key'] }) {
  const navigate = useNavigate()
  return (
    <section>
      <div className="page-head">
        <h1>Verlauf</h1>
        <div className="segmented" role="radiogroup" aria-label="Ansicht">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              role="radio"
              aria-checked={view === v.key}
              className={view === v.key ? 'chip active' : 'chip'}
              onClick={() => navigate(v.to, { replace: true })}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {view === 'koerper' ? <BodyView /> : <TrainingHistory />}
    </section>
  )
}

function TrainingHistory() {
  const data = useLiveQuery(async () => {
    const sessions = (await db.sessions.orderBy('startedAt').reverse().toArray()).filter((s) => !s.deleted && s.endedAt)
    const sets = (await db.sets.toArray()).filter((s) => !s.deleted)
    const days = new Map((await db.planDays.toArray()).map((d) => [d.id, d.name]))
    const exercises = new Map((await db.exercises.toArray()).map((e) => [e.id, e]))
    const loads = makeLoads([...exercises.values()], await db.measurements.toArray())
    return { sessions, sets, days, exercises, loads }
  })
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  /** Nachgetragenes Training, das noch keinen Satz hat und deshalb noch nicht gespeichert ist */
  const [draft, setDraft] = useState<Session | null>(null)
  /** Training, in dem Sätze und Übungen ergänzt werden */
  const [editing, setEditing] = useState<string | null>(null)
  if (!data) return <Skeleton rows={5} title={false} />

  const openDraft = draft && !data.sessions.some((s) => s.id === draft.id) ? draft : null
  return (
    <>
      {adding ? (
        <PastSessionForm
          onCancel={() => setAdding(false)}
          onDraft={(s) => {
            setAdding(false)
            setDraft(s)
            setOpen(s.id)
            setEditing(s.id)
          }}
        />
      ) : (
        !openDraft && (
          <button className="secondary add-session" onClick={() => setAdding(true)}>
            <Icon name="plus" size={18} /> Training nachtragen
          </button>
        )
      )}
      {openDraft && (
        <article className="card">
          <div className="card-head">
            <h3>{(openDraft.planDayId && data.days.get(openDraft.planDayId)) || 'Freies Training'}</h3>
            <span className="muted small">{fmtDate(openDraft.startedAt)}</span>
          </div>
          <p className="muted small">Wird gespeichert, sobald du den ersten Satz einträgst.</p>
          <SessionDetail session={openDraft} sets={[]} exercises={data.exercises} editing onDraft={setDraft} onDiscard={() => setDraft(null)} />
        </article>
      )}
      {data.sessions.length === 0 && !openDraft && !adding && (
        <EmptyState icon="history" title="Noch keine Trainings">
          Sobald du ein Training beendest, erscheint es hier. Du kannst Sätze nachträglich korrigieren.{' '}
          <Link to="/training">Training starten</Link>
        </EmptyState>
      )}
      {data.sessions.map((s) => {
        const sets = data.sets.filter((x) => x.sessionId === s.id)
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
                  {s.deload === 1 && <span className="pill deload-pill">Leichtere Woche</span>}
                </strong>
                <span className="muted small">{fmtDate(s.startedAt)}</span>
              </span>
              <span className="row-toggle-meta muted small">
                {sets.length} Sätze · {volume(sets, data.loads.kg).toLocaleString('de-DE')} kg · {sessionMinutes(s, sets)} min
              </span>
              <Icon name="chevron" size={20} />
            </button>
            {open === s.id && (
              <SessionDetail
                session={s}
                sets={sets}
                exercises={data.exercises}
                editing={editing === s.id}
                onEdit={() => setEditing(editing === s.id ? null : s.id)}
              />
            )}
          </article>
        )
      })}
    </>
  )
}

function SessionDetail({
  session,
  sets,
  exercises,
  editing,
  onEdit,
  onDraft,
  onDiscard,
}: {
  session: Session
  sets: SetEntry[]
  exercises: Map<string, Exercise>
  /** Sätze und Übungen ergänzen; zeigt auch Übungen ohne Satz */
  editing: boolean
  onEdit?: () => void
  /** Nur bei einem Entwurf, der noch nicht gespeichert ist */
  onDraft?: (s: Session) => void
  onDiscard?: () => void
}) {
  const order = [...new Set([...session.exerciseIds, ...sets.map((s) => s.exerciseId)])].filter((id) =>
    editing || sets.some((s) => s.exerciseId === id),
  )
  return (
    <div className="detail">
      {order.map((exId) => (
        <div key={exId}>
          <h4>{exercises.get(exId)?.name ?? 'Unbekannte Übung'}</h4>
          {(() => {
            const t = session.targets?.find((x) => x.exerciseId === exId)
            return t ? <p className="muted small target-line">Soll: {describeTarget(t, isTimed(exercises.get(exId)))}</p> : null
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
          {editing && exercises.has(exId) && (
            <AddPastSetButton session={session} exercise={exercises.get(exId)!} sets={sets.filter((s) => s.exerciseId === exId)} />
          )}
        </div>
      ))}
      <div className="detail-actions">
        {editing && <AddPastExercise session={session} exclude={order} onDraft={onDraft} />}
        {onEdit && (
          <button className="secondary" onClick={onEdit}>
            {editing ? 'Fertig' : 'Sätze ergänzen'}
          </button>
        )}
        {onDiscard && (
          <button className="secondary" onClick={onDiscard}>
            Verwerfen
          </button>
        )}
      </div>
      {!onDraft && <button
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
      </button>}
    </div>
  )
}

function SetRow({ set, index }: { set: SetEntry; index: number }) {
  const [weight, setWeight] = useState(String(set.weightKg).replace('.', ','))
  const timed = set.seconds !== undefined
  const amount = set.seconds ?? set.reps
  const [value, setValue] = useState(String(amount))
  const save = () => {
    const w = parseFloat(weight.replace(',', '.'))
    const r = parseInt(value, 10)
    if (Number.isFinite(w) && w >= 0 && r > 0 && (w !== set.weightKg || r !== amount)) {
      void updateSet(set.id, { weightKg: w, ...(timed ? { seconds: r } : { reps: r }) })
    }
  }
  return (
    <tr>
      <td className="muted">{index}.</td>
      <td>
        <input aria-label="Gewicht in kg" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} onBlur={save} /> kg
      </td>
      <td>
        × <input aria-label={timed ? 'Zeit in Sekunden' : 'Wiederholungen'} inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} />
        {timed && ' s'}
      </td>
      <td className="muted">{set.rir !== undefined ? formatReserve(set.rir) : ''}</td>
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
