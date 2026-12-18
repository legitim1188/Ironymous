interface Props {
  label: string
  value: number
  step: number
  min?: number
  unit?: string
  onChange: (v: number) => void
}

/** Zahlenfeld mit großen Plus/Minus-Knöpfen für die Bedienung im Gym. */
export default function Stepper({ label, value, step, min = 0, unit, onChange }: Props) {
  const set = (v: number) => onChange(Math.max(min, Math.round(v * 100) / 100))
  return (
    <div className="stepper">
      <span className="stepper-label">{label}</span>
      <div className="stepper-row">
        <button type="button" className="secondary" aria-label={`${label} verringern`} onClick={() => set(value - step)}>
          −
        </button>
        <input
          inputMode="decimal"
          aria-label={label}
          value={Number.isFinite(value) ? String(value).replace('.', ',') : ''}
          onChange={(e) => {
            const v = parseFloat(e.target.value.replace(',', '.'))
            onChange(Number.isFinite(v) ? v : 0)
          }}
        />
        <button type="button" className="secondary" aria-label={`${label} erhöhen`} onClick={() => set(value + step)}>
          +
        </button>
      </div>
      {unit && <span className="muted stepper-unit">{unit}</span>}
    </div>
  )
}
