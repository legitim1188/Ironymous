import type { ExerciseTarget } from '../db/types'

/**
 * Supersatz: zwei Übungen im Wechsel, Pause erst nach beiden. Im Plan verbindet beide dieselbe
 * Kennung (`superset`), im Training stehen die Paare in `Session.supersets`.
 */
export type Pair = [string, string]

/** Vollständige Paare in der Reihenfolge der Übungen. Die 3/7-Methode hat eigene Pausen und passt nicht dazu. */
export function supersetPairs(targets: Pick<ExerciseTarget, 'exerciseId' | 'superset' | 'scheme'>[]): Pair[] {
  const groups = new Map<string, string[]>()
  for (const t of targets) {
    if (!t.superset || t.scheme === '3-7') continue
    groups.set(t.superset, [...(groups.get(t.superset) ?? []), t.exerciseId])
  }
  return [...groups.values()].filter((g): g is Pair => g.length === 2)
}

export function partnerOf(pairs: Pair[] | undefined, id: string): string | undefined {
  const p = pairs?.find((x) => x.includes(id))
  return p && (p[0] === id ? p[1] : p[0])
}

export const replaceInPairs = (pairs: Pair[] = [], oldId: string, newId: string): Pair[] =>
  pairs.map(([a, b]) => [a === oldId ? newId : a, b === oldId ? newId : b])

export interface SupersetSide {
  id: string
  done: number
  /** Geplante Sätze, 0 = ohne Vorgabe */
  planned: number
}

/**
 * Wie es nach einem Satz weitergeht. `saved` und `partner` enthalten den gerade gespeicherten Satz schon.
 * rest: Pause ja/nein. next: Übung, die aufklappt, oder null, wenn beide fertig sind.
 */
export function afterSupersetSet(saved: SupersetSide, partner: SupersetSide, order: string[]): { rest: boolean; next: string | null } {
  const open = (s: SupersetSide) => s.planned === 0 || s.done < s.planned
  // Partner liegt zurück: ohne Pause wechseln
  if (open(partner) && partner.done < saved.done) return { rest: false, next: partner.id }
  const left = [saved, partner].filter(open)
  if (left.length === 0) return { rest: true, next: null }
  // Neue Runde: zuerst, wer weniger Sätze hat, sonst die Übung, die im Training vorne steht
  left.sort((a, b) => a.done - b.done || order.indexOf(a.id) - order.indexOf(b.id))
  return { rest: true, next: left[0].id }
}
