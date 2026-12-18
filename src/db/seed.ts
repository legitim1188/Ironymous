import type { Equipment, MuscleGroup } from './types'

type Seed = { name: string; muscleGroup: MuscleGroup; equipment: Equipment }

const e = (name: string, muscleGroup: MuscleGroup, equipment: Equipment): Seed => ({ name, muscleGroup, equipment })

/** Standard-Übungskatalog, wird beim ersten Start angelegt. */
export const SEED_EXERCISES: Seed[] = [
  // Brust
  e('Bankdrücken', 'Brust', 'Langhantel'),
  e('Schrägbankdrücken', 'Brust', 'Langhantel'),
  e('Kurzhantel-Bankdrücken', 'Brust', 'Kurzhantel'),
  e('Kurzhantel-Schrägbankdrücken', 'Brust', 'Kurzhantel'),
  e('Fliegende Kurzhantel', 'Brust', 'Kurzhantel'),
  e('Brustpresse', 'Brust', 'Maschine'),
  e('Butterfly', 'Brust', 'Maschine'),
  e('Cable Crossover', 'Brust', 'Kabelzug'),
  e('Dips', 'Brust', 'Körpergewicht'),
  e('Liegestütze', 'Brust', 'Körpergewicht'),
  // Rücken
  e('Kreuzheben', 'Rücken', 'Langhantel'),
  e('Langhantelrudern', 'Rücken', 'Langhantel'),
  e('Kurzhantelrudern einarmig', 'Rücken', 'Kurzhantel'),
  e('Klimmzüge', 'Rücken', 'Körpergewicht'),
  e('Latzug', 'Rücken', 'Kabelzug'),
  e('Rudern am Kabel sitzend', 'Rücken', 'Kabelzug'),
  e('Rudermaschine', 'Rücken', 'Maschine'),
  e('T-Bar-Rudern', 'Rücken', 'Maschine'),
  e('Rückenstrecker', 'Rücken', 'Körpergewicht'),
  // Schultern
  e('Schulterdrücken stehend', 'Schultern', 'Langhantel'),
  e('Kurzhantel-Schulterdrücken', 'Schultern', 'Kurzhantel'),
  e('Seitheben', 'Schultern', 'Kurzhantel'),
  e('Seitheben am Kabel', 'Schultern', 'Kabelzug'),
  e('Reverse Butterfly', 'Schultern', 'Maschine'),
  e('Face Pulls', 'Schultern', 'Kabelzug'),
  e('Schulterpresse', 'Schultern', 'Maschine'),
  // Bizeps
  e('Langhantel-Curls', 'Bizeps', 'Langhantel'),
  e('Kurzhantel-Curls', 'Bizeps', 'Kurzhantel'),
  e('Hammer-Curls', 'Bizeps', 'Kurzhantel'),
  e('Scottcurls', 'Bizeps', 'Maschine'),
  e('Curls am Kabel', 'Bizeps', 'Kabelzug'),
  // Trizeps
  e('Trizepsdrücken am Kabel', 'Trizeps', 'Kabelzug'),
  e('French Press', 'Trizeps', 'Langhantel'),
  e('Überkopf-Trizepsstrecken', 'Trizeps', 'Kurzhantel'),
  e('Enges Bankdrücken', 'Trizeps', 'Langhantel'),
  // Beine
  e('Kniebeuge', 'Beine', 'Langhantel'),
  e('Frontkniebeuge', 'Beine', 'Langhantel'),
  e('Beinpresse', 'Beine', 'Maschine'),
  e('Hackenschmidt-Kniebeuge', 'Beine', 'Maschine'),
  e('Ausfallschritte', 'Beine', 'Kurzhantel'),
  e('Bulgarian Split Squat', 'Beine', 'Kurzhantel'),
  e('Beinstrecker', 'Beine', 'Maschine'),
  e('Beinbeuger liegend', 'Beine', 'Maschine'),
  e('Beinbeuger sitzend', 'Beine', 'Maschine'),
  e('Rumänisches Kreuzheben', 'Beine', 'Langhantel'),
  // Gesäß
  e('Hip Thrust', 'Gesäß', 'Langhantel'),
  e('Abduktoren-Maschine', 'Gesäß', 'Maschine'),
  // Waden
  e('Wadenheben stehend', 'Waden', 'Maschine'),
  e('Wadenheben sitzend', 'Waden', 'Maschine'),
  // Bauch
  e('Crunches', 'Bauch', 'Körpergewicht'),
  e('Beinheben hängend', 'Bauch', 'Körpergewicht'),
  e('Cable Crunch', 'Bauch', 'Kabelzug'),
  e('Plank', 'Bauch', 'Körpergewicht'),
]

/**
 * Feste ID je Standardübung, damit iPhone und Laptop beim Sync dieselben Übungen erkennen
 * und der Katalog nicht doppelt erscheint.
 */
export function seedId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `seed-${slug}`
}
