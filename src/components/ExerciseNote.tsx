import { useState } from 'react'
import { setExerciseNote } from '../db/repo'
import type { Exercise } from '../db/types'
import Icon from './Icon'

/** Eigene Notiz zu einer Übung. Gilt für die Übung, nicht für ein Training, und erscheint deshalb jedes Mal wieder. */
export default function ExerciseNote({
  exercise,
  startOpen,
  onClose,
}: {
  exercise: Pick<Exercise, 'id' | 'name' | 'note'>
  /** Gleich mit dem Eingabefeld beginnen (aus dem Menü der Übung) */
  startOpen?: boolean
  onClose?: () => void
}) {
  const [draft, setDraft] = useState<string | null>(startOpen ? (exercise.note ?? '') : null)
  const close = () => {
    setDraft(null)
    onClose?.()
  }
  if (draft === null) {
    return exercise.note ? (
      <button type="button" className="note" aria-label={`Notiz zu ${exercise.name} bearbeiten: ${exercise.note}`} onClick={() => setDraft(exercise.note ?? '')}>
        <Icon name="note" size={16} />
        <span>{exercise.note}</span>
      </button>
    ) : (
      <button type="button" className="link small note-add" aria-label={`Notiz zu ${exercise.name} hinzufügen`} onClick={() => setDraft('')}>
        <Icon name="note" size={16} />
        Notiz
      </button>
    )
  }
  return (
    <form
      className="note-form"
      onSubmit={(e) => {
        e.preventDefault()
        void setExerciseNote(exercise.id, draft)
        close()
      }}
    >
      <textarea
        autoFocus
        rows={2}
        maxLength={300}
        aria-label={`Notiz zu ${exercise.name}`}
        placeholder="z. B. Sitz Stufe 4"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <button type="submit">Speichern</button>
      <button type="button" className="secondary" onClick={close}>
        Abbrechen
      </button>
    </form>
  )
}
