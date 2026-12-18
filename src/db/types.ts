/**
 * Datenmodell von Ironymous. Bewusst ohne personenbezogene Felder:
 * kein Name, keine E-Mail, kein Konto.
 *
 * Alle IDs sind zufällige UUIDs, damit Datensätze später geräteübergreifend
 * (verschlüsselt) synchronisiert werden können. `updatedAt` und `deleted`
 * dienen ebenfalls dem späteren Sync (Last-Write-Wins, weiche Löschung).
 */

export type MuscleGroup =
  | 'Brust'
  | 'Rücken'
  | 'Schultern'
  | 'Bizeps'
  | 'Trizeps'
  | 'Beine'
  | 'Gesäß'
  | 'Waden'
  | 'Bauch'

export type Equipment = 'Langhantel' | 'Kurzhantel' | 'Maschine' | 'Kabelzug' | 'Körpergewicht' | 'Sonstiges'

interface SyncFields {
  id: string
  updatedAt: number
  deleted: 0 | 1
}

export interface Exercise extends SyncFields {
  name: string
  muscleGroup: MuscleGroup
  equipment: Equipment
  custom: 0 | 1
}

export interface Plan extends SyncFields {
  name: string
  goal: 'Kraft' | 'Muskelaufbau' | 'Allgemein'
  active: 0 | 1
}

export interface PlanDay extends SyncFields {
  planId: string
  name: string
  order: number
}

export interface PlanExercise extends SyncFields {
  planDayId: string
  exerciseId: string
  order: number
  sets: number
  repMin: number
  repMax: number
  targetWeightKg?: number
  restSeconds: number
}

export interface Session extends SyncFields {
  startedAt: number
  endedAt?: number
  /** leer bei freiem Training */
  planDayId?: string
  /** Reihenfolge der Übungen in diesem Training */
  exerciseIds: string[]
}

export interface SetEntry extends SyncFields {
  sessionId: string
  exerciseId: string
  setNumber: number
  weightKg: number
  reps: number
  /** Wiederholungen in Reserve, optional */
  rir?: number
  warmup: 0 | 1
  createdAt: number
}
