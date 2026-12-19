import type { IconName } from './components/Icon'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  /** nur auf dem Laptop in der Seitenleiste; auf dem iPhone unter „Mehr“ */
  desktopOnly?: boolean
  /** nur auf dem iPhone in der Tab-Leiste */
  phoneOnly?: boolean
}

// iPhone: höchstens 5 Tabs (Apple HIG). Der Rest liegt unter „Mehr“.
export const NAV: NavItem[] = [
  { to: '/training', label: 'Training', icon: 'training' },
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/verlauf', label: 'Verlauf', icon: 'history' },
  { to: '/coach', label: 'Coach', icon: 'coach' },
  { to: '/plaene', label: 'Pläne', icon: 'plans', desktopOnly: true },
  { to: '/uebungen', label: 'Übungen', icon: 'exercises', desktopOnly: true },
  { to: '/daten', label: 'Daten', icon: 'data', desktopOnly: true },
  { to: '/einstellungen', label: 'Einstellungen', icon: 'settings', desktopOnly: true },
  { to: '/mehr', label: 'Mehr', icon: 'more', phoneOnly: true },
]

