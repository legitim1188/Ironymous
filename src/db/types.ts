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
  /** 1 = Übung auf Zeit (Sekunden statt Wiederholungen). Leer = Standard des Katalogs, siehe lib/timed.ts */
  timed?: 0 | 1
  /** Eigene Notiz, z. B. „Sitz Stufe 4“. Erscheint bei jedem Training mit dieser Übung, geht nicht an den KI-Coach. */
  note?: string
  /** Gewicht der Stange, wenn es von der Einstellung abweicht (z. B. Multipresse). 0 = nur die Scheiben zählen. */
  barKg?: number
}

export type PlanGoal = 'Kraft' | 'Muskelaufbau' | 'Allgemein'

export interface Plan extends SyncFields {
  name: string
  goal: PlanGoal
  /** Nur aktive Pläne erscheinen beim Training und beim Coach */
  active: 0 | 1
  /** Länge eines Trainingsblocks in Wochen, die letzte Woche ist eine Deload-Woche. Leer oder 0 = kein Block. */
  blockWeeks?: number
  /** Beginn des aktuellen Blocks */
  blockStartedAt?: number
}

export interface PlanDay extends SyncFields {
  planId: string
  name: string
  order: number
}

/**
 * gerade: alle Sätze gleich. topset: ein schwerer Satz, danach Back-off-Sätze mit weniger Gewicht.
 * 3-7: Serien aus 3, 4, 5, 6 und 7 Wdh. mit 15 s Pause (siehe lib/method37.ts).
 */
export type SetScheme = 'gerade' | 'topset' | '3-7'

/** Sollwerte einer Übung. Steht in der Vorlage (PlanExercise) und als Kopie im Training (Session.targets). */
export interface ExerciseTarget {
  exerciseId: string
  /** Anzahl Sätze; bei der 3/7-Methode Anzahl Serien zu je fünf Teilsätzen */
  sets: number
  repMin: number
  repMax: number
  targetWeightKg?: number
  restSeconds: number
  scheme?: SetScheme
  /** Back-off-Sätze: so viel Prozent weniger Gewicht als das Top-Set */
  backoffPercent?: number
  /** Ziel: so viele Wiederholungen in Reserve */
  rirTarget?: number
  /** Übungen auf Zeit: Haltezeit in Sekunden statt repMin/repMax */
  secMin?: number
  secMax?: number
  /** Gleiche Kennung bei zwei Übungen eines Tages = Supersatz (siehe lib/superset.ts) */
  superset?: string
  /** Nur im Training: Übung laut Plan, die heute durch diese ersetzt wurde */
  replaces?: string
}

export interface PlanExercise extends SyncFields, ExerciseTarget {
  planDayId: string
  order: number
}

export interface Session extends SyncFields {
  startedAt: number
  endedAt?: number
  /** leer bei freiem Training */
  planDayId?: string
  /** Plan des Plantags, für „Als Nächstes“ */
  planId?: string
  /** Reihenfolge der Übungen in diesem Training */
  exerciseIds: string[]
  /**
   * Kopie der Sollwerte beim Start. Spätere Änderungen am Plan verändern
   * damit weder das laufende noch alte Trainings. Fehlt bei älteren Trainings.
   */
  targets?: ExerciseTarget[]
  /** Supersätze in diesem Training: Paare von Übungs-IDs */
  supersets?: [string, string][]
  /** 1 = Training in einer Deload-Woche (zählt nicht für die Progression) */
  deload?: 0 | 1
}

export interface SetEntry extends SyncFields {
  sessionId: string
  exerciseId: string
  setNumber: number
  weightKg: number
  /** 0 bei Übungen auf Zeit */
  reps: number
  /** Übungen auf Zeit: gehaltene Sekunden */
  seconds?: number
  /** Wiederholungen in Reserve, optional */
  rir?: number
  warmup: 0 | 1
  /** Teilsatz der 3/7-Methode; wird getrennt von normalen Sätzen gesteigert */
  scheme?: '3-7'
  createdAt: number
}

/**
 * Körperwerte eines Tages. Höchstens ein Eintrag pro Tag: Die ID leitet sich aus dem Datum ab
 * (siehe measurementId), damit zwei Geräte für denselben Tag nicht zwei Einträge anlegen.
 */
export interface Measurement extends SyncFields {
  /** Kalendertag in lokaler Zeit, JJJJ-MM-TT */
  date: string
  weightKg?: number
  bodyFatPct?: number
}
