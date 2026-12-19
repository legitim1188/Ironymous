import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { currentSummary } from '../coach/client'
import CoachChat from '../coach/CoachChat'
import { clearChat, useCoach } from '../coach/store'
import { loadConfig } from '../sync/sync'

const QUICK = [
  'Wie läuft mein Training? Was soll ich als Nächstes steigern?',
  'Passe meinen Plan für die nächsten Wochen an.',
  'Ist mein Volumen pro Muskelgruppe ausgewogen?',
]

const fmt = (n: number) => n.toLocaleString('de-DE')

/** KI-Coach: Chat mit anonymer Zusammenfassung, Planvorschläge zum Übernehmen. */
export default function CoachPage() {
  const { messages, budget } = useCoach()
  const [showSummary, setShowSummary] = useState(false)
  const summary = useLiveQuery(() => (showSummary ? currentSummary() : Promise.resolve('')), [showSummary])
  const paired = loadConfig() !== null

  return (
    <section className="coach">
      <h1>Coach</h1>
      <p className="muted">
        Der Coach sieht nur eine anonyme Zusammenfassung deiner Trainings: Übungen, Gewichte, Wiederholungen und deinen
        Plan. Keine Namen, keine Kennungen. Du erreichst ihn auch direkt im Training und in deinen Plänen.{' '}
        <button className="link" onClick={() => setShowSummary((v) => !v)}>
          {showSummary ? 'Zusammenfassung ausblenden' : 'Zusammenfassung ansehen'}
        </button>
      </p>
      {showSummary && <pre className="card small summary">{summary || '…'}</pre>}

      {!paired && (
        <p className="card">
          Der Coach nutzt deine Sync-Kennung, damit nur du ihn verwenden kannst. Richte zuerst unter{' '}
          <Link to="/daten">Daten</Link> den Sync ein.
        </p>
      )}

      <CoachChat quick={QUICK} />

      <p className="muted small">
        {messages.length > 0 && (
          <button className="link" onClick={clearChat}>
            Neues Gespräch
          </button>
        )}
        {budget && (
          <span>
            {' '}
            · Monatsbudget: {fmt(budget.usedUsd)} von {fmt(budget.limitUsd)} $
          </span>
        )}
      </p>
    </section>
  )
}
