import { useEffect, useRef, useState } from 'react'
import { chime, unlockAudio } from '../lib/feedback'
import { useSettings } from '../lib/settings'

/** Zeit, um nach dem Start in Position zu gehen */
const LEAD_MS = 5000

interface Props {
  /** Zielzeit in Sekunden: beim Erreichen kommt ein Signal, die Uhr läuft weiter */
  goal: number
  running: boolean
  onStart: () => void
  /** Gehaltene Sekunden, oder undefined bei Abbruch im Vorlauf */
  onStop: (seconds?: number) => void
}

/** Stoppuhr für Übungen auf Zeit. Läuft über Zeitstempel, damit sie auch nach dem Sperren des iPhones stimmt. */
export default function HoldTimer({ goal, running, onStart, onStop }: Props) {
  const { sound } = useSettings()
  const [beginAt, setBeginAt] = useState(0)
  const [nowMs, setNowMs] = useState(0)
  const signalled = useRef(false)
  const box = useRef<HTMLDivElement>(null)

  // Uhr und Stopp-Knopf sollen beim Halten ganz sichtbar sein, nicht hinter der Tab-Leiste
  useEffect(() => {
    if (running) box.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [running])

  useEffect(() => {
    if (!running) return
    const t = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(t)
  }, [running])

  const elapsed = (nowMs - beginAt) / 1000
  const reached = running && elapsed >= goal
  useEffect(() => {
    if (!reached || signalled.current) return
    signalled.current = true
    if (sound) chime()
  }, [reached, sound])

  if (!running) {
    return (
      <button
        type="button"
        className="big-button secondary"
        onClick={() => {
          unlockAudio()
          signalled.current = false
          const now = Date.now()
          setNowMs(now)
          setBeginAt(now + LEAD_MS)
          onStart()
        }}
      >
        Stoppuhr starten
      </button>
    )
  }

  const lead = elapsed < 0
  const s = Math.floor(Math.max(0, elapsed))
  return (
    <div ref={box} className={reached ? 'hold reached' : 'hold'}>
      <span className="hold-time" role="timer">
        {lead ? Math.ceil(-elapsed) : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}
      </span>
      <span className="small">{lead ? 'In Position gehen' : reached ? 'Ziel erreicht, halte weiter, wenn es geht' : `Ziel ${goal} s`}</span>
      <button
        type="button"
        className="big-button"
        onClick={() => {
          const held = Math.floor((Date.now() - beginAt) / 1000)
          onStop(held > 0 ? held : undefined)
        }}
      >
        {lead ? 'Abbrechen' : 'Stopp'}
      </button>
    </div>
  )
}
