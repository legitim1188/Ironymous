import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import TrainingPage from './pages/TrainingPage'
import DashboardPage from './pages/DashboardPage'
import ExercisesPage from './pages/ExercisesPage'
import DataPage from './pages/DataPage'
import PlansPage from './pages/PlansPage'
import HistoryPage from './pages/HistoryPage'
import { useIsDesktop } from './lib/useIsDesktop'

const NAV = [
  { to: '/training', label: 'Training' },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/verlauf', label: 'Verlauf' },
  { to: '/plaene', label: 'Pläne' },
  { to: '/uebungen', label: 'Übungen' },
  { to: '/daten', label: 'Daten' },
]

export default function App() {
  const isDesktop = useIsDesktop()
  return (
    <div className="shell">
      <nav className="nav" aria-label="Hauptnavigation">
        <span className="brand">Ironymous</span>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
            {n.label}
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
          <Route path="/uebungen" element={<ExercisesPage />} />
          <Route path="/daten" element={<DataPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}
