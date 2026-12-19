import { useState, useSyncExternalStore } from 'react'
import { generateCode } from '../sync/crypto'
import { connect, loadConfig, saveConfig } from '../sync/sync'
import { getStatus, requestSync, subscribe } from '../sync/manager'
import { confirmDialog } from '../ui/overlay'

const time = (ms?: number) =>
  ms ? new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'noch nie'

export default function SyncPanel() {
  const status = useSyncExternalStore(subscribe, getStatus)
  const [showCode, setShowCode] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const cfg = loadConfig()

  if (!cfg) {
    return (
      <div className="card">
        <h3>Sync zwischen iPhone und Laptop</h3>
        <p className="muted small">
          Die Daten werden auf dem Gerät verschlüsselt. Der Server sieht nur unlesbare Blöcke, kein Konto, kein Name.
          Wer den Code kennt, kann die Daten lesen: behandle ihn wie ein Passwort.
        </p>
        <div className="stack">
          <button
            onClick={() => {
              connect(generateCode())
              setShowCode(true)
            }}
          >
            Neuen Sync starten (auf dem ersten Gerät)
          </button>
        </div>
        <form
          className="row-form"
          style={{ marginTop: '1rem' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!connect(input)) setError('Der Code ist ungültig. Er hat 43 Zeichen.')
            else setError('')
          }}
        >
          <input
            placeholder="Code vom anderen Gerät einfügen"
            value={input}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="secondary">
            Verbinden
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }

  return (
    <div className="card">
      <div className="card-head">
        <h3>Sync aktiv</h3>
        <span className={`badge ${status.state}`}>
          {status.state === 'syncing' ? 'Synchronisiert…' : status.state === 'error' ? 'Fehler' : 'Verbunden'}
        </span>
      </div>
      <p className="muted small">
        Zuletzt synchronisiert: {time(status.state === 'idle' || status.state === 'error' ? status.lastSyncAt : cfg.lastSyncAt)}
        {status.state === 'idle' && status.last && ` · ${status.last.pulled} Änderungen empfangen`}
      </p>
      {status.state === 'error' && <p className="error">{status.message}</p>}
      <div className="row-form">
        <button onClick={() => requestSync()} disabled={status.state === 'syncing'}>
          Jetzt synchronisieren
        </button>
        <button className="secondary" onClick={() => setShowCode(!showCode)}>
          {showCode ? 'Code verbergen' : 'Code für anderes Gerät zeigen'}
        </button>
      </div>
      {showCode && (
        <div className="code-box">
          <p className="small">
            Gib diesen Code auf dem anderen Gerät unter „Daten“ ein. Auf iPhone und Mac mit derselben Apple-ID kannst du
            ihn kopieren und auf dem anderen Gerät einfügen.
          </p>
          <code className="code">{cfg.code}</code>
          <button
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(cfg.code)
              setCopied(true)
            }}
          >
            {copied ? 'Kopiert' : 'Code kopieren'}
          </button>
          <p className="muted small">
            Bewahre den Code zusätzlich sicher auf, zum Beispiel im Passwort-Manager. Ohne ihn lassen sich die Daten
            nicht wiederherstellen.
          </p>
        </div>
      )}
      <button
        className="link"
        style={{ marginTop: '1rem' }}
        onClick={async () => {
          const ok = await confirmDialog({
            title: 'Sync beenden?',
            message: 'Die Daten bleiben auf diesem Gerät erhalten. Zum erneuten Verbinden brauchst du den Code.',
            confirmLabel: 'Sync beenden',
            danger: true,
          })
          if (ok) saveConfig(null)
        }}
      >
        Sync auf diesem Gerät beenden
      </button>
    </div>
  )
}
