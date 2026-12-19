import Icon from '../components/Icon'
import { openCoach, type CoachTopic } from './store'

/** Öffnet das Coach-Fenster mit dem Kontext der aktuellen Stelle. */
export default function CoachButton({
  topic,
  label = 'Coach',
  small,
}: {
  topic: () => CoachTopic
  label?: string
  small?: boolean
}) {
  return (
    <button
      type="button"
      className={small ? 'coach-button small' : 'coach-button'}
      aria-label={`Coach fragen: ${topic().label}`}
      title="Coach fragen"
      onClick={() => openCoach(topic())}
    >
      <Icon name="coach" size={small ? 16 : 18} />
      {label && <span>{label}</span>}
    </button>
  )
}
