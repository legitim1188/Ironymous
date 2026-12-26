import { useEffect } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import TrainingPage from './pages/TrainingPage'
import DashboardPage from './pages/DashboardPage'
import ExercisesPage from './pages/ExercisesPage'
import DataPage from './pages/DataPage'
import PlansPage from './pages/PlansPage'
import HistoryPage from './pages/HistoryPage'
import CoachPage from './pages/CoachPage'
import MorePage from './pages/MorePage'
import SettingsPage from './pages/SettingsPage'
import { useIsDesktop } from './lib/useIsDesktop'
import { useSettings } from './lib/settings'
import Icon from './components/Icon'
import { NAV } from './nav'
import { OverlayHost } from './ui/OverlayHost'
import CoachSheet from './coach/CoachSheet'

const MORE_ROUTES = ['/mehr', '/plaene', '/uebungen', '/daten', '/einstellungen']

function useTheme() {
  const { theme } = useSettings()
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const resolved = theme === 'system' ? (mq.matches ? 'light' : 'dark') : theme
      document.documentElement.dataset.theme = resolved
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'light' ? '#f6f7f9' : '#0b0d10')
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}

export default function App() {
  const isDesktop = useIsDesktop()
  useTheme()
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
            className={({ isActive }) => {
              // „Mehr“ bleibt aktiv, solange man auf einer seiner Unterseiten ist
              const active = isActive || (n.phoneOnly && MORE_ROUTES.some((r) => location.pathname.startsWith(r)))
              return `nav-link${active ? ' active' : ''}${n.desktopOnly ? ' desktop-only' : ''}${n.phoneOnly ? ' phone-only' : ''}`
            }}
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
          <Route path="/verlauf/koerper" element={<HistoryPage view="koerper" />} />
          <Route path="/plaene" element={<PlansPage />} />
          <Route path="/coach" element={<CoachPage />} />
          <Route path="/uebungen" element={<ExercisesPage />} />
          <Route path="/daten" element={<DataPage />} />
          <Route path="/einstellungen" element={<SettingsPage />} />
          <Route path="/mehr" element={isDesktop ? <Navigate to="/plaene" replace /> : <MorePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <CoachSheet />
      <OverlayHost />
    </div>
  )
}
