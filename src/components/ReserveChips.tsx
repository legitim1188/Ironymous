/** Wie viele Wiederholungen noch gegangen wären (RIR). Nochmal antippen nimmt die Angabe zurück. */
export default function ReserveChips({ value, goal, onChange }: { value?: number; goal?: number; onChange: (v: number | undefined) => void }) {
  return (
    <div className="rir" role="group" aria-label="Wie viele Wiederholungen wären noch gegangen?">
      <p className="muted small" aria-hidden="true">
        Wie viele Wdh. wären noch gegangen?{goal !== undefined ? ` Ziel: ${goal}` : ''}
      </p>
      {[0, 1, 2, 3, 4].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={value === n}
          aria-label={`${n}${n === 4 ? ' oder mehr' : ''} Wiederholungen in Reserve`}
          className={value === n ? 'chip active' : 'chip'}
          onClick={() => onChange(value === n ? undefined : n)}
        >
          {n}
          {n === 4 ? '+' : ''}
        </button>
      ))}
    </div>
  )
}
