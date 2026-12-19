import Icon, { type IconName } from '../components/Icon'
import type { ReactNode } from 'react'

/** Platzhalter, solange Daten aus der lokalen Datenbank geladen werden. */
export function Skeleton({ rows = 3, title = true }: { rows?: number; title?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Wird geladen">
      {title && <div className="skeleton skeleton-title" />}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton skeleton-card" />
      ))}
    </div>
  )
}

/** Leerer Zustand mit kurzer Erklärung und optionaler Aktion. */
export function EmptyState({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={28} />
      </span>
      <h3>{title}</h3>
      {children && <div className="muted">{children}</div>}
    </div>
  )
}
