import type { ExerciseDef, Flag, Gym, LiftState, Mode, Phase, Rules, SetLog, WorkoutItem } from './types'

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** The fixed part of a load that can't be removed (e.g. the empty hex bar). */
export function loadBase(def: ExerciseDef, gym: Gym): number {
  return def.loadBase === 'hexBar' ? gym.hexBarWeight : 0
}

/** Round a load to what you can actually set up: base + multiples of the load step. */
export function roundLoad(load: number, def: ExerciseDef, gym: Gym, rules: Rules, dir: 'nearest' | 'up' | 'down' = 'nearest'): number {
  const base = loadBase(def, gym)
  const step = rules.loadStep
  const steps = (load - base) / step
  const f = dir === 'up' ? Math.ceil(steps - 1e-9) : dir === 'down' ? Math.floor(steps + 1e-9) : Math.round(steps)
  return Math.max(base, base + f * step)
}

/** Hex bar plate maths: lb per side for a total load. */
export function platesPerSide(total: number, gym: Gym): number {
  return Math.max(0, (total - gym.hexBarWeight) / 2)
}

export function initialLiftState(def: ExerciseDef, item: WorkoutItem, gym: Gym): LiftState {
  let load: number | null = null
  if (def.kind !== 'bodyweight') {
    if (def.loadBase === 'hexBar') load = gym.hexBarWeight + 2 * (def.startPlatesPerSide ?? 0)
    else if (def.userSetsWeek1) load = null
    else load = def.startLoad ?? null
  }
  return { load, target: item.repRange[0], hardStreak: 0, startLoad: load }
}

export function repRangeFor(def: ExerciseDef, item: WorkoutItem, phase: Phase): [number, number] {
  return def.main && phase.mainLiftRange ? phase.mainLiftRange : item.repRange
}

/** Scale a load to make it easier by `factor` (<1). Assisted loads go UP to make it easier. */
export function easierLoad(load: number, factor: number, def: ExerciseDef, gym: Gym, rules: Rules): number {
  if (factor >= 1) return load
  if (def.kind === 'assisted') return roundLoad(load / factor, def, gym, rules, 'up')
  return roundLoad(load * factor, def, gym, rules, 'nearest')
}

export interface PrescribeContext {
  rules: Rules
  phase: Phase
  gym: Gym
  mode: Mode
  /** Index into rules.gapFactors when rebuilding after a gap, else null. */
  gapStage: number | null
  deload: boolean
}

export interface ExercisePlan {
  exerciseId: string
  range: [number, number]
  plannedWorkingSets: number
  needsWeightPick: boolean
  sets: SetLog[]
  flags: Flag[]
  skipped: boolean
}

export function prescribe(def: ExerciseDef, item: WorkoutItem, state: LiftState, ctx: PrescribeContext): ExercisePlan {
  const { rules, gym } = ctx
  const range = repRangeFor(def, item, ctx.phase)
  const target = clamp(state.target, range[0], range[1])
  const needsWeightPick = def.kind !== 'bodyweight' && state.load === null
  let load: number | null = def.kind === 'bodyweight' ? null : state.load ?? state.suggest ?? def.suggestedStart ?? def.startLoad ?? 0

  let factor = 1
  if (ctx.gapStage !== null) factor = Math.min(factor, rules.gapFactors[ctx.gapStage] ?? 1)
  if (ctx.mode === 'light') factor = Math.min(factor, rules.lightSessionFactor)
  if (load !== null && !needsWeightPick) load = easierLoad(load, factor, def, gym, rules)

  let working = item.sets
  if (ctx.mode === 'express') working = Math.min(item.sets, 2)
  if (ctx.mode === 'light' || ctx.deload) working = Math.min(working, rules.lightSessionSets)

  const sets: SetLog[] = []
  if (def.warmup && load !== null && load > 0) {
    const w = def.kind === 'assisted'
      ? load + rules.assistedWarmupExtra
      : roundLoad(load * rules.warmupPercent, def, gym, rules, 'nearest')
    sets.push({ warmup: true, weight: w, reps: rules.warmupReps, targetReps: rules.warmupReps, done: false })
  }
  for (let i = 0; i < working; i++) sets.push({ warmup: false, weight: load, reps: target, targetReps: target, done: false })

  return { exerciseId: def.id, range, plannedWorkingSets: working, needsWeightPick, sets, flags: [], skipped: false }
}

export type ChangeKind = 'skipped' | 'hold' | 'reps' | 'load' | 'reduce' | 'variation' | 'pain'

export interface Change {
  kind: ChangeKind
  fromLoad: number | null
  toLoad: number | null
  fromTarget: number
  toTarget: number
  /** Offered (not applied) bigger jump after a "Too easy" flag. */
  bigJump?: { load: number; target: number }
  message: string
}

export interface UpdateContext {
  rules: Rules
  gym: Gym
  range: [number, number]
  plannedWorkingSets: number
  /** True for lighter / after-gap sessions: never progress, never adopt the reduced load as the new base. */
  hold: boolean
}

function harder(load: number, inc: number, def: ExerciseDef): number {
  if (def.kind === 'assisted') return Math.max(0, load - inc)
  if (load === 0 && def.firstLoad) return def.firstLoad
  return load + inc
}

/** Apply one session's results to an exercise's progression state (double progression). */
export function updateLiftState(def: ExerciseDef, state: LiftState, sets: SetLog[], flags: Flag[], ctx: UpdateContext): { state: LiftState; change: Change } {
  const { rules, gym, range } = ctx
  const working = sets.filter(s => !s.warmup && s.done)
  const { suggest: _omit, ...rest } = state
  const s: LiftState = { ...rest, target: clamp(state.target, range[0], range[1]) }
  const mk = (kind: ChangeKind, message: string, extra: Partial<Change> = {}): { state: LiftState; change: Change } => ({
    state: s,
    change: { kind, fromLoad: state.load, toLoad: s.load, fromTarget: state.target, toTarget: s.target, message, ...extra }
  })

  if (working.length === 0) return { state: { ...s, target: state.target }, change: { kind: 'skipped', fromLoad: state.load, toLoad: state.load, fromTarget: state.target, toTarget: state.target, message: 'Skipped' } }

  // Adopt the weight actually used (first session, or a manual adjustment on a normal day).
  if (def.kind !== 'bodyweight') {
    const used = working[working.length - 1].weight
    if (used !== null && (state.load === null || (!ctx.hold && used !== state.load))) s.load = used
    if (s.startLoad === null) s.startLoad = s.load
  }

  if (flags.includes('pain')) return mk('pain', 'Pain flagged: weight held. Swap or skip this if it recurs.')
  const hard = flags.includes('too_hard') || working.some(w => w.effort === 'hard')
  if (ctx.hold) return mk('hold', 'Lighter session: no change')

  const inc = def.increment ?? rules.loadStep
  if (hard) {
    s.hardStreak = state.hardStreak + 1
    if (s.hardStreak >= rules.hardSessionsBeforeReduce) {
      s.hardStreak = 0
      if (def.kind === 'bodyweight' || s.load === null) {
        s.target = Math.max(range[0], s.target - 1)
        return mk('reduce', 'Hard twice in a row: target lowered')
      }
      const load = s.load
      if (def.kind === 'assisted') {
        let up = roundLoad(load / rules.reduceFactor, def, gym, rules, 'up')
        if (up <= load) up = load + rules.loadStep
        s.load = up
      } else {
        let down = roundLoad(load * rules.reduceFactor, def, gym, rules, 'down')
        if (down >= load) down = Math.max(loadBase(def, gym), load - rules.loadStep)
        s.load = down
      }
      return mk('reduce', 'Hard twice in a row: eased off ~10%')
    }
    return mk('hold', 'Felt hard: same weight next time')
  }
  s.hardStreak = 0

  const allHit = working.length >= ctx.plannedWorkingSets && working.every(w => w.reps >= s.target)
  if (!allHit) return mk('hold', 'Same target next time')

  const tooEasy = flags.includes('too_easy')
  const bigInc = def.bigIncrement ?? inc * 2
  if (s.target < range[1]) {
    s.target = Math.min(range[1], s.target + (def.unit === 's' ? 5 : 1))
    const bigJump = tooEasy && s.load !== null && def.kind !== 'bodyweight' ? { load: harder(s.load, inc, def), target: range[0] } : undefined
    return mk('reps', `Next time: ${s.target} reps`, { bigJump })
  }
  if (def.kind === 'bodyweight' || s.load === null) {
    return mk('variation', def.harderVariation ? `Top of range! Try: ${def.harderVariation}` : 'Top of range: keep it up')
  }
  if (def.kind === 'assisted' && s.load === 0) return mk('variation', 'Unassisted pull-ups! 🎉')
  const before = s.load
  s.load = harder(before, inc, def)
  s.target = range[0]
  const bigJump = tooEasy ? { load: harder(before, bigInc, def), target: range[0] } : undefined
  return mk('load', def.kind === 'assisted' ? `Assistance down to ${s.load} lb` : `Up to ${s.load} lb`, { bigJump })
}
