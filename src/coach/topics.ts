import { planContext, sessionContext } from './context'
import type { CoachTopic } from './store'

/** Stellen in der App, an denen der Coach direkt gefragt werden kann. */

export const trainingTopic = (sessionId: string, dayName?: string, planId?: string): CoachTopic => ({
  label: dayName ? `Training ${dayName}` : 'freies Training',
  context: () => sessionContext(sessionId),
  planId,
  quick: [
    'Wie mache ich heute am besten weiter?',
    'Ich fühle mich heute schwach. Was soll ich anpassen?',
    'Ich habe wenig Zeit. Was kann ich heute weglassen?',
  ],
})

export const exerciseTopic = (sessionId: string, exerciseId: string, name: string, planId?: string): CoachTopic => ({
  label: `Training · ${name}`,
  context: () => sessionContext(sessionId, exerciseId),
  planId,
  quick: [
    'Welches Gewicht nehme ich für den nächsten Satz?',
    `Das Gerät für ${name} ist belegt. Was ist eine gute Alternative?`,
    'Worauf soll ich bei der Ausführung achten?',
  ],
})

export const planTopic = (planId: string, planName: string): CoachTopic => ({
  label: `Plan ${planName}`,
  context: () => planContext(planId),
  planId,
  quick: [
    'Ist dieser Plan ausgewogen? Was fehlt?',
    'Passe die Soll-Werte an meinen Fortschritt an.',
    'Wie oft pro Woche soll ich diesen Plan trainieren?',
  ],
})

export const dayTopic = (planId: string, planName: string, dayId: string, dayName: string): CoachTopic => ({
  label: `Plan ${planName} · ${dayName}`,
  context: () => planContext(planId, dayId),
  planId,
  quick: [
    `Ist der Tag ${dayName} sinnvoll aufgebaut?`,
    'Welche Übung würde diesen Tag gut ergänzen?',
    'Stimmt die Reihenfolge der Übungen?',
  ],
})
