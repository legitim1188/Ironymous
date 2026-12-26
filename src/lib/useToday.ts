import { useEffect, useState } from 'react'
import { toDateKey } from './body'

/** Heutiger Tag als JJJJ-MM-TT. Aktualisiert sich, wenn die App am nächsten Tag wieder in den Vordergrund kommt. */
export function useToday(): string {
  const [today, setToday] = useState(() => toDateKey(Date.now()))
  useEffect(() => {
    const check = () => setToday(toDateKey(Date.now()))
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  return today
}
