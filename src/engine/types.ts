export type Kind = 'weighted' | 'assisted' | 'bodyweight' | 'carry'
export type Effort = 'easy' | 'right' | 'hard'
export type Flag = 'too_easy' | 'too_hard' | 'confusing' | 'too_long' | 'pain'
/** 'A' and 'B' are gym workouts; 'H' is the home floor routine; anything else is a bonus module id. */
export type WorkoutKey = string
export type Mode = 'standard' | 'express' | 'light'

export interface ExerciseDef {
  id: string
  name: string
  group: string
  kind: Kind
  unit: 'reps' | 'm' | 's'
  equipment: string
  description: string
  cues: string[]
  purpose: string
  video: string
  perSide?: boolean
  warmup?: boolean
  main?: boolean
  /** Machine / cable weights differ between gyms, so they're remembered per gym. */
  machine?: boolean
  increment?: number
  bigIncrement?: number
  startLoad?: number
  firstLoad?: number
  userSetsWeek1?: boolean
  suggestedStart?: number
  loadBase?: 'hexBar'
  startPlatesPerSide?: number
  loadNote?: string
  harderVariation?: string
}

export interface WorkoutItem {
  exercise: string
  sets: number
  repRange: [number, number]
}

export interface WorkoutDef {
  name: string
  note?: string
  /** Supersets used when paired mode is on: alternate one set of each, then one shared rest. */
  pairs?: [string, string][]
  items: WorkoutItem[]
}

export interface Phase {
  name: string
  firstWeek: number
  lastWeek: number
  rpe: string
  rpeCleared?: string
  mainLiftRange?: [number, number]
  note: string
}

export interface Rules {
  defaultRestSeconds: number
  expressRestSeconds: number
  /** Shared rest after each round of a pair. */
  pairRestSeconds: number
  homeRestSeconds: number
  warmupPercent: number
  warmupReps: number
  assistedWarmupExtra: number
  hardSessionsBeforeReduce: number
  reduceFactor: number
  gapDays: number
  gapFactors: number[]
  lightSessionSets: number
  lightSessionFactor: number
  deloadWeeks: number[]
  loadStep: number
  effortCapRpe: number
  effortCapRpeCleared: number
}

export interface Program {
  version: number
  rules: Rules
  phases: Phase[]
  workouts: Record<'A' | 'B' | 'H', WorkoutDef>
  express: { firstExercises: number; sets: number; addCarry: boolean }
  travelSwaps: { exercise: string; hotelGym: string; hotelRoom: string; note?: string }[]
  plusModules: (WorkoutDef & { id: string; minutes: number; unlockWeek: number; suggested?: boolean })[]
  exercises: ExerciseDef[]
}

/** Per-exercise progression state, stored on the device. */
export interface LiftState {
  /** Working load in lb. For assisted exercises this is the assistance (lower = harder). null = not set yet. */
  load: number | null
  /** Target reps (or metres/seconds) per working set. */
  target: number
  /** Consecutive sessions rated hard / too hard. */
  hardStreak: number
  /** First working load ever recorded, for "up X lb since you started". */
  startLoad: number | null
  /** Suggested first weight when this gym hasn't been used yet (from another gym). Not persisted. */
  suggest?: number | null
}

export interface SetLog {
  warmup: boolean
  weight: number | null
  reps: number
  targetReps: number
  done: boolean
  effort?: Effort
}

export interface Gym {
  id: string
  name: string
  hexBarWeight: number
  /** Set once you've checked the bar's real weight. */
  barConfirmed?: boolean
}

export interface Settings {
  gyms: Gym[]
  activeGymId: string
  restSeconds: number
  mriCleared: boolean
  sound: boolean
  haptics: boolean
  /** Who the share messages are addressed to. */
  shareName: string
  protein: import('./protein').ProteinSettings
}

export interface Walk {
  id: string
  at: number
  minutes: number
  pace: 'easy' | 'brisk'
}
