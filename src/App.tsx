import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import TrainingPage from './pages/TrainingPage'
import DashboardPage from './pages/DashboardPage'
import ExercisesPage from './pages/ExercisesPage'
import DataPage from './pages/DataPage'
import PlansPage from './pages/PlansPage'
import HistoryPage from './pages/HistoryPage'
import CoachPage from './pages/CoachPage'
import { useIsDesktop } from './lib/useIsDesktop'
import Icon, { type IconName } from './components/Icon'

const NAV: { to: string; label: string; icon: IconName; desktopOnly?: boolean }[] = [
  { to: '/training', label: 'Training', icon: 'training' },
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/verlauf', label: 'Verlauf', icon: 'history' },
  { to: '/plaene', label: 'Pläne', icon: 'plans' },
  { to: '/coach', label: 'Coach', icon: 'coach' },
  // Übungsverwaltung ist Laptop-Sache, auf dem iPhone bleibt die Leiste übersichtlich
  { to: '/uebungen', label: 'Übungen', icon: 'exercises', desktopOnly: true },
  { to: '/daten', label: 'Daten', icon: 'data' },
]

export default function App() {
  const isDesktop = useIsDesktop()
  return (
    <div className="shell">
      <nav className="nav" aria-label="Hauptnavigation">
        <span className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          Ironymous
        </span>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}${n.desktopOnly ? ' desktop-only' : ''}`}
          >
            <Icon name={n.icon} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
      <main className="content">
        <Routes>
          {/* iPhone startet im Training, Laptop im Dashboard */}
          <Route path="/" element={<Navigate to={isDesktop ? '/dashboard' : '/training'} replace />} />
          <Route path="/training" element={<TrainingPage />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/verlauf" element={<HistoryPage />} />
          <Route path="/plaene" element={<PlansPage />} />
          <Route path="/coach" element={<CoachPage />} />
          <Route path="/uebungen" element={<ExercisesPage />} />
          <Route path="/daten" element={<DataPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
