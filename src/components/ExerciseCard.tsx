import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { addSet, deleteSet, getCoachBasis, getLastSetsForExercise, restoreSet, setExerciseBar, setSession37 } from '../db/repo'
import { EXTRA_STEP, increment, suggestNext } from '../lib/coach'
import { platesPerSide, useSettings } from '../lib/settings'
import { tick } from '../lib/feedback'
import { showToast } from '../ui/overlay'
import type { Exercise, ExerciseTarget, SetEntry } from '../db/types'
import { backoffWeight } from '../lib/plan'
import { compactSets, formatReserve, formatSet, isTimed, secondsRange } from '../lib/timed'
import { format37, is37, repsAt, REPS_37, restAfter } from '../lib/method37'
import Stepper from './Stepper'
import HoldTimer from './HoldTimer'
import Icon from './Icon'
import ExerciseNote from './ExerciseNote'
import ExerciseMenu, { type MenuItem } from './ExerciseMenu'
import EditSet from './EditSet'
import ReserveChips from './ReserveChips'
import WarmupBox from './WarmupBox'
import CoachButton from '../coach/CoachButton'
import { exerciseTopic } from '../coach/topics'

interface Props {
  sessionId: string
  exerciseId: string
  sets: SetEntry[]
  target?: ExerciseTarget
  /** Training in einer Deload-Woche */
  deload?: boolean
  /** Plan des laufenden Trainings, für Coach-Vorschläge */
  planId?: string
  /** Stoppuhr einer Übung auf Zeit gestartet (beendet die laufende Pause) */
  onHoldStart?: () => void
  /** finished: mit diesem Satz sind alle geplanten Sätze erledigt */
  onSetSaved: (restSeconds: number, finished: boolean) => void
  /** Übung nur in diesem Training gegen eine andere tauschen */
  onSwap: (exercise: Exercise) => void
  /** Supersatz: Partnerübung, sonst die nächste Übung, mit der einer möglich ist */
  superset?: { partner?: string; candidate?: string; onLink: () => void; onUnlink: () => void }
  /** Zugeklappt: nur Name, Fortschritt und erledigte Sätze, ein Tipp klappt auf */
  collapsed?: boolean
  onExpand?: () => void
}

const fmt = (n: number) => String(n).replace('.', ',')

function removeSet(s: SetEntry) {
  void deleteSet(s.id)
  showToast(`Satz ${formatSet(s)} gelöscht`, { label: 'Rückgängig', run: () => void restoreSet(s.id) })
}

/** Eine Übung im laufenden Training: bisherige Sätze (Antippen ändert sie) und Eingabe des nächsten Satzes. */
export default function ExerciseCard({ sessionId, exerciseId, sets, target, deload, planId, onHoldStart, onSetSaved, onSwap, superset, collapsed, onExpand }: Props) {
  const exercise = useLiveQuery(() => db.exercises.get(exerciseId), [exerciseId])
  const replaced = useLiveQuery(async () => (target?.replaces ? await db.exercises.get(target.replaces) : undefined), [target?.replaces])
  const last = useLiveQuery(() => getLastSetsForExercise(exerciseId, sessionId), [exerciseId, sessionId])
  const basis = useLiveQuery(() => getCoachBasis(exerciseId, sessionId), [exerciseId, sessionId])
  const history = basis?.history
  // Vor dem ersten Arbeitssatz von Hand eingestelltes Gewicht, danach richten sich die Aufwärmsätze
  const [chosenKg, setChosenKg] = useState<number | undefined>(undefined)
  const [noteOpen, setNoteOpen] = useState(false)
  const [editing, setEditing] = useState<string | undefined>(undefined)
  // Zuletzt korrigierter Satz: Ist es der letzte, übernimmt der nächste Satz die richtigen Werte
  const [corrected, setCorrected] = useState<{ id: string; weightKg: number; amount: number; n: number } | undefined>(undefined)
  const { weightStep } = useSettings()
  const suggestion = basis && suggestNext(basis.history, target, exercise, { deload, pauseDays: basis.pauseDays })
  const working = sets.filter((s) => !s.warmup)
  const timed = isTimed(exercise)
  const range = secondsRange(target)
  const method37 = !timed && is37(target)
  const topset = !timed && target?.scheme === 'topset' && target.sets > 1
  const step = increment(exercise?.equipment, exercise?.muscleGroup) || EXTRA_STEP
  // Nach dem Top-Set: Back-off-Gewicht vorschlagen
  const topKg = topset && working.length > 0 ? Math.max(...working.map((s) => s.weightKg)) : undefined
  const backoffKg = topKg !== undefined ? backoffWeight(topKg, target?.backoffPercent ?? 10, step) : undefined
  const lastWorking = last?.filter((s) => !s.warmup)
  // Vorbelegen: eigener letzter Satz in diesem Training, sonst Vorschlag des Coachs, sonst Werte vom letzten Mal
  // (Aufwärmsätze zählen nicht, sonst stünde danach das Aufwärmgewicht im Arbeitssatz)
  const ref = working.at(-1)
  const fixed = corrected && corrected.id === ref?.id ? corrected : undefined
  const initialWeight =
    (working.length === 0 ? chosenKg : undefined) ??
    (working.length === 1 && backoffKg !== undefined ? backoffKg : undefined) ??
    fixed?.weightKg ??
    ref?.weightKg ??
    (suggestion && (suggestion.kind !== 'start' || (method37 && suggestion.weightKg > 0)) ? suggestion.weightKg : undefined) ??
    lastWorking?.at(0)?.weightKg ??
    target?.targetWeightKg ??
    0
  const initialReps = method37 ? repsAt(working.length) : (fixed?.amount ?? (ref?.reps || undefined)) ?? suggestion?.reps ?? lastWorking?.at(0)?.reps ?? target?.repMin ?? 8

  const initialSeconds = fixed?.amount ?? ref?.seconds ?? suggestion?.seconds ?? range.min

  const planned = target ? target.sets * (method37 ? REPS_37.length : 1) : 0
  const done = target && working.length >= planned
  const round = Math.floor(working.length / REPS_37.length)
  const cardRef = useRef<HTMLElement>(null)
  const wasCollapsed = useRef(collapsed)
  // Beim Aufklappen (auch automatisch nach der letzten Serie) die Übung nach oben holen
  useEffect(() => {
    if (wasCollapsed.current && !collapsed) cardRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    wasCollapsed.current = collapsed
  }, [collapsed])
  const stepKg = weightStep === 'auto' ? step : weightStep
  const labels = sets.map((s, i) => (s.warmup ? 'A' : String(sets.slice(0, i + 1).filter((x) => !x.warmup).length)))

  const progress = target
    ? method37
      ? `${Math.min(round, target.sets)}/${target.sets} ${target.sets === 1 ? 'Serie' : 'Serien'}`
      : `${working.length}/${target.sets}`
    : working.length > 0
      ? `${working.length} ${working.length === 1 ? 'Satz' : 'Sätze'}`
      : undefined

  if (collapsed) {
    return (
      <article className={done ? 'card collapsed done' : 'card collapsed'} aria-label={exercise?.name}>
        <button type="button" className="card-toggle" aria-expanded="false" onClick={onExpand}>
          <span className="card-toggle-text">
            <span className="card-toggle-name">
              {exercise?.name ?? '…'}
              {superset?.partner && <span className="pill superset-pill">Supersatz</span>}
            </span>
            <span className="muted small">
              {working.length > 0
                ? method37
                  ? format37(working)
                  : compactSets(working)
                : target
                  ? `${target.sets} × ${timed ? `${range.min}–${range.max} s` : method37 ? '3/7' : `${target.repMin}–${target.repMax}`}`
                  : 'Noch kein Satz'}
            </span>
          </span>
          {progress && (
            <span className="pill">
              {done && <Icon name="check" size={14} />}
              {progress}
            </span>
          )}
          <Icon name="chevron" size={18} />
        </button>
      </article>
    )
  }

  const menu: MenuItem[] = []
  if (exercise && !done) {
    menu.push({ label: 'Übung tauschen', icon: 'swap', run: () => onSwap(exercise) })
    if (!timed && working.length === 0 && !superset?.partner)
      menu.push({
        label: method37 ? 'Heute ohne 3/7-Methode' : 'Heute mit 3/7-Methode',
        icon: 'exercises',
        run: () => void setSession37(sessionId, exerciseId, !method37),
      })
    if (superset?.partner) menu.push({ label: 'Supersatz lösen', icon: 'link', run: superset.onUnlink })
    else if (superset?.candidate && !method37) menu.push({ label: `Supersatz mit ${superset.candidate}`, icon: 'link', run: superset.onLink })
  }
  if (exercise && !exercise.note && !noteOpen) menu.push({ label: 'Notiz hinzufügen', icon: 'note', run: () => setNoteOpen(true) })

  const editForm = (id: string) => {
    const i = sets.findIndex((s) => s.id === id)
    const s = sets[i]
    if (!s) return null
    const mini = method37 && !s.warmup ? working.indexOf(s) % REPS_37.length : undefined
    return (
      <EditSet
        key={id}
        set={s}
        title={s.warmup ? 'Aufwärmsatz' : mini !== undefined ? `Teilsatz mit ${REPS_37[mini]} Wdh.` : `Satz ${labels[i]}`}
        weightLabel={exercise?.equipment === 'Körpergewicht' ? 'Zusatz kg' : 'Gewicht'}
        stepKg={stepKg}
        withReserve={!s.warmup && s.seconds === undefined && (mini === undefined || mini === REPS_37.length - 1)}
        onSaved={(v) => setCorrected((c) => ({ id, ...v, n: (c?.n ?? 0) + 1 }))}
        onClose={() => setEditing(undefined)}
      />
    )
  }

  return (
    <article ref={cardRef} className={done ? 'card active done' : 'card active'} aria-label={exercise?.name}>
      <header className="card-head">
        <h3>{exercise?.name ?? '…'}</h3>
        <CoachButton
          small
          label=""
          topic={() => exerciseTopic(sessionId, exerciseId, exercise?.name ?? 'Übung', planId)}
        />
        <ExerciseMenu name={exercise?.name ?? 'Übung'} items={menu} />
      </header>
      {target && (
        <p className="target-progress">
          {done && <Icon name="check" size={14} />}
          {method37 ? (
            `3/7 · ${Math.min(round, target.sets)} von ${target.sets} ${target.sets === 1 ? 'Serie' : 'Serien'}`
          ) : (
            <>
              {working.length} von {target.sets} {target.sets === 1 ? 'Satz' : 'Sätzen'} · {topset ? 'mit Top-Set · ' : ''}
              {timed ? `${range.min}–${range.max} s` : `${target.repMin}–${target.repMax} Wdh.`}
            </>
          )}
        </p>
      )}
      {superset?.partner && (
        <p className="superset-line small">
          <Icon name="link" size={16} />
          <span>Supersatz mit {superset.partner}: ohne Pause wechseln</span>
        </p>
      )}
      {exercise && (exercise.note || noteOpen) && (
        <ExerciseNote exercise={exercise} startOpen={noteOpen} onClose={() => setNoteOpen(false)} />
      )}
      {replaced && <p className="muted small">Heute statt {replaced.name}</p>}
      {lastWorking && lastWorking.length > 0 && (
        <p className="muted small">
          Letztes Mal:{' '}
          {lastWorking.every((s) => s.scheme === '3-7')
            ? format37(lastWorking)
            : compactSets(lastWorking)}
        </p>
      )}
      {suggestion && (
        <p className={`coach-hint ${suggestion.kind}`}>
          <strong>Coach:</strong> {suggestion.text}
        </p>
      )}
      {exercise && working.length === 0 && last !== undefined && history !== undefined && (
        <WarmupBox
          sessionId={sessionId}
          exercise={exercise}
          target={target}
          workKg={initialWeight}
          stepKg={stepKg}
        />
      )}
      {method37 && <Rounds37 working={working} rounds={target!.sets} onEdit={setEditing} />}
      {method37 && editing && working.some((s) => s.id === editing) && editForm(editing)}
      {sets.some((s) => !method37 || s.warmup) && (
        <ol className="sets" aria-label="Erledigte Sätze">
          {sets.map((s, i) => {
            if (method37 && !s.warmup) return null
            const label = labels[i]
            if (s.id === editing)
              return (
                <li key={s.id} className="editing">
                  {editForm(s.id)}
                </li>
              )
            return (
              <li key={s.id} className={s.warmup ? 'warmup' : undefined}>
                <span className="set-no" aria-label={s.warmup ? 'Aufwärmsatz' : `Satz ${label}`}>
                  {label}
                </span>
                <button
                  type="button"
                  className="set-val set-edit"
                  aria-label={`${s.warmup ? 'Aufwärmsatz' : `Satz ${label}`} mit ${formatSet(s)} ändern`}
                  onClick={() => setEditing(s.id)}
                >
                  <span>
                    {formatSet(s)}
                    {s.rir !== undefined && <span className="muted"> · {formatReserve(s.rir)}</span>}
                  </span>
                  <Icon name="edit" size={16} />
                </button>
                <button className="icon-button" aria-label={`${s.warmup ? 'Aufwärmsatz' : `Satz ${label}`} löschen`} onClick={() => removeSet(s)}>
                  <Icon name="x" size={18} />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      {/* Beim Korrigieren ausgeblendet, sonst stünden zwei Speichern-Knöpfe übereinander */}
      <div className="entry-form" hidden={sets.some((s) => s.id === editing)}>
      {exercise && last !== undefined && history !== undefined && (
        <EntryForm
          key={`${method37 ? `37-${sets.length}` : working.length === 0 ? `first-${sets.length}` : topset && working.length === 1 ? `backoff-${topKg}` : 'next'}-${fixed?.n ?? 0}`}
          exercise={exercise}
          initialWeight={initialWeight}
          initialReps={initialReps}
          timed={timed}
          initialSeconds={initialSeconds}
          onHoldStart={onHoldStart}
          onWeightChange={setChosenKg}
          setNumber={working.length + 1}
          index37={method37 ? working.length : undefined}
          plannedLeft={target && !method37 ? Math.max(0, target.sets - working.length) : 0}
          topset={topset ? (working.length === 0 ? 'pending' : 'done') : undefined}
          backoffPercent={target?.backoffPercent ?? 10}
          rirTarget={target?.rirTarget}
          onSave={async (weightKg, amount, rir) => {
            const value = timed ? { reps: 0, seconds: amount } : { reps: amount }
            await addSet({ sessionId, exerciseId, weightKg, ...value, rir, scheme: method37 ? '3-7' : undefined })
            tick()
            setChosenKg(undefined)
            onSetSaved(
              method37 ? restAfter(working.length, target!.restSeconds) : (target?.restSeconds ?? 90),
              planned > 0 && working.length + 1 >= planned,
            )
          }}
        />
      )}
      </div>
    </article>
  )
}

/** Serien der 3/7-Methode: je Serie fünf Felder mit 3 bis 7 Wdh., erledigte sind gefüllt. */
function Rounds37({ working, rounds, onEdit }: { working: SetEntry[]; rounds: number; onEdit: (id: string) => void }) {
  const size = REPS_37.length
  const shown = Math.max(rounds, Math.ceil(working.length / size))
  const last = working.at(-1)
  return (
    <div className="rounds-37">
      {Array.from({ length: shown }, (_, r) => (
        <div key={r} className="round-37" role="group" aria-label={`Serie ${r + 1}`}>
          <span className="muted small">Serie {r + 1}</span>
          {REPS_37.map((goal, i) => {
            const index = r * size + i
            const s = working[index]
            const state = s ? (s.reps < goal ? 'short' : 'ok') : index === working.length ? 'next' : 'open'
            const text = s
              ? `${s.reps} von ${goal} Wdh. mit ${fmt(s.weightKg)} kg`
              : `${goal} Wdh. ${state === 'next' ? 'als Nächstes' : 'offen'}`
            if (s)
              return (
                <button key={i} type="button" className={`mini-37 ${state}`} aria-label={`${text}, ändern`} onClick={() => onEdit(s.id)}>
                  {s.reps}
                </button>
              )
            return (
              <span key={i} className={`mini-37 ${state}`} role="img" aria-label={text}>
                {goal}
              </span>
            )
          })}
        </div>
      ))}
      {last && (
        <button className="link small" onClick={() => removeSet(last)}>
          Letzten Teilsatz löschen
        </button>
      )}
    </div>
  )
}

const BARS = [0, 5, 7.5, 10, 12.5, 15, 17.5, 20, 25, 30]

/** Stange nur für diese Übung umstellen, etwa für die Multipresse. */
function BarSelect({ exercise, standardKg }: { exercise: Exercise; standardKg: number }) {
  return (
    <select
      className="bar-select"
      aria-label={`Stange bei ${exercise.name}`}
      value={exercise.barKg ?? 'standard'}
      onChange={(e) => void setExerciseBar(exercise.id, e.target.value === 'standard' ? undefined : Number(e.target.value))}
    >
      <option value="standard">Stange {fmt(standardKg)} kg</option>
      {BARS.filter((kg) => kg !== standardKg || kg === exercise.barKg).map((kg) => (
        <option key={kg} value={kg}>
          Stange {fmt(kg)} kg
        </option>
      ))}
    </select>
  )
}

function EntryForm(props: {
  exercise?: Exercise
  initialWeight: number
  initialReps: number
  /** Übung auf Zeit: Sekunden statt Wiederholungen, mit Stoppuhr */
  timed: boolean
  initialSeconds: number
  onHoldStart?: () => void
  onWeightChange?: (weightKg: number) => void
  setNumber: number
  /** 3/7-Methode: Index des nächsten Teilsatzes in diesem Training */
  index37?: number
  plannedLeft: number
  /** Top-Set-Schema: pending = Top-Set steht noch aus, done = nur noch Back-off-Sätze */
  topset?: 'pending' | 'done'
  backoffPercent?: number
  rirTarget?: number
  /** amount: Wiederholungen, bei Übungen auf Zeit Sekunden */
  onSave: (weightKg: number, amount: number, rir: number | undefined) => Promise<void>
}) {
  const settings = useSettings()
  const [weight, setWeight] = useState(props.initialWeight)
  const [reps, setReps] = useState(props.initialReps)
  const [seconds, setSeconds] = useState(props.initialSeconds)
  const [holding, setHolding] = useState(false)
  const [rir, setRir] = useState<number | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  const step =
    settings.weightStep === 'auto' ? increment(props.exercise?.equipment, props.exercise?.muscleGroup) || EXTRA_STEP : settings.weightStep
  // Innerhalb einer 3/7-Serie sind nur 15 s Zeit: RIR nur nach dem letzten Teilsatz
  const mini = props.index37 === undefined ? undefined : props.index37 % REPS_37.length
  const isBarbell = props.exercise?.equipment === 'Langhantel'
  const barKg = props.exercise?.barKg ?? settings.barKg
  const plates = isBarbell ? platesPerSide(weight, barKg, settings.plates) : undefined

  const amount = props.timed ? Math.round(seconds) : reps
  const text = (kg: number) => formatSet(props.timed ? { weightKg: kg, reps: 0, seconds: amount } : { weightKg: kg, reps })

  const times = (n: number, kg: number) => (n > 1 ? `${n} × ${text(kg)}` : text(kg))
  const plannedText =
    props.topset === 'pending'
      ? `Top-Set ${text(weight)}${props.plannedLeft > 1 ? `, dann ${times(props.plannedLeft - 1, backoffWeight(weight, props.backoffPercent, step))}` : ''}`
      : times(props.plannedLeft, weight)

  async function save() {
    if (amount <= 0 || saving || holding) return
    setSaving(true)
    try {
      await props.onSave(weight, amount, rir)
      setRir(undefined)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {props.plannedLeft > 0 && (
        <p className="planned small muted">
          Noch geplant: <strong>{plannedText}</strong>
        </p>
      )}
      <div className="entry">
        <Stepper
          label={props.exercise?.equipment === 'Körpergewicht' ? 'Zusatz kg' : 'Gewicht'}
          unit="kg"
          value={weight}
          step={step}
          onChange={(kg) => {
            setWeight(kg)
            props.onWeightChange?.(kg)
          }}
        />
        {props.timed ? (
          <Stepper label="Sekunden" value={seconds} step={5} min={1} onChange={setSeconds} />
        ) : (
          <Stepper label="Wdh." value={reps} step={1} min={1} onChange={setReps} />
        )}
      </div>
      {props.timed && (
        <HoldTimer
          goal={amount}
          running={holding}
          onStart={() => {
            setHolding(true)
            props.onHoldStart?.()
          }}
          onStop={(held) => {
            setHolding(false)
            if (held !== undefined) setSeconds(held)
          }}
        />
      )}
      {plates && props.exercise && (
        <div className="plates small">
          <div className="plates-row">
          {weight <= barKg ? (
              <span className="muted">{barKg > 0 ? 'Leere Stange' : 'Keine Scheiben'}</span>
            ) : (
            <>
              <span className="muted plates-label">Scheiben je Seite</span>
              {plates.plates.map((p, i) => (
                <span key={i} className="plate" data-kg={p}>
                  {fmt(p)}
                </span>
              ))}
              {plates.rest > 0 && <span className="muted">+ {fmt(plates.rest)} kg nicht steckbar</span>}
            </>
          )}
          </div>
          <BarSelect exercise={props.exercise} standardKg={settings.barKg} />
        </div>
      )}
      {!props.timed && (mini === undefined || mini === REPS_37.length - 1) && (
        <ReserveChips value={rir} goal={props.rirTarget} onChange={setRir} />
      )}
      <button className="big-button save-button" onClick={save} disabled={saving || holding}>
        <span>{mini !== undefined ? `${reps} Wdh. speichern` : `Satz ${props.setNumber} speichern`}</span>
        <span className="save-values">{text(weight)}</span>
      </button>
    </>
  )
}
