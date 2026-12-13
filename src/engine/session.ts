import { initialLiftState, prescribe, updateLiftState, type Change, type ExercisePlan } from './progression'
import type { ExerciseDef, Gym, LiftState, Mode, Phase, Program, WorkoutDef, WorkoutItem, WorkoutKey } from './types'

export interface ActiveWorkout {
  id: string
  key: WorkoutKey
  mode: Mode
  startedAt: number
  gymId: string
  week: number
  phaseName: string
  deload: boolean
  gapStage: number | null
  restSeconds: number
  exercises: ExercisePlan[]
  /** Index of the exercise on screen. */
  cursor: number
  /** Epoch ms when the current rest ends, or null. */
  restEndsAt: number | null
  /** [exercise, set] of the last completed set, for the effort rating. */
  lastSet?: [number, number] | null
  /** Paired mode: alternate the workout's pairs set by set, with one shared rest per round. */
  paired?: boolean
}

export interface CompletedSession {
  id: string
  key: WorkoutKey
  mode: Mode
  startedAt: number
  finishedAt: number
  gymId: string
  week: number
  gapStage: number | null
  exercises: ExercisePlan[]
  changes: Record<string, Change>
  paired?: boolean
}

/** Gym sessions (A/B) drive rotation, the weekly 3, program weeks and the gap rule. Home sessions only feed the streak. */
export function isGymSession(s: { key: WorkoutKey }): boolean {
  return s.key === 'A' || s.key === 'B'
}

/** A, B, home or a bonus module. */
export function workoutDef(program: Program, key: WorkoutKey): WorkoutDef {
  const d = (program.workouts as Record<string, WorkoutDef>)[key] ?? program.plusModules.find(m => m.id === key)
  if (!d) throw new Error(`Unknown workout ${key}`)
  return d
}

export function exerciseMap(program: Program): Map<string, ExerciseDef> {
  return new Map(program.exercises.map(e => [e.id, e]))
}

export function itemFor(program: Program, key: WorkoutKey, exerciseId: string): WorkoutItem {
  const item = workoutDef(program, key).items.find(i => i.exercise === exerciseId)
  if (!item) throw new Error(`${exerciseId} not in workout ${key}`)
  return item
}

/** Storage key for an exercise's progression: machine exercises are kept per gym. */
export function stateKey(def: ExerciseDef, gymId: string): string {
  return def.machine ? `${def.id}@${gymId}` : def.id
}

export function liftStateFor(states: Record<string, LiftState>, def: ExerciseDef, item: WorkoutItem, gym: Gym): LiftState {
  const own = states[stateKey(def, gym.id)]
  if (own) return own
  const init = initialLiftState(def, item, gym)
  if (def.machine) {
    // New gym for this machine: you pick the weight, starting from what you use elsewhere.
    const other = Object.entries(states).find(([k, v]) => k.startsWith(`${def.id}@`) && v.load !== null)
    return { ...init, load: null, startLoad: null, suggest: other ? other[1].load : null }
  }
  return init
}

/** One-time move of machine weights saved before per-gym tracking to the given gym. */
export function migrateStates(states: Record<string, LiftState>, program: Program, gymId: string): Record<string, LiftState> | null {
  let changed = false
  const next = { ...states }
  for (const def of program.exercises) {
    if (!def.machine || !(def.id in next)) continue
    const key = stateKey(def, gymId)
    if (!(key in next)) next[key] = next[def.id]
    delete next[def.id]
    changed = true
  }
  return changed ? next : null
}

/** Which items a session of this mode contains. */
export function itemsForMode(program: Program, key: WorkoutKey, mode: Mode): WorkoutItem[] {
  const all = workoutDef(program, key).items
  if (mode !== 'express') return all
  const defs = exerciseMap(program)
  const first = all.slice(0, program.express.firstExercises)
  if (program.express.addCarry && !first.some(i => defs.get(i.exercise)?.kind === 'carry')) {
    const carry = all.find(i => defs.get(i.exercise)?.kind === 'carry')
    if (carry) first.push(carry)
  }
  return first
}

export interface BuildContext {
  program: Program
  key: WorkoutKey
  mode: Mode
  gym: Gym
  week: number
  phase: Phase
  deload: boolean
  gapStage: number | null
  restSeconds: number
  states: Record<string, LiftState>
  now: number
  paired?: boolean
}

export function buildWorkout(c: BuildContext): ActiveWorkout {
  const defs = exerciseMap(c.program)
  const paired = !!c.paired && hasPairs(c.program, c.key)
  let items = itemsForMode(c.program, c.key, c.mode)
  if (paired) items = pairedOrder(items, workoutDef(c.program, c.key).pairs ?? [])
  const exercises = items.map(item => {
    const def = defs.get(item.exercise)!
    return prescribe(def, item, liftStateFor(c.states, def, item, c.gym), {
      rules: c.program.rules, phase: c.phase, gym: c.gym, mode: c.mode, gapStage: c.gapStage, deload: c.deload
    })
  })
  return {
    id: `s${c.now}`,
    key: c.key,
    mode: c.mode,
    startedAt: c.now,
    gymId: c.gym.id,
    week: c.week,
    phaseName: c.phase.name,
    deload: c.deload,
    gapStage: c.gapStage,
    restSeconds: !isGymSession(c) ? c.program.rules.homeRestSeconds : c.mode === 'express' ? c.program.rules.expressRestSeconds : paired ? c.program.rules.pairRestSeconds : c.restSeconds,
    exercises,
    cursor: 0,
    restEndsAt: null,
    ...(paired ? { paired: true } : {})
  }
}

/* ---------------- Paired mode ---------------- */

/** Whether this workout has supersets defined. */
export function hasPairs(program: Program, key: WorkoutKey): boolean {
  return (workoutDef(program, key).pairs?.length ?? 0) > 0
}

/** Move each pair's second exercise up to sit right after its first. Pairs missing a member (e.g. Express) are left alone. */
export function pairedOrder(items: WorkoutItem[], pairs: [string, string][]): WorkoutItem[] {
  const ids = new Set(items.map(i => i.exercise))
  const live = pairs.filter(([a, b]) => ids.has(a) && ids.has(b))
  const out: WorkoutItem[] = []
  const placed = new Set<string>()
  for (const item of items) {
    if (placed.has(item.exercise)) continue
    out.push(item)
    placed.add(item.exercise)
    const pair = live.find(p => p.includes(item.exercise))
    if (!pair) continue
    const other = pair[0] === item.exercise ? pair[1] : pair[0]
    if (!placed.has(other)) {
      out.push(items.find(i => i.exercise === other)!)
      placed.add(other)
    }
  }
  return out
}

/** Index of the exercise paired with exercise i, or -1 (paired mode off, no pair, or partner not in this session). */
export function partnerIndex(w: Pick<ActiveWorkout, 'paired' | 'key' | 'exercises'>, program: Program, i: number): number {
  if (!w.paired || !w.exercises[i]) return -1
  const id = w.exercises[i].exerciseId
  const pair = workoutDef(program, w.key).pairs?.find(p => p.includes(id))
  if (!pair) return -1
  const other = pair[0] === id ? pair[1] : pair[0]
  return w.exercises.findIndex(e => e.exerciseId === other)
}

const hasSetsLeft = (e: ExercisePlan) => !e.skipped && e.sets.some(s => !s.done)

/** Where the "Next exercise" button goes: the next exercise, stepping over a partner already finished. */
export function nextIndex(w: Pick<ActiveWorkout, 'paired' | 'key' | 'exercises' | 'cursor'>, program: Program): number {
  let i = w.cursor + 1
  if (i < w.exercises.length && i === partnerIndex(w, program, w.cursor) && !hasSetsLeft(w.exercises[i])) i++
  return i
}

/**
 * After set `setIdx` of exercise `i` is done: where to go and how long to rest.
 * Paired: warm-ups for both come first, then working sets alternate. The first exercise of a pair
 * hands straight to its partner (no rest); the second rests once, then it's back to the first.
 * When the partner is finished or skipped, it's plain straight sets again.
 */
export function afterSet(w: ActiveWorkout, program: Program, i: number, setIdx: number, now: number): { cursor: number; restEndsAt: number | null } {
  const ex = w.exercises[i]
  const warm = !!ex.sets[setIdx]?.warmup
  const rest = (warm ? Math.min(45, w.restSeconds) : w.restSeconds) * 1000
  const j = partnerIndex(w, program, i)
  if (j !== -1 && hasSetsLeft(w.exercises[j])) {
    const warmLeft = (e: ExercisePlan) => !e.skipped && e.sets.some(s => s.warmup && !s.done)
    if (warmLeft(ex)) return { cursor: i, restEndsAt: now + rest }
    if (warmLeft(w.exercises[j])) return { cursor: j, restEndsAt: null }
    if (warm) {
      // Warm-ups done: start the rounds with the pair's first exercise.
      const first = Math.min(i, j)
      return { cursor: hasSetsLeft(w.exercises[first]) ? first : Math.max(i, j), restEndsAt: now + rest }
    }
    return { cursor: j, restEndsAt: i < j ? null : now + rest }
  }
  const remaining = ex.sets.some(s => !s.done)
  const last = nextIndex({ ...w, cursor: i }, program) >= w.exercises.length
  return { cursor: i, restEndsAt: remaining || !last ? now + rest : null }
}

/** Switch a workout in progress to Express: first 3 exercises at 2 working sets + one carry, 60 s rest. Done sets are kept. */
export function switchToExpress(w: ActiveWorkout, program: Program): ActiveWorkout {
  const keep = new Set(itemsForMode(program, w.key, 'express').map(i => i.exercise))
  const exercises: ExercisePlan[] = []
  for (const ex of w.exercises) {
    const started = ex.sets.some(s => s.done)
    if (!keep.has(ex.exerciseId) && !started) continue
    let working = 0
    const sets = ex.sets.filter(s => {
      if (s.warmup) return true
      working++
      return s.done || working <= program.express.sets
    })
    exercises.push({ ...ex, sets, plannedWorkingSets: Math.min(ex.plannedWorkingSets, Math.max(program.express.sets, sets.filter(s => !s.warmup).length)) })
  }
  const next = exercises.findIndex(e => !e.skipped && e.sets.some(s => !s.done))
  return { ...w, mode: 'express', exercises, restSeconds: program.rules.expressRestSeconds, cursor: next === -1 ? exercises.length - 1 : next }
}

/** Rough duration in minutes: ~40 s per set (x2 per side) + rest + 1.5 min changeover per exercise. */
export function estimateMinutes(w: Pick<ActiveWorkout, 'exercises' | 'restSeconds'> & Partial<Pick<ActiveWorkout, 'paired' | 'key'>>, defs: Map<string, ExerciseDef>, program?: Program): number {
  let sec = 0
  for (const ex of w.exercises) {
    const per = defs.get(ex.exerciseId)?.perSide ? 70 : 40
    sec += ex.sets.length * (per + w.restSeconds) + 90
  }
  // Paired rounds share one rest and one station change.
  if (program && w.paired && w.key) {
    for (let i = 0; i < w.exercises.length; i++) {
      const j = partnerIndex({ ...w, key: w.key }, program, i)
      if (j > i) sec -= Math.min(w.exercises[i].sets.length, w.exercises[j].sets.length) * w.restSeconds + 90
    }
  }
  return Math.max(5, Math.round(sec / 60 / 5) * 5)
}

/** Apply a finished workout to every exercise's progression state. */
export function finishWorkout(w: ActiveWorkout, program: Program, gym: Gym, states: Record<string, LiftState>, now: number): { states: Record<string, LiftState>; session: CompletedSession } {
  const defs = exerciseMap(program)
  const next = { ...states }
  const changes: Record<string, Change> = {}
  // Home sessions never move gym progression (fixed home dumbbells).
  const hold = w.key === 'H' || w.mode === 'light' || w.gapStage !== null || w.deload
  for (const ex of w.exercises) {
    const def = defs.get(ex.exerciseId)!
    const item = itemFor(program, w.key, ex.exerciseId)
    const cur = liftStateFor(states, def, item, gym)
    const r = updateLiftState(def, cur, ex.skipped ? [] : ex.sets, ex.flags, { rules: program.rules, gym, range: ex.range, plannedWorkingSets: ex.plannedWorkingSets, hold })
    if (w.key !== 'H') next[stateKey(def, gym.id)] = r.state
    changes[def.id] = r.change
  }
  return {
    states: next,
    session: { id: w.id, key: w.key, mode: w.mode, startedAt: w.startedAt, finishedAt: now, gymId: w.gymId, week: w.week, gapStage: w.gapStage, exercises: w.exercises, changes, ...(w.paired ? { paired: true } : {}) }
  }
}
