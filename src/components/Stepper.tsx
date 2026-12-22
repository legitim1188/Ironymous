import { useEffect, useRef, type MouseEvent } from 'react'

interface Props {
  label: string
  value: number
  step: number
  min?: number
  unit?: string
  onChange: (v: number) => void
}

/** Verzögerung, bis Gedrückthalten wiederholt, und Takt der Wiederholung (ms) */
const HOLD_DELAY = 400
const HOLD_EVERY = 90

/** Zahlenfeld mit großen Plus/Minus-Knöpfen für die Bedienung im Gym. Gedrückt halten zählt schnell weiter. */
export default function Stepper({ label, value, step, min = 0, unit, onChange }: Props) {
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  }, [value])
  const timer = useRef<number | undefined>(undefined)
  const repeated = useRef(false)

  const set = (v: number) => onChange(Math.max(min, Math.round(v * 100) / 100))
  const stop = () => {
    window.clearTimeout(timer.current)
    window.clearInterval(timer.current)
    timer.current = undefined
  }
  useEffect(() => stop, [])

  const hold = (dir: 1 | -1) => ({
    onPointerDown: () => {
      repeated.current = false
      stop()
      timer.current = window.setTimeout(() => {
        timer.current = window.setInterval(() => {
          repeated.current = true
          const next = Math.max(min, Math.round((latest.current + dir * step) * 100) / 100)
          latest.current = next
          onChange(next)
        }, HOLD_EVERY)
      }, HOLD_DELAY)
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClick: () => {
      // Nach dem Gedrückthalten nicht noch einen Schritt extra
      if (repeated.current) repeated.current = false
      else set(value + dir * step)
    },
  })

  return (
    <div className="stepper">
      <span className="stepper-label">{label}</span>
      <div className="stepper-row">
        <button type="button" className="secondary" aria-label={`${label} verringern`} {...hold(-1)}>
          −
        </button>
        <input
          inputMode="decimal"
          aria-label={label}
          value={Number.isFinite(value) ? String(value).replace('.', ',') : ''}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const v = parseFloat(e.target.value.replace(',', '.'))
            onChange(Number.isFinite(v) ? v : 0)
          }}
        />
        <button type="button" className="secondary" aria-label={`${label} erhöhen`} {...hold(1)}>
          +
        </button>
      </div>
      {unit && <span className="muted stepper-unit">{unit}</span>}
    </div>
  )
}
