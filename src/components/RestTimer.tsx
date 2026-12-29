import { useEffect, useState } from 'react'
import { chime } from '../lib/feedback'
import { useSettings } from '../lib/settings'

interface Props {
  /** Zeitpunkt, an dem die Pause begonnen hat (ms) */
  startedAt: number
  seconds: number
  onAdjust: (deltaSeconds: number) => void
  onDone: () => void
}

/** Pausentimer nach einem Satz. Läuft über Zeitstempel, damit er auch nach dem Sperren des iPhones stimmt. */
export default function RestTimer({ startedAt, seconds, onAdjust, onDone }: Props) {
  const { sound } = useSettings()
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [])
  const left = Math.max(0, Math.ceil(seconds - (nowMs - startedAt) / 1000))
  const over = left === 0
  // War die Pause beim Zurückkehren auf die Seite schon vorbei, kommt kein verspäteter Ton
  const [overAtStart] = useState(over)
  useEffect(() => {
    if (over && sound && !overAtStart) chime()
  }, [over, sound, overAtStart])
  const mm = Math.floor(left / 60)
  const ss = String(left % 60).padStart(2, '0')
  const pct = Math.min(100, ((nowMs - startedAt) / 1000 / seconds) * 100)
  return (
    <div className={over ? 'rest done' : 'rest'} role="timer" aria-live={over ? 'assertive' : 'off'}>
      <div className="rest-bar" style={{ width: `${pct}%` }} />
      <span className="rest-text">{over ? 'Pause vorbei' : `Pause ${mm}:${ss}`}</span>
      <span className="rest-actions">
        {!over && (
          <>
            <button className="rest-adjust" aria-label="Pause 15 Sekunden kürzer" onClick={() => onAdjust(-15)}>
              −15
            </button>
            <button className="rest-adjust" aria-label="Pause 15 Sekunden länger" onClick={() => onAdjust(15)}>
              +15
            </button>
          </>
        )}
        <button className="link" onClick={onDone}>
          {over ? 'OK' : 'Weiter'}
        </button>
      </span>
    </div>
  )
}
