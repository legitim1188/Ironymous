import { useSyncExternalStore } from 'react'
import { applyProposal, askCoach, loadChat, saveChat, type ChatMessage, type Proposal } from './client'

/**
 * Ein gemeinsames Coach-Gespräch für die ganze App: die Coach-Seite und das Coach-Fenster
 * (aus Training und Plänen) zeigen denselben Verlauf. Eine laufende Anfrage läuft weiter,
 * auch wenn das Fenster geschlossen oder die Seite gewechselt wird.
 */

/** Woraus das Coach-Fenster geöffnet wurde. */
export interface CoachTopic {
  /** Kurze Anzeige, z. B. „Training · Bankdrücken“ */
  label: string
  /** Baut den anonymen Kontext erst beim Senden (damit er aktuell ist) */
  context: () => Promise<string>
  /** Vorschläge nur in diesen Plan übernehmen */
  planId?: string
  /** Schnellfragen für diese Stelle */
  quick: string[]
}

interface State {
  messages: ChatMessage[]
  busy: boolean
  error: string
  budget?: { usedUsd: number; limitUsd: number }
  /** Offenes Coach-Fenster, sonst null */
  sheet: CoachTopic | null
}

let state: State = { messages: loadChat(), busy: false, error: '', sheet: null }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  if ('messages' in patch) saveChat(state.messages)
  listeners.forEach((l) => l())
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export const useCoach = () => useSyncExternalStore(subscribe, () => state)
export const getCoachState = () => state

export function openCoach(topic: CoachTopic) {
  set({ sheet: topic, error: '' })
}
export function closeCoach() {
  set({ sheet: null })
}
export function clearChat() {
  set({ messages: [], error: '' })
}
export function setCoachError(error: string) {
  set({ error })
}

/** Stellt eine Frage. Gibt false zurück, wenn sie nicht ankam (Text bleibt dann beim Aufrufer). */
export async function sendToCoach(text: string, topic?: CoachTopic | null): Promise<boolean> {
  const question = text.trim()
  if (!question || state.busy) return false
  const before = state.messages
  let msg: ChatMessage = { role: 'user', content: question }
  if (topic) {
    const context = await topic.context().catch(() => '')
    msg = { ...msg, topic: topic.label, context: context || undefined, planId: topic.planId }
  }
  const next = [...before, msg]
  set({ messages: next, busy: true, error: '' })
  try {
    const res = await askCoach(next)
    set({
      messages: [...next, { role: 'assistant', content: res.reply, proposals: res.proposals, planId: msg.planId }],
      busy: false,
      budget: res.budget ?? state.budget,
    })
    return true
  } catch (e) {
    set({ messages: before, busy: false, error: e instanceof Error ? e.message : String(e) })
    return false
  }
}

/** Übernimmt einen Vorschlag; bei einer Frage aus einem Plan nur in diesen Plan. */
export async function applyCoachProposal(msgIndex: number, propIndex: number, p: Proposal) {
  const planId = state.messages[msgIndex]?.planId
  const n = await applyProposal(p, undefined, planId)
  set({
    messages: state.messages.map((m, i) =>
      i === msgIndex ? { ...m, proposals: m.proposals?.map((x, j) => (j === propIndex ? { ...x, applied: n > 0 } : x)) } : m,
    ),
    error:
      n > 0
        ? ''
        : planId
          ? `„${p.exercise}“ steht nicht in diesem Plan. Füge die Übung zuerst dem Plan hinzu.`
          : `„${p.exercise}“ steht in keinem aktiven Plan. Lege die Übung unter „Pläne“ an.`,
  })
  return n
}
