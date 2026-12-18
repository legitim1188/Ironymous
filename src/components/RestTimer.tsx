import { useEffect, useState } from 'react'

interface Props {
  /** Zeitpunkt, an dem die Pause begonnen hat (ms) */
  startedAt: number
  seconds: number
  onDone: () => void
}

/** Pausentimer nach einem Satz. Läuft über Zeitstempel, damit er auch nach dem Sperren des iPhones stimmt. */
export default function RestTimer({ startedAt, seconds, onDone }: Props) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [])
  const left = Math.max(0, Math.ceil(seconds - (nowMs - startedAt) / 1000))
  useEffect(() => {
    if (left === 0) {
      navigator.vibrate?.(300)
    }
  }, [left])
  const mm = Math.floor(left / 60)
  const ss = String(left % 60).padStart(2, '0')
  const pct = Math.min(100, ((nowMs - startedAt) / 1000 / seconds) * 100)
  return (
    <div className={left === 0 ? 'rest done' : 'rest'} role="timer" aria-live="polite">
      <div className="rest-bar" style={{ width: `${pct}%` }} />
      <span className="rest-text">{left === 0 ? 'Pause vorbei' : `Pause ${mm}:${ss}`}</span>
      <button className="link" onClick={onDone}>
        {left === 0 ? 'OK' : 'Überspringen'}
      </button>
    </div>
  )
}
