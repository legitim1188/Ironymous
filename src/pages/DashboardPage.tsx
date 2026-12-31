import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../db/db'
import { listMeasurements } from '../db/repo'
import { exerciseHistory, muscleHeatmap, personalRecords, SUMMARY_RANGES, sumWeeks, weeklySummary } from '../lib/stats'
import { activeTargets, nextSuggestion } from '../lib/coach'
import { makeLoads } from '../lib/load'
import { formatSeconds, formatSet, isTimed } from '../lib/timed'
import PlanReview from '../components/PlanReview'
import BodyCharts from '../components/BodyCharts'
import { useChartColors } from '../lib/useChartColors'
import { EmptyState, Skeleton } from '../ui/Skeleton'

const dateShort = (ms: number) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
const kg = (n: number) => `${n.toLocaleString('de-DE')} kg`

export default function DashboardPage() {
  const c = useChartColors()
  const [range, setRange] = useState<number>(1)
  // Eine einzelne Woche ergibt keine Kurve, deshalb zeigen die Diagramme dann vier Wochen
  const chartWeeks = range === 1 ? 4 : range
  const [groupFilter, setGroupFilter] = useState<string>('')
  const data = useLiveQuery(async () => ({
    sessions: (await db.sessions.toArray()).filter((s) => !s.deleted && s.endedAt),
    sets: (await db.sets.toArray()).filter((s) => !s.deleted),
    exercises: (await db.exercises.toArray()).filter((e) => !e.deleted),
    measurements: await listMeasurements(),
    plans: await db.plans.toArray(),
    planDays: await db.planDays.toArray(),
    planExercises: await db.planExercises.toArray(),
  }))
  const loads = useMemo(() => makeLoads(data?.exercises ?? [], data?.measurements ?? []), [data])
  const weeks = useMemo(() => (data ? weeklySummary(data.sessions, data.sets, chartWeeks, undefined, loads) : []), [data, chartWeeks, loads])
  const heat = useMemo(() => (data ? muscleHeatmap(data.exercises, data.sessions, data.sets, chartWeeks) : undefined), [data, chartWeeks])
  const allRecords = useMemo(() => (data ? personalRecords(data.exercises, data.sessions, data.sets, undefined, loads) : []), [data, loads])
  const records = groupFilter ? allRecords.filter((r) => r.exercise.muscleGroup === groupFilter) : allRecords
  const groups = [...new Set(allRecords.map((r) => r.exercise.muscleGroup))]
  const suggestions = useMemo(() => {
    const map = new Map<string, string>()
    if (!data) return map
    const targets = activeTargets(data)
    for (const r of allRecords) map.set(r.exercise.id, nextSuggestion(r.exercise, data, targets.get(r.exercise.id)).text)
    return map
  }, [data, allRecords])
  const [picked, setPicked] = useState<string>('')
  const exerciseId = picked || allRecords[0]?.exercise.id || ''
  const timed = isTimed(data?.exercises.find((e) => e.id === exerciseId))
  const mode = loads.mode(exerciseId)
  const bodyweight = data?.exercises.find((e) => e.id === exerciseId)?.equipment === 'Körpergewicht'
  const history = useMemo(() => {
    if (!data || !exerciseId) return []
    const from = weeks[0]?.start ?? 0
    return exerciseHistory(exerciseId, data.sessions, data.sets, loads).filter((p) => p.date >= from && (p.seconds !== undefined) === timed)
  }, [data, exerciseId, weeks, timed, loads])

  if (!data) return <Skeleton rows={4} />

  const total = sumWeeks(weeks, range)
  const period = SUMMARY_RANGES.find((r) => r.weeks === range)?.period ?? ''
  const rangeLabel = `Letzte ${chartWeeks} Wochen`
  const lastSession = data.sessions.reduce<number | undefined>((m, s) => Math.max(m ?? 0, s.startedAt), undefined)
  const heatMax = Math.max(1, ...(heat?.rows.flatMap((r) => r.counts) ?? [1]))

  if (data.sessions.length === 0) {
    return (
      <section>
        <h1>Dashboard</h1>
        <EmptyState icon="dashboard" title="Noch keine Trainings">
          Trag dein erstes Training auf dem iPhone ein, oder verbinde dieses Gerät unter <Link to="/daten">Daten</Link>{' '}
          per Sync mit dem iPhone. Danach siehst du hier Kraftverlauf, Rekorde und Volumen.
        </EmptyState>
      </section>
    )
  }

  return (
    <section className="dashboard">
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="segmented" role="radiogroup" aria-label="Zeitraum">
          {SUMMARY_RANGES.map((r) => (
            <button
              key={r.weeks}
              role="radio"
              aria-checked={range === r.weeks}
              className={range === r.weeks ? 'chip active' : 'chip'}
              onClick={() => setRange(r.weeks)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small summary-period">
        {period}, seit {new Date(total.start).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}
      </p>
      <div className="tiles">
        <Tile label="Trainings" value={String(total.sessions)} />
        <Tile label="Volumen" value={kg(total.volume)} />
        <Tile label="Letztes Training" value={lastSession ? dateShort(lastSession) : '–'} />
      </div>

      <PlanReview />

      <div className="panel">
        <h3>Trainings pro Woche</h3>
        <p className="muted small">{rangeLabel}</p>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={weeks} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="start" tickFormatter={dateShort} stroke={c.axis} fontSize={12} />
            <YAxis allowDecimals={false} stroke={c.axis} fontSize={12} />
            <Tooltip
              cursor={{ fill: c.cursor }}
              contentStyle={c.tooltip}
              labelFormatter={(v) => `Woche ab ${dateShort(Number(v))}`}
              formatter={(v, name) => (name === 'sessions' ? [v, 'Trainings'] : [kg(Number(v)), 'Volumen'])}
            />
            <Bar dataKey="sessions" fill={c.accent} radius={[6, 6, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="panel">
        <div className="card-head">
          <h3>Kraftverlauf</h3>
          <select aria-label="Übung" value={exerciseId} onChange={(e) => setPicked(e.target.value)}>
            {allRecords.map((r) => (
              <option key={r.exercise.id} value={r.exercise.id}>
                {r.exercise.name}
              </option>
            ))}
          </select>
        </div>
        <p className="muted small">
          <span className="dot" style={{ background: c.accent }} />{' '}
          {timed
            ? 'Längste Haltezeit je Training'
            : mode === 'reps'
              ? 'Meiste Wiederholungen in einem Satz'
              : `Geschätztes 1RM (bester Satz je Training${bodyweight ? ', mit Körpergewicht' : ''})`}
          {mode === 'e1rm' && (
            <>
              {'  '}
              <span className="dot" style={{ background: c.second }} /> Schwerstes Gewicht
            </>
          )}
        </p>
        {history.length < 2 ? (
          <p className="muted">Für eine Kurve braucht es mindestens zwei Trainings mit dieser Übung.</p>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={history} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid stroke={c.grid} vertical={false} />
              <XAxis dataKey="date" tickFormatter={dateShort} stroke={c.axis} fontSize={12} />
              <YAxis stroke={c.axis} fontSize={12} domain={['auto', 'auto']} unit={timed ? ' s' : mode === 'reps' ? '' : ' kg'} width={70} />
              <Tooltip
                contentStyle={c.tooltip}
                labelFormatter={(v) => dateShort(Number(v))}
                formatter={(v, name) =>
                  name === 'seconds'
                    ? [formatSeconds(Number(v)), 'Haltezeit']
                    : name === 'reps'
                      ? [String(v), 'Wiederholungen']
                      : [kg(Number(v)), name === 'e1rm' ? 'Geschätztes 1RM' : 'Schwerstes Gewicht']
                }
              />
              <Line type="monotone" dataKey={mode} stroke={c.accent} strokeWidth={2} dot={{ r: 3 }} />
              {mode === 'e1rm' && <Line type="monotone" dataKey="topWeight" stroke={c.second} strokeWidth={2} dot={{ r: 3 }} />}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {data.measurements.length > 0 && (
        <BodyCharts measurements={data.measurements} sessions={data.sessions} sets={data.sets} exercises={data.exercises} weeks={chartWeeks} />
      )}

      {heat && heat.rows.length > 0 && (
        <div className="panel">
          <h3>Sätze pro Muskelgruppe</h3>
          <p className="muted small">Arbeitssätze je Woche, {rangeLabel.replace('Letzte', 'letzte')}. Je kräftiger, desto mehr Sätze.</p>
          <div className="heatmap" style={{ gridTemplateColumns: `7rem repeat(${heat.weekStarts.length}, minmax(0, 1fr)) 3rem` }} role="table" aria-label="Sätze pro Muskelgruppe und Woche">
            {heat.rows.map((row) => (
              <div key={row.group} className="heat-row" role="row">
                <span className="heat-label" role="rowheader">
                  {row.group}
                </span>
                {row.counts.map((n, i) => (
                  <span
                    key={i}
                    role="cell"
                    className="heat-cell"
                    title={`${row.group}, Woche ab ${dateShort(heat.weekStarts[i])}: ${n} Sätze`}
                    aria-label={`Woche ab ${dateShort(heat.weekStarts[i])}: ${n} Sätze`}
                    style={{ opacity: n === 0 ? 1 : 0.25 + 0.75 * (n / heatMax), background: n === 0 ? undefined : 'var(--accent)' }}
                  />
                ))}
                <span className="heat-total muted small" role="cell">
                  {row.total}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="card-head">
          <h3>Rekorde je Übung</h3>
          <select aria-label="Nach Muskelgruppe filtern" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <option value="">Alle Muskelgruppen</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
        <p className="muted small">Trend: bestes 1RM (bei Übungen auf Zeit die Haltezeit, bei Körpergewicht ohne eingetragenes Gewicht die Wiederholungen) der letzten 4 Wochen gegenüber den 4 Wochen davor</p>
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
                <td>{formatSet(r)}</td>
                <td>{r.e1rm > 0 ? kg(r.e1rm) : '–'}</td>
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
