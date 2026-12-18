import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../db/db'
import { exerciseHistory, personalRecords, weeklySummary } from '../lib/stats'
import { groupBySession, suggestNext } from '../lib/coach'

const ACCENT = '#3ddc84'
const SECOND = '#6ea8ff'
const GRID = '#262b33'
const AXIS = '#8b93a1'
const TOOLTIP = { background: '#1c2027', border: '1px solid #353b45', borderRadius: 10 }
const dateShort = (ms: number) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
const kg = (n: number) => `${n.toLocaleString('de-DE')} kg`

export default function DashboardPage() {
  const data = useLiveQuery(async () => ({
    sessions: (await db.sessions.toArray()).filter((s) => !s.deleted && s.endedAt),
    sets: (await db.sets.toArray()).filter((s) => !s.deleted),
    exercises: (await db.exercises.toArray()).filter((e) => !e.deleted),
    planExercises: (await db.planExercises.toArray()).filter((p) => !p.deleted),
  }))
  const weeks = useMemo(() => (data ? weeklySummary(data.sessions, data.sets) : []), [data])
  const records = useMemo(() => (data ? personalRecords(data.exercises, data.sessions, data.sets) : []), [data])
  const suggestions = useMemo(() => {
    const map = new Map<string, string>()
    if (!data) return map
    const done = new Set(data.sessions.map((x) => x.id))
    for (const r of records) {
      const sets = data.sets.filter((x) => x.exerciseId === r.exercise.id && done.has(x.sessionId) && !x.warmup)
      const target = data.planExercises.find((p) => p.exerciseId === r.exercise.id)
      map.set(r.exercise.id, suggestNext(groupBySession(sets, 4), target, r.exercise).text)
    }
    return map
  }, [data, records])
  const [picked, setPicked] = useState<string>('')
  const exerciseId = picked || records[0]?.exercise.id || ''
  const history = useMemo(
    () => (data && exerciseId ? exerciseHistory(exerciseId, data.sessions, data.sets) : []),
    [data, exerciseId],
  )

  if (!data) return null

  const thisWeek = weeks.at(-1)
  const last4 = weeks.slice(-4).reduce((s, w) => s + w.sessions, 0)
  const lastSession = data.sessions.reduce<number | undefined>((m, s) => Math.max(m ?? 0, s.startedAt), undefined)

  if (data.sessions.length === 0) {
    return (
      <section>
        <h1>Dashboard</h1>
        <p className="muted">
          Noch keine abgeschlossenen Trainings. Trag dein erstes Training auf dem iPhone ein, oder verbinde dieses Gerät
          unter <Link to="/daten">Daten</Link> per Sync mit dem iPhone.
        </p>
      </section>
    )
  }

  return (
    <section className="dashboard">
      <h1>Dashboard</h1>
      <div className="tiles">
        <Tile label="Trainings diese Woche" value={String(thisWeek?.sessions ?? 0)} />
        <Tile label="Trainings in 4 Wochen" value={String(last4)} />
        <Tile label="Volumen diese Woche" value={kg(thisWeek?.volume ?? 0)} />
        <Tile label="Letztes Training" value={lastSession ? dateShort(lastSession) : '–'} />
      </div>

      <div className="panel">
        <h3>Trainings pro Woche</h3>
        <p className="muted small">Letzte 12 Wochen</p>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={weeks} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="start" tickFormatter={dateShort} stroke={AXIS} fontSize={12} />
            <YAxis allowDecimals={false} stroke={AXIS} fontSize={12} />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              contentStyle={TOOLTIP}
              labelFormatter={(v) => `Woche ab ${dateShort(Number(v))}`}
              formatter={(v, name) => (name === 'sessions' ? [v, 'Trainings'] : [kg(Number(v)), 'Volumen'])}
            />
            <Bar dataKey="sessions" fill={ACCENT} radius={[6, 6, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="panel">
        <div className="card-head">
          <h3>Kraftverlauf</h3>
          <select aria-label="Übung" value={exerciseId} onChange={(e) => setPicked(e.target.value)}>
            {records.map((r) => (
              <option key={r.exercise.id} value={r.exercise.id}>
                {r.exercise.name}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small">
          <span className="dot" style={{ background: ACCENT }} /> Geschätztes 1RM (bester Satz je Training){'  '}
          <span className="dot" style={{ background: SECOND }} /> Schwerstes Gewicht
        </p>
        {history.length < 2 ? (
          <p className="muted">Für eine Kurve braucht es mindestens zwei Trainings mit dieser Übung.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={history} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="date" tickFormatter={dateShort} stroke={AXIS} fontSize={12} />
              <YAxis stroke={AXIS} fontSize={12} domain={['auto', 'auto']} unit=" kg" width={70} />
              <Tooltip
                contentStyle={TOOLTIP}
                labelFormatter={(v) => dateShort(Number(v))}
                formatter={(v, name) => [kg(Number(v)), name === 'e1rm' ? 'Geschätztes 1RM' : 'Schwerstes Gewicht']}
              />
              <Line type="monotone" dataKey="e1rm" stroke={ACCENT} strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="topWeight" stroke={SECOND} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="panel">
        <h3>Rekorde je Übung</h3>
        <p className="muted small">Trend: bestes 1RM der letzten 4 Wochen gegenüber den 4 Wochen davor</p>
        <table className="table">
          <thead>
            <tr>
              <th>Übung</th>
              <th>Bester Satz</th>
              <th>Geschätztes 1RM</th>
              <th>Datum</th>
              <th>Trend</th>
              <th>Coach: nächstes Training</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.exercise.id}>
                <td>{r.exercise.name}</td>
                <td>
                  {kg(r.weightKg)} × {r.reps}
                </td>
                <td>{kg(r.e1rm)}</td>
                <td>{dateShort(r.date)}</td>
                <td className={r.trendPct === undefined ? 'muted' : r.trendPct >= 0 ? 'up' : 'down'}>
                  {r.trendPct === undefined ? '–' : `${r.trendPct > 0 ? '+' : ''}${r.trendPct.toLocaleString('de-DE')} %`}
                </td>
                <td className="small">{suggestions.get(r.exercise.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{value}</div>
      <div className="tile-label">{label}</div>
    </div>
  )
}
