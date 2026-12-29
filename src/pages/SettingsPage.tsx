import { updateSettings, useSettings, DEFAULT_SETTINGS, type Settings } from '../lib/settings'

const STEPS: Settings['weightStep'][] = ['auto', 1, 1.25, 2.5, 5]
const ALL_PLATES = [50, 25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5]
const fmt = (n: number) => n.toLocaleString('de-DE')

/** Geräteeinstellungen: Gewichtsschritte, Stange und Scheiben, Ton, Darstellung. */
export default function SettingsPage() {
  const s = useSettings()
  return (
    <section>
      <h1>Einstellungen</h1>
      <p className="muted small">Gilt nur für dieses Gerät.</p>

      <div className="card">
        <h3>Gewicht</h3>
        <p className="field-label" id="step-label">Schritt für Plus und Minus</p>
        <div className="segmented" role="radiogroup" aria-labelledby="step-label">
          {STEPS.map((v) => (
            <button
              key={String(v)}
              role="radio"
              aria-checked={s.weightStep === v}
              className={s.weightStep === v ? 'chip active' : 'chip'}
              onClick={() => updateSettings({ weightStep: v })}
            >
              {v === 'auto' ? 'Auto' : `${fmt(v)} kg`}
            </button>
          ))}
        </div>
        <p className="muted small">Auto: 2,5 kg an Langhantel und Maschine, 2 kg an Kurzhanteln, 1,25 kg am Kabel.</p>

        <label className="field">
          <span className="field-label">Gewicht der Stange</span>
          <select value={s.barKg} onChange={(e) => updateSettings({ barKg: Number(e.target.value) })}>
            {[20, 15, 10, 7.5].map((v) => (
              <option key={v} value={v}>
                {fmt(v)} kg
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">Für einzelne Übungen, etwa an der Multipresse, stellst du die Stange im Training direkt bei den Scheiben um.</p>

        <p className="field-label" id="plates-label">Scheiben im Gym (für den Plattenrechner)</p>
        <div className="segmented wrap" role="group" aria-labelledby="plates-label">
          {ALL_PLATES.map((p) => {
            const on = s.plates.includes(p)
            return (
              <button
                key={p}
                aria-pressed={on}
                className={on ? 'chip active' : 'chip'}
                onClick={() =>
                  updateSettings({ plates: on ? s.plates.filter((x) => x !== p) : [...s.plates, p].sort((a, b) => b - a) })
                }
              >
                {fmt(p)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="card">
        <h3>Training</h3>
        <label className="switch">
          <input type="checkbox" checked={s.sound} onChange={(e) => updateSettings({ sound: e.target.checked })} />
          <span>Ton am Ende der Pause</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={s.keepAwake} onChange={(e) => updateSettings({ keepAwake: e.target.checked })} />
          <span>Bildschirm während des Trainings anlassen</span>
        </label>
      </div>

      <div className="card">
        <h3>Darstellung</h3>
        <div className="segmented" role="radiogroup" aria-label="Farbschema">
          {(
            [
              ['dark', 'Dunkel'],
              ['light', 'Hell'],
              ['system', 'Wie System'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              role="radio"
              aria-checked={s.theme === v}
              className={s.theme === v ? 'chip active' : 'chip'}
              onClick={() => updateSettings({ theme: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <button className="link" onClick={() => updateSettings(DEFAULT_SETTINGS)}>
        Auf Standard zurücksetzen
      </button>
    </section>
  )
}
