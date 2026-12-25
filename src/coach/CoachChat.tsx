import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { loadConfig } from '../sync/sync'
import { applyAllCoachProposals, applyCoachProposal, sendToCoach, useCoach, type CoachTopic } from './store'
import type { Proposal } from './client'

const fmt = (n: number) => n.toLocaleString('de-DE')

const range = (min: number, max: number) => (min === max ? `${min}` : `${min}–${max}`)
const proposalRange = (p: Proposal) => (p.secMax && p.secMax > 0 ? `${range(p.secMin || p.secMax, p.secMax)} s` : range(p.repMin, p.repMax))

/**
 * Gesprächsverlauf mit Eingabefeld. Wird auf der Coach-Seite und im Coach-Fenster genutzt.
 * Mit `topic` geht der Kontext der Stelle (Training, Plan) bei jeder Frage mit.
 */
export default function CoachChat({ topic, quick, compact }: { topic?: CoachTopic | null; quick: string[]; compact?: boolean }) {
  const { messages, busy, error, choices } = useCoach()
  const [input, setInput] = useState('')
  // „Als neuen Plan anlegen“: für welche Antwort, mit welchem Namen
  const [newPlan, setNewPlan] = useState<{ msg: number; name: string } | null>(null)
  const paired = loadConfig() !== null
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [messages.length, busy])

  async function send(text: string) {
    if (!text.trim() || busy) return
    setInput('')
    const ok = await sendToCoach(text, topic)
    if (!ok) setInput(text)
  }

  // Im Fenster nur die letzten Nachrichten; der ganze Verlauf steht auf der Coach-Seite
  const shown = compact ? messages.slice(-6) : messages
  const offset = messages.length - shown.length

  return (
    <>
      <div className="coach-chat" aria-live="polite">
        {(messages.length === 0 || (compact && !messages.some((m) => m.topic === topic?.label))) && (
          <div className="chips">
            {quick.map((q) => (
              <button key={q} className="secondary" disabled={!paired || busy} onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        {compact && offset > 0 && <p className="muted small">… {offset} ältere Nachrichten auf der Coach-Seite</p>}
        {shown.map((m, k) => {
          const i = k + offset
          return (
            <div key={i} className={`bubble ${m.role}`}>
              {m.role === 'user' && m.topic && <span className="bubble-topic">{m.topic}</span>}
              {m.role === 'assistant' ? <Markdown text={m.content} /> : m.content}
              {m.proposals?.map((p, j) => (
                <div key={j} className="proposal">
                  <span className="proposal-text">
                    <span>
                      <strong>{p.exercise}</strong>
                      {(p.plan || p.day) && <> ({[p.plan?.trim() && `neuer Plan „${p.plan.trim()}“`, p.day].filter(Boolean).join(' · ')})</>}:{' '}
                      {p.scheme === '3-7'
                        ? `3/7-Methode, ${p.sets} ${p.sets === 1 ? 'Serie' : 'Serien'}`
                        : `${p.sets} × ${proposalRange(p)}`}
                      {p.targetWeightKg > 0 && <> mit {fmt(p.targetWeightKg)} kg</>}
                    </span>
                    {p.reason && <span className="muted small">{p.reason}</span>}
                    {p.appliedTo && <span className="muted small">Übernommen in {p.appliedTo}</span>}
                  </span>
                  {p.applied ? (
                    <span className="proposal-done small">Übernommen ✓</span>
                  ) : choices[`${i}-${j}`] ? (
                    <span className="proposal-choices">
                      <span className="muted small">Steht an mehreren Tagen. Wo übernehmen?</span>
                      {choices[`${i}-${j}`].map((c) => (
                        <button key={c.planExerciseId} className="secondary" onClick={() => void applyCoachProposal(i, j, p, c.planExerciseId)}>
                          {c.label}
                        </button>
                      ))}
                    </span>
                  ) : (
                    <button onClick={() => void applyCoachProposal(i, j, p)}>Übernehmen</button>
                  )}
                </div>
              ))}
              {(m.proposals?.some((p) => !p.applied) ?? false) &&
                (newPlan?.msg === i ? (
                  <form
                    className="proposal-all"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!newPlan.name.trim()) return
                      void applyAllCoachProposals(i, newPlan.name)
                      setNewPlan(null)
                    }}
                  >
                    <input
                      aria-label="Name des neuen Plans"
                      value={newPlan.name}
                      autoFocus
                      onChange={(e) => setNewPlan({ msg: i, name: e.target.value })}
                    />
                    <button type="submit" disabled={!newPlan.name.trim()}>
                      Anlegen
                    </button>
                    <button type="button" className="secondary" onClick={() => setNewPlan(null)}>
                      Abbrechen
                    </button>
                  </form>
                ) : (
                  <div className="proposal-all">
                    <button
                      className="secondary"
                      onClick={() => setNewPlan({ msg: i, name: m.proposals?.find((p) => p.plan?.trim())?.plan?.trim() ?? 'Neuer Plan' })}
                    >
                      Als neuen Plan anlegen
                    </button>
                    {(m.proposals?.filter((p) => !p.applied).length ?? 0) > 1 && (
                      <button className="secondary" onClick={() => void applyAllCoachProposals(i)}>
                        Alle {m.proposals!.filter((p) => !p.applied).length} übernehmen
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )
        })}
        {busy && <div className="bubble assistant muted">Coach denkt nach …</div>}
        <div ref={endRef} />
      </div>

      {error && <p className="error">{error}</p>}

      <form
        className="coach-form"
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <textarea
          value={input}
          aria-label="Frage an den Coach"
          placeholder="Frag deinen Coach …"
          disabled={!paired}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(input)
            }
          }}
        />
        <button type="submit" disabled={!paired || busy || !input.trim()}>
          Senden
        </button>
      </form>
    </>
  )
}

/** Sehr kleiner Markdown-Renderer (Absätze, Listen, fett). Erzeugt nur React-Elemente, kein HTML. */
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/)
  return (
    <>
      {blocks.map((block, i) => {
        const lines = block.split('\n')
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0])
          const items = lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>)
          return ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
        }
        const heading = /^#{1,4}\s+(.*)$/.exec(lines[0])
        if (heading && lines.length === 1) return <h3 key={i}>{inline(heading[1])}</h3>
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l.replace(/^#{1,4}\s+/, ''))}
              </Fragment>
            ))}
          </p>
        )
      })}
    </>
  )
}

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  )
}
