import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Exercise, Measurement, Session, SetEntry } from '../db/types'
import { bodyTimeline, change, RANGES, type BodyPoint, type TrainingWeek } from '../lib/body'
import { exerciseHistory, personalRecords } from '../lib/stats'
import { makeLoads } from '../lib/load'
import { formatSeconds, isTimed } from '../lib/timed'
import { useChartColors } from '../lib/useChartColors'

const dateShort = (ms: number) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
const num = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 })
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${num(Math.abs(n))}`

interface Props {
  measurements: Measurement[]
  sessions: Session[]
  sets: SetEntry[]
  exercises: Exercise[]
  weeks: number
}

/**
 * Gewicht, Körperfett und Training untereinander auf derselben Zeitachse. Bewusst drei Diagramme
 * statt mehrerer Skalen in einem: So täuscht die Skalierung keinen Zusammenhang vor.
 */
export default function BodyCharts({ measurements, sessions, sets, exercises, weeks }: Props) {
  const c = useChartColors()
  /** 'volume', 'sessions' oder die ID einer Übung */
  const [metric, setMetric] = useState('volume')
  const loads = useMemo(() => makeLoads(exercises, measurements), [exercises, measurements])
  const { from, to, points, training } = useMemo(
    () => bodyTimeline(measurements, sessions, sets, weeks, undefined, loads),
    [measurements, sessions, sets, weeks, loads],
  )
  const trained = useMemo(() => personalRecords(exercises, sessions, sets).map((r) => r.exercise), [exercises, sessions, sets])
  const exercise = trained.find((e) => e.id === metric)
  const timed = isTimed(exercise)
  const mode = loads.mode(metric)
  const strength = useMemo(
    () =>
      exercise
        ? exerciseHistory(exercise.id, sessions, sets, loads).filter((p) => p.date >= from && p.date < to && (p.seconds !== undefined) === timed)
        : [],
    [exercise, sessions, sets, from, to, timed, loads],
  )
  const bars = metric === 'sessions' ? 'sessions' : 'volume'
  const rangeLabel = RANGES.find((r) => r.weeks === weeks)?.label ?? `${weeks} Wochen`

  const step = Math.ceil(weeks / 5)
  const ticks = training.filter((_, i) => i % step === 0).map((w) => w.start)
  // Gleiche Ränder und Achsenbreiten in allen Diagrammen, damit die Wochen genau untereinander stehen
  const margin = { top: 8, right: 8, left: 0, bottom: 0 }
  const grid = <CartesianGrid stroke={c.grid} vertical={false} />
  const xAxis = (dataKey: string) => (
    <XAxis dataKey={dataKey} type="number" scale="time" domain={[from, to]} ticks={ticks} tickFormatter={dateShort} stroke={c.axis} fontSize={12} />
  )
  const yAxis = { stroke: c.axis, fontSize: 12, width: 52, tickFormatter: num }

  const bodyChart = (key: 'weightKg' | 'bodyFatPct', label: string, unit: string) => {
    const data = points.filter((p) => p[key] !== undefined)
    return (
      <>
        <h4>
          {label} <span className="muted">in {unit}</span>
        </h4>
        {data.length < 2 ? (
          <p className="muted small">Für eine Kurve braucht es mindestens zwei Einträge in diesem Zeitraum.</p>
        ) : (
          <ResponsiveContainer width="100%" height={170}>
            <LineChart data={data} margin={margin}>
              {grid}
              {xAxis('t')}
              <YAxis {...yAxis} domain={['auto', 'auto']} />
              <Tooltip
                content={({ active, payload }) => {
                  const p = payload?.[0]?.payload as BodyPoint | undefined
                  return active && p ? (
                    <div className="chart-tip">
                      <strong>
                        {num(p[key]!)} {unit}
                      </strong>
                      <span>{dateShort(p.t)}</span>
                      <span>
                        {p.weekSessions} {p.weekSessions === 1 ? 'Training' : 'Trainings'} in dieser Woche
                      </span>
                      <span>Volumen: {num(p.weekVolume)} kg</span>
                    </div>
                  ) : null
                }}
              />
              <Line type="monotone" dataKey={key} stroke={c.second} strokeWidth={2} dot={data.length > 60 ? false : { r: 3 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </>
    )
  }

  const tiles = [
    { label: 'Gewicht', unit: 'kg', delta: 'kg', c: change(points, 'weightKg') },
    { label: 'Körperfett', unit: '%', delta: '%-Punkte', c: change(points, 'bodyFatPct') },
    { label: 'Fettfreie Masse', unit: 'kg', delta: 'kg', c: change(points, 'leanKg') },
  ]

  return (
    <div className="panel body-charts">
      <h3>Körper und Training</h3>
      <p className="muted small">{rangeLabel}, alles auf derselben Zeitachse</p>
      <div className="body-stats">
        {tiles.map((t) => (
          <div key={t.label}>
            <div className="tile-label">{t.label}</div>
            <div className="body-stat-value">{t.c ? `${num(t.c.value)} ${t.unit}` : '–'}</div>
            {t.c?.delta !== undefined && (
              <div className="muted small">
                {signed(t.c.delta)} {t.delta}
              </div>
            )}
          </div>
        ))}
      </div>

      {bodyChart('weightKg', 'Gewicht', 'kg')}
      {bodyChart('bodyFatPct', 'Körperfett', '%')}

      <div className="card-head body-training-head">
        <h4>Training</h4>
        <select aria-label="Trainingswert zum Vergleich" value={exercise ? metric : bars} onChange={(e) => setMetric(e.target.value)}>
          <option value="volume">Volumen pro Woche (kg)</option>
          <option value="sessions">Trainings pro Woche</option>
          {trained.length > 0 && (
            <optgroup label="Kraft je Übung">
              {trained.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({{ seconds: 'Haltezeit in s', reps: 'Wiederholungen', e1rm: '1RM in kg' }[loads.mode(e.id)]})
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {!exercise ? (
        <ResponsiveContainer width="100%" height={170}>
          <BarChart data={training} margin={margin}>
            {grid}
            {xAxis('t')}
            <YAxis {...yAxis} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: c.cursor }}
              content={({ active, payload }) => {
                const w = payload?.[0]?.payload as TrainingWeek | undefined
                return active && w ? (
                  <div className="chart-tip">
                    <strong>
                      {w.sessions} {w.sessions === 1 ? 'Training' : 'Trainings'}, {num(w.volume)} kg
                    </strong>
                    <span>Woche ab {dateShort(w.start)}</span>
                    {w.avgWeightKg !== undefined && <span>Ø Gewicht: {num(w.avgWeightKg)} kg</span>}
                  </div>
                ) : null
              }}
            />
            <Bar dataKey={bars} fill={c.accent} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      ) : strength.length < 2 ? (
        <p className="muted small">Für eine Kurve braucht es mindestens zwei Trainings mit dieser Übung in diesem Zeitraum.</p>
      ) : (
        <ResponsiveContainer width="100%" height={170}>
          <LineChart data={strength} margin={margin}>
            {grid}
            {xAxis('date')}
            <YAxis {...yAxis} domain={['auto', 'auto']} />
            <Tooltip
              contentStyle={c.tooltip}
              labelFormatter={(v) => dateShort(Number(v))}
              formatter={(v) => (timed ? [formatSeconds(Number(v)), 'Haltezeit'] : mode === 'reps' ? [String(v), 'Wiederholungen'] : [`${num(Number(v))} kg`, 'Geschätztes 1RM'])}
            />
            <Line type="monotone" dataKey={mode} stroke={c.accent} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}
