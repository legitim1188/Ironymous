import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { askCoach, applyProposal, currentSummary, loadChat, saveChat, type ChatMessage, type Proposal, type ProposalTarget } from '../coach/client'
import { loadConfig } from '../sync/sync'

const QUICK = [
  'Wie läuft mein Training? Was soll ich als Nächstes steigern?',
  'Passe meinen Plan für die nächsten Wochen an.',
  'Ist mein Volumen pro Muskelgruppe ausgewogen?',
]

const fmt = (n: number) => n.toLocaleString('de-DE')

/** KI-Coach: Chat mit anonymer Zusammenfassung, Planvorschläge zum Übernehmen. */
export default function CoachPage() {
  const [messages, setMessages] = useState<ChatMessage[]>(loadChat)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [budget, setBudget] = useState<{ usedUsd: number; limitUsd: number }>()
  const [showSummary, setShowSummary] = useState(false)
  const [choices, setChoices] = useState<Record<string, ProposalTarget[]>>({})
  const summary = useLiveQuery(() => (showSummary ? currentSummary() : Promise.resolve('')), [showSummary])
  const paired = loadConfig() !== null
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    saveChat(messages)
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [messages])

  async function send(text: string) {
    const question = text.trim()
    if (!question || busy) return
    const next: ChatMessage[] = [...messages, { role: 'user', content: question }]
    setMessages(next)
    setInput('')
    setError('')
    setBusy(true)
    try {
      const res = await askCoach(next)
      setMessages([...next, { role: 'assistant', content: res.reply, proposals: res.proposals }])
      if (res.budget) setBudget(res.budget)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setMessages(messages)
      setInput(question)
    } finally {
      setBusy(false)
    }
  }

  async function apply(msgIndex: number, propIndex: number, p: Proposal, planExerciseId?: string) {
    const key = `${msgIndex}-${propIndex}`
    const res = await applyProposal(p, planExerciseId)
    if (!res.applied) {
      if (res.choices.length > 1) setChoices((c) => ({ ...c, [key]: res.choices }))
      else setError(`„${p.exercise}“ steht in keinem aktiven Plan. Lege die Übung unter „Pläne“ an.`)
      return
    }
    setChoices((c) => {
      const next = { ...c }
      delete next[key]
      return next
    })
    const label = res.applied.label
    setMessages((prev) =>
      prev.map((m, i) =>
        i === msgIndex
          ? { ...m, proposals: m.proposals?.map((x, j) => (j === propIndex ? { ...x, applied: true, appliedTo: label } : x)) }
          : m,
      ),
    )
  }

  return (
    <section className="coach">
      <h1>Coach</h1>
      <p className="muted">
        Der Coach sieht nur eine anonyme Zusammenfassung deiner Trainings: Übungen, Gewichte, Wiederholungen und deinen
        Plan. Keine Namen, keine Kennungen.{' '}
        <button className="link" onClick={() => setShowSummary((v) => !v)}>
          {showSummary ? 'Zusammenfassung ausblenden' : 'Zusammenfassung ansehen'}
        </button>
      </p>
      {showSummary && <pre className="card small summary">{summary || '…'}</pre>}

      {!paired && (
        <p className="card">
          Der Coach nutzt deine Sync-Kennung, damit nur du ihn verwenden kannst. Richte zuerst unter{' '}
          <Link to="/daten">Daten</Link> den Sync ein.
        </p>
      )}

      <div className="coach-chat" aria-live="polite">
        {messages.length === 0 && (
          <div className="chips">
            {QUICK.map((q) => (
              <button key={q} className="secondary" disabled={!paired || busy} onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>
            {m.role === 'assistant' ? <Markdown text={m.content} /> : m.content}
            {m.proposals?.map((p, j) => (
              <div key={j} className="proposal">
                <span className="proposal-text">
                  <span>
                    <strong>{p.exercise}</strong>
                    {p.day && <> ({p.day})</>}: {p.sets} × {p.repMin === p.repMax ? p.repMin : `${p.repMin}–${p.repMax}`}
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
                      <button key={c.planExerciseId} className="secondary" onClick={() => apply(i, j, p, c.planExerciseId)}>
                        {c.label}
                      </button>
                    ))}
                  </span>
                ) : (
                  <button onClick={() => apply(i, j, p)}>Übernehmen</button>
                )}
              </div>
            ))}
          </div>
        ))}
        {busy && <div className="bubble assistant muted">Coach denkt nach …</div>}
        <div ref={endRef} />
      </div>

      {error && <p className="error">{error}</p>}

      <form
        className="coach-form"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
      >
        <textarea
          value={input}
          placeholder="Frag deinen Coach …"
          disabled={!paired}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send(input)
            }
          }}
        />
        <button type="submit" disabled={!paired || busy || !input.trim()}>
          Senden
        </button>
      </form>
      <p className="muted small">
        {messages.length > 0 && (
          <button className="link" onClick={() => setMessages([])}>
            Neues Gespräch
          </button>
        )}
        {budget && (
          <span>
            {' '}
            · Monatsbudget: {fmt(budget.usedUsd)} von {fmt(budget.limitUsd)} $
          </span>
        )}
      </p>
    </section>
  )
}

/** Sehr kleiner Markdown-Renderer (Absätze, Listen, fett). Erzeugt nur React-Elemente, kein HTML. */
function Markdown({ text }: { text: string }) {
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
