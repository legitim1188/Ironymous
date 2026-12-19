import { useSyncExternalStore } from 'react'

/** Geräteeinstellungen. Liegen nur im localStorage dieses Geräts und werden nicht synchronisiert. */
export interface Settings {
  /** Schrittweite der Plus/Minus-Knöpfe beim Gewicht; 'auto' richtet sich nach dem Gerät der Übung */
  weightStep: 'auto' | 1 | 1.25 | 2.5 | 5
  /** Gewicht der Langhantelstange in kg */
  barKg: number
  /** Verfügbare Scheiben in kg (je Größe ausreichend viele angenommen) */
  plates: number[]
  theme: 'dark' | 'light' | 'system'
  /** Ton am Ende der Pause */
  sound: boolean
  /** Bildschirm während des Trainings anlassen */
  keepAwake: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  weightStep: 'auto',
  barKg: 20,
  plates: [25, 20, 15, 10, 5, 2.5, 1.25],
  theme: 'dark',
  sound: true,
  keepAwake: true,
}

const KEY = 'ironymous.settings'
const listeners = new Set<() => void>()
let cache: Settings | undefined

export function getSettings(): Settings {
  if (cache) return cache
  try {
    cache = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    cache = { ...DEFAULT_SETTINGS }
  }
  return cache!
}

export function updateSettings(changes: Partial<Settings>) {
  cache = { ...getSettings(), ...changes }
  localStorage.setItem(KEY, JSON.stringify(cache))
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, getSettings)
}

/** Scheiben pro Seite für ein Zielgewicht (gierig, größte zuerst). `rest` > 0, wenn es nicht genau aufgeht. */
export function platesPerSide(totalKg: number, barKg: number, plates: number[]): { plates: number[]; rest: number } {
  let side = (totalKg - barKg) / 2
  if (side <= 0) return { plates: [], rest: Math.max(0, side * 2) }
  const result: number[] = []
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) {
      result.push(p)
      side -= p
    }
  }
  return { plates: result, rest: Math.round(side * 2 * 100) / 100 }
}
