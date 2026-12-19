import { useMemo } from 'react'
import { useSettings } from './settings'

/** Diagrammfarben aus den CSS-Variablen, damit sie zum hellen und dunklen Modus passen. */
export function useChartColors() {
  const { theme } = useSettings()
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement)
    const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    return {
      accent: v('--accent', '#3ddc84'),
      second: v('--info', '#6ea8ff'),
      grid: v('--line', '#262b33'),
      axis: v('--muted', '#8b93a1'),
      tooltip: { background: v('--panel-2', '#1c2027'), border: `1px solid ${v('--line-strong', '#353b45')}`, borderRadius: 10, color: v('--text', '#f4f5f7') },
      cursor: v('--hover', 'rgba(255,255,255,0.04)'),
    }
    // theme und die aufgelöste Systemeinstellung bestimmen die Variablen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, document.documentElement.dataset.theme])
}
