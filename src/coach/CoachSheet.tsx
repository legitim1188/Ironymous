import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import { loadConfig } from '../sync/sync'
import CoachChat from './CoachChat'
import { closeCoach, useCoach } from './store'

/** Coach-Fenster über der aktuellen Seite (Training, Pläne). Teilt den Verlauf mit der Coach-Seite. */
export default function CoachSheet() {
  const { sheet } = useCoach()

  useEffect(() => {
    if (!sheet) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeCoach()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])

  if (!sheet) return null
  const paired = loadConfig() !== null

  return (
    <div className="coach-backdrop" onClick={closeCoach}>
      <div
        className="sheet coach-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="coach-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head coach-sheet-head">
          <Icon name="coach" />
          <div className="coach-sheet-title">
            <h3 id="coach-sheet-title">Coach</h3>
            <span className="muted small">{sheet.label}</span>
          </div>
          <button className="icon-button neutral" aria-label="Coach schließen" onClick={closeCoach}>
            <Icon name="x" />
          </button>
        </div>
        <div className="coach-sheet-body">
          {!paired ? (
            <p className="card">
              Der Coach nutzt deine Sync-Kennung. Richte zuerst unter{' '}
              <Link to="/daten" onClick={closeCoach}>
                Daten
              </Link>{' '}
              den Sync ein.
            </p>
          ) : (
            <CoachChat topic={sheet} quick={sheet.quick} compact />
          )}
          <p className="muted small">
            <Link to="/coach" onClick={closeCoach}>
              Ganzes Gespräch auf der Coach-Seite
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
