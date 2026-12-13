import { describe, expect, it } from 'vitest'
import programJson from '../src/data/program.json'
import type { ExerciseDef, Gym, LiftState, Program, SetLog } from '../src/engine/types'
import { initialLiftState, platesPerSide, prescribe, roundLoad, updateLiftState, type UpdateContext } from '../src/engine/progression'
import { gapStage, nextRebuild, nextWorkoutKey, phaseFor, programWeek, sessionsThisWeek, streakWeeks, weekKey, isDeload } from '../src/engine/schedule'
import { navyBodyFat } from '../src/engine/bodyfat'
import { afterSet, buildWorkout, estimateMinutes, exerciseMap, finishWorkout, itemsForMode, isGymSession, liftStateFor, nextIndex, partnerIndex, workoutDef, migrateStates, stateKey, switchToExpress, type ActiveWorkout } from '../src/engine/session'

const program = programJson as unknown as Program
const rules = program.rules
const def = (id: string) => program.exercises.find(e => e.id === id) as ExerciseDef
const gym: Gym = { id: 'g', name: 'Test', hexBarWeight: 45 }
const lightBar: Gym = { id: 'l', name: 'Light bar', hexBarWeight: 27 }
const learn = program.phases[0]
const strengthen = program.phases[2]

const working = (n: number, weight: number | null, reps: number, effort?: SetLog['effort']): SetLog[] =>
  Array.from({ length: n }, () => ({ warmup: false, weight, reps, targetReps: reps, done: true, effort }))
const ctx = (range: [number, number], sets = 3, hold = false): UpdateContext => ({ rules, gym, range, plannedWorkingSets: sets, hold })
const st = (load: number | null, target: number, hardStreak = 0): LiftState => ({ load, target, hardStreak, startLoad: load })

describe('program data', () => {
  it('every referenced exercise exists in the library', () => {
    const ids = new Set(program.exercises.map(e => e.id))
    const refs = [
      ...Object.values(program.workouts).flatMap(w => w.items.map(i => i.exercise)),
      ...program.travelSwaps.flatMap(s => [s.exercise, s.hotelGym, s.hotelRoom]),
      ...program.plusModules.flatMap(m => m.items.map(i => i.exercise))
    ]
    for (const r of refs) expect(ids.has(r), r).toBe(true)
  })
  it('every exercise has a description, cues and purpose', () => {
    for (const e of program.exercises) {
      expect(e.description.length, e.id).toBeGreaterThan(40)
      expect(e.cues.length, e.id).toBeGreaterThan(0)
      expect(e.purpose.length, e.id).toBeGreaterThan(0)
    }
  })
})

describe('starting loads', () => {
  it('hex bar starts at bar + 10 lb/side, per gym', () => {
    const item = program.workouts.A.items[0]
    expect(initialLiftState(def('hex_bar_deadlift'), item, lightBar).load).toBe(47)
    expect(initialLiftState(def('hex_bar_deadlift'), item, gym).load).toBe(65)
    expect(platesPerSide(65, gym)).toBe(10)
  })
  it('user-sets-week-1 exercises start unset and ask for a weight', () => {
    const item = program.workouts.A.items[1]
    const s = initialLiftState(def('machine_chest_press'), item, gym)
    expect(s.load).toBeNull()
    const plan = prescribe(def('machine_chest_press'), item, s, { rules, phase: learn, gym, mode: 'standard', gapStage: null, deload: false })
    expect(plan.needsWeightPick).toBe(true)
  })
})

describe('prescription', () => {
  const pctx = { rules, phase: learn, gym, mode: 'standard' as const, gapStage: null, deload: false }
  it('adds a ~50% warm-up set of 8 reps before working sets', () => {
    const plan = prescribe(def('hex_bar_deadlift'), program.workouts.A.items[0], st(105, 8), pctx)
    expect(plan.sets[0]).toMatchObject({ warmup: true, reps: 8, weight: 55 }) // 50% of 105 = 52.5 -> nearest bar + 5 lb step = 55
    expect(plan.sets.filter(s => !s.warmup)).toHaveLength(3)
  })
  it('no warm-up for carries or bodyweight', () => {
    expect(prescribe(def('farmer_carry'), program.workouts.A.items[4], st(30, 40), pctx).sets.every(s => !s.warmup)).toBe(true)
    expect(prescribe(def('dead_bug'), program.workouts.A.items[5], st(null, 8), pctx).sets.every(s => !s.warmup)).toBe(true)
  })
  it('a gap of more than 7 days drops loads to ~80%, then 90%, then normal', () => {
    const last = new Date(2026, 11, 1)
    const stage = gapStage(last, new Date(2026, 11, 11), null, rules) // 10 days
    expect(stage).toBe(0)
    const item = program.workouts.A.items[1]
    const plan = prescribe(def('machine_chest_press'), item, st(100, 10), { ...pctx, gapStage: stage })
    expect(plan.sets.find(s => !s.warmup)!.weight).toBe(80)
    expect(nextRebuild(0, rules)).toBe(1)
    const plan2 = prescribe(def('machine_chest_press'), item, st(100, 10), { ...pctx, gapStage: 1 })
    expect(plan2.sets.find(s => !s.warmup)!.weight).toBe(90)
    expect(nextRebuild(1, rules)).toBeNull()
    expect(gapStage(last, new Date(2026, 11, 8), null, rules)).toBeNull() // 7 days is fine
  })
  it('after a gap, assisted pull-up gets MORE assistance', () => {
    const plan = prescribe(def('assisted_pull_up'), program.workouts.B.items[1], st(80, 8), { ...pctx, gapStage: 0 })
    expect(plan.sets.find(s => !s.warmup)!.weight).toBe(100)
  })
  it('week 7 and light sessions drop to 2 working sets', () => {
    expect(isDeload(7, rules)).toBe(true)
    const p = prescribe(def('hex_bar_deadlift'), program.workouts.A.items[0], st(105, 8), { ...pctx, deload: true })
    expect(p.sets.filter(s => !s.warmup)).toHaveLength(2)
    const l = prescribe(def('hex_bar_deadlift'), program.workouts.A.items[0], st(105, 8), { ...pctx, mode: 'light' })
    expect(l.sets.filter(s => !s.warmup)).toHaveLength(2)
  })
  it('weeks 9–12 move main lifts to 6–8 reps', () => {
    const p = prescribe(def('hex_bar_deadlift'), program.workouts.A.items[0], st(105, 10), { ...pctx, phase: strengthen })
    expect(p.range).toEqual([6, 8])
    expect(p.sets[1].reps).toBe(8)
    const q = prescribe(def('goblet_squat_to_bench'), program.workouts.A.items[3], st(30, 10), { ...pctx, phase: strengthen })
    expect(q.range).toEqual([10, 12])
  })
  it('rounds hex bar loads to the bar plus 5 lb steps', () => {
    expect(roundLoad(37.6, def('hex_bar_deadlift'), lightBar, rules)).toBe(37)
    expect(roundLoad(20, def('hex_bar_deadlift'), gym, rules)).toBe(45)
  })
})

describe('double progression', () => {
  it('adds a rep when all sets hit the target', () => {
    const r = updateLiftState(def('machine_chest_press'), st(50, 10), working(3, 50, 10), [], ctx([10, 12]))
    expect(r.state).toMatchObject({ load: 50, target: 11 })
    expect(r.change.kind).toBe('reps')
  })
  it('top of range with no Hard ratings: +5 lb upper body', () => {
    const r = updateLiftState(def('machine_chest_press'), st(50, 12), working(3, 50, 12), [], ctx([10, 12]))
    expect(r.state).toMatchObject({ load: 55, target: 10 })
  })
  it('top of range: +10 lb deadlift and leg press', () => {
    expect(updateLiftState(def('hex_bar_deadlift'), st(105, 10), working(3, 105, 10), [], ctx([8, 10])).state.load).toBe(115)
    expect(updateLiftState(def('leg_press'), st(100, 12), working(3, 100, 12), [], ctx([10, 12])).state.load).toBe(110)
  })
  it('carries: +5 lb when all distances done', () => {
    expect(updateLiftState(def('farmer_carry'), st(30, 40), working(3, 30, 40), [], ctx([40, 40])).state.load).toBe(35)
  })
  it('assisted pull-up progresses by REDUCING assistance', () => {
    const r = updateLiftState(def('assisted_pull_up'), st(90, 10), working(3, 90, 10), [], ctx([8, 10]))
    expect(r.state).toMatchObject({ load: 85, target: 8 })
  })
  it('step-up goes from bodyweight straight to 10 lb dumbbells', () => {
    expect(updateLiftState(def('db_step_up'), st(0, 10), working(3, 0, 10), [], ctx([8, 10])).state.load).toBe(10)
  })
  it('bodyweight exercises progress by reps, then suggest a harder variation', () => {
    expect(updateLiftState(def('dead_bug'), st(null, 8), working(2, null, 8), [], ctx([8, 10], 2)).state.target).toBe(9)
    const r = updateLiftState(def('dead_bug'), st(null, 10), working(2, null, 10), [], ctx([8, 10], 2))
    expect(r.change.kind).toBe('variation')
  })
  it('a missed rep holds everything', () => {
    const sets = working(3, 50, 12); sets[2].reps = 10
    expect(updateLiftState(def('machine_chest_press'), st(50, 12), sets, [], ctx([10, 12])).state).toMatchObject({ load: 50, target: 12 })
  })
  it('a skipped set holds', () => {
    const sets = working(3, 50, 12); sets[2].done = false
    expect(updateLiftState(def('machine_chest_press'), st(50, 12), sets, [], ctx([10, 12])).state.load).toBe(50)
  })
  it('any Hard rating holds the weight; twice in a row reduces ~10%', () => {
    const sets = working(3, 100, 12); sets[1].effort = 'hard'
    const one = updateLiftState(def('leg_press'), st(100, 12), sets, [], ctx([10, 12]))
    expect(one.state).toMatchObject({ load: 100, hardStreak: 1 })
    const two = updateLiftState(def('leg_press'), one.state, working(3, 100, 12), ['too_hard'], ctx([10, 12]))
    expect(two.state).toMatchObject({ load: 90, hardStreak: 0 })
  })
  it('assisted reduce means more assistance', () => {
    const r = updateLiftState(def('assisted_pull_up'), st(80, 8, 1), working(3, 80, 8, 'hard'), [], ctx([8, 10]))
    expect(r.state.load).toBe(90)
  })
  it('a good session resets the hard streak', () => {
    expect(updateLiftState(def('leg_press'), st(100, 10, 1), working(3, 100, 10), [], ctx([10, 12])).state.hardStreak).toBe(0)
  })
  it('"Too easy" offers a bigger jump without applying it', () => {
    const r = updateLiftState(def('machine_chest_press'), st(50, 12), working(3, 50, 12), ['too_easy'], ctx([10, 12]))
    expect(r.state.load).toBe(55)
    expect(r.change.bigJump).toEqual({ load: 60, target: 10 })
  })
  it('first session adopts the weight you picked', () => {
    const r = updateLiftState(def('machine_chest_press'), st(null, 10), working(3, 40, 10), [], ctx([10, 12]))
    expect(r.state).toMatchObject({ load: 40, target: 11, startLoad: 40 })
  })
  it('a manual weight change on a normal day becomes the new base', () => {
    expect(updateLiftState(def('machine_chest_press'), st(50, 10), working(3, 45, 10), [], ctx([10, 12])).state.load).toBe(45)
  })
  it('lighter / after-gap sessions never change the base load', () => {
    const r = updateLiftState(def('machine_chest_press'), st(100, 12), working(3, 80, 12), [], ctx([10, 12], 3, true))
    expect(r.state).toMatchObject({ load: 100, target: 12 })
  })
  it('pain holds', () => {
    expect(updateLiftState(def('machine_chest_press'), st(50, 12), working(3, 50, 12), ['pain'], ctx([10, 12])).change.kind).toBe('pain')
  })
})

describe('schedule', () => {
  it('alternates A and B regardless of day', () => {
    expect(nextWorkoutKey(null)).toBe('A')
    expect(nextWorkoutKey('A')).toBe('B')
    expect(nextWorkoutKey('B')).toBe('A')
  })
  it('weeks start Monday', () => {
    expect(weekKey(new Date(2026, 11, 6))).toBe('2026-11-30') // Sunday Dec 6
    expect(weekKey(new Date(2026, 11, 7))).toBe('2026-12-07') // Monday Dec 7
  })
  it('program week counts only weeks with sessions', () => {
    const s = [new Date(2026, 10, 2), new Date(2026, 10, 4), new Date(2026, 10, 23)] // weeks of Nov 2 and Nov 23
    expect(programWeek(s, new Date(2026, 11, 2))).toBe(3)
    expect(programWeek([], new Date(2026, 11, 2))).toBe(1)
    expect(programWeek([new Date(2026, 11, 1)], new Date(2026, 11, 2))).toBe(1) // same week
  })
  it('phases by week', () => {
    expect(phaseFor(1, program.phases).name).toBe('Learn')
    expect(phaseFor(5, program.phases).name).toBe('Build')
    expect(phaseFor(12, program.phases).name).toBe('Strengthen')
    expect(phaseFor(15, program.phases).name).toBe('Strengthen')
  })
  it('weekly count and week streaks', () => {
    const now = new Date(2026, 11, 9) // Wed
    const d = [new Date(2026, 11, 7), new Date(2026, 11, 9), new Date(2026, 11, 2), new Date(2026, 10, 24)]
    expect(sessionsThisWeek(d, now)).toBe(2)
    expect(streakWeeks(d, now)).toBe(3)
    expect(streakWeeks([new Date(2026, 11, 2)], now)).toBe(1) // this week not over yet
    expect(streakWeeks([new Date(2026, 10, 18)], now)).toBe(0)
  })
})

describe('sessions', () => {
  const base = { program, gym, week: 1, phase: learn, deload: false, gapStage: null, restSeconds: 75, states: {}, now: 1 }
  it('Express = first 3 exercises x2 sets + a carry, 60 s rest', () => {
    const w = buildWorkout({ ...base, key: 'B', mode: 'express' })
    expect(w.exercises.map(e => e.exerciseId)).toEqual(['leg_press', 'assisted_pull_up', 'half_kneeling_db_press', 'suitcase_carry'])
    expect(w.exercises.every(e => e.sets.filter(s => !s.warmup).length === 2)).toBe(true)
    expect(w.restSeconds).toBe(60)
    expect(itemsForMode(program, 'A', 'express').map(i => i.exercise)).toContain('farmer_carry')
  })
  it('switching to Express mid-workout keeps finished sets', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard' })
    w.exercises[0].sets.forEach(s => (s.done = true)) // deadlift fully done (3 working)
    w.exercises[1].sets[0].done = true
    w.cursor = 1
    const x = switchToExpress(w, program)
    expect(x.exercises.map(e => e.exerciseId)).toEqual(['hex_bar_deadlift', 'machine_chest_press', 'standing_cable_row', 'farmer_carry'])
    expect(x.exercises[0].sets.filter(s => !s.warmup && s.done)).toHaveLength(3)
    expect(x.exercises[2].sets.filter(s => !s.warmup)).toHaveLength(2)
    expect(x.cursor).toBe(1)
  })
  it('finishing applies progression and records changes', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', states: { hex_bar_deadlift: st(105, 10) } })
    for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
    const r = finishWorkout(w, program, gym, { hex_bar_deadlift: st(105, 10) }, 2)
    expect(r.states.hex_bar_deadlift.load).toBe(115)
    expect(r.session.changes.hex_bar_deadlift.kind).toBe('load')
  })
  it('a 10-day gap: next session loads at ~80% and progression is held', () => {
    const states = { 'machine_chest_press@g': st(100, 12) }
    const stage = gapStage(new Date(2026, 11, 1), new Date(2026, 11, 11), null, rules)
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', gapStage: stage, states })
    const cp = w.exercises.find(e => e.exerciseId === 'machine_chest_press')!
    expect(cp.sets.find(s => !s.warmup)!.weight).toBe(80)
    for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
    expect(finishWorkout(w, program, gym, states, 2).states['machine_chest_press@g'].load).toBe(100)
  })
})

describe('US Navy body fat', () => {
  it('returns ~21.7% for waist 91.5, neck 37, height 179.1 cm', () => {
    expect(navyBodyFat(91.5, 37, 179.1)).toBeCloseTo(21.7, 1)
  })
  it('rejects waist <= neck', () => {
    expect(() => navyBodyFat(37, 37, 179)).toThrow()
  })
})

describe('per-gym machine weights', () => {
  const other: Gym = { id: 'hotel', name: 'Hotel', hexBarWeight: 45 }
  const base = { program, week: 1, phase: learn, deload: false, gapStage: null, restSeconds: 75, now: 1 }
  it('machines are keyed per gym; dumbbells and the hex bar are shared', () => {
    expect(stateKey(def('leg_press'), 'g')).toBe('leg_press@g')
    expect(stateKey(def('assisted_pull_up'), 'g')).toBe('assisted_pull_up@g')
    expect(stateKey(def('goblet_squat_to_bench'), 'g')).toBe('goblet_squat_to_bench')
    expect(stateKey(def('hex_bar_deadlift'), 'g')).toBe('hex_bar_deadlift')
  })
  it('finishing at one gym leaves the other gym\'s machine weights alone', () => {
    const states = { 'leg_press@g': st(150, 12), 'leg_press@hotel': st(100, 12) }
    const w = buildWorkout({ ...base, key: 'B', mode: 'standard', gym, states })
    for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
    const r = finishWorkout(w, program, gym, states, 2)
    expect(r.states['leg_press@g'].load).toBe(160)
    expect(r.states['leg_press@hotel'].load).toBe(100)
  })
  it('a new gym asks for the machine weight, suggesting the one used elsewhere', () => {
    const states = { 'leg_press@g': st(150, 11), goblet_squat_to_bench: st(30, 11) }
    const w = buildWorkout({ ...base, key: 'B', mode: 'standard', gym: other, states })
    const lp = w.exercises.find(e => e.exerciseId === 'leg_press')!
    expect(lp.needsWeightPick).toBe(true)
    expect(lp.sets.find(s => !s.warmup)!.weight).toBe(150)
    expect(liftStateFor(states, def('goblet_squat_to_bench'), program.workouts.A.items[3], other).load).toBe(30)
    // After the session the picked weight is saved for the new gym only, without the suggestion.
    for (const ex of w.exercises) ex.sets.forEach(s => { s.done = true; if (ex.exerciseId === 'leg_press' && !s.warmup) s.weight = 120 })
    const r = finishWorkout(w, program, other, states, 2)
    expect(r.states['leg_press@hotel']).toMatchObject({ load: 120, startLoad: 120 })
    expect('suggest' in r.states['leg_press@hotel']).toBe(false)
    expect(r.states['leg_press@g'].load).toBe(150)
  })
  it('moves weights saved before per-gym tracking to the current gym', () => {
    const m = migrateStates({ leg_press: st(150, 10), farmer_carry: st(35, 40) }, program, 'sbcc')!
    expect(m['leg_press@sbcc'].load).toBe(150)
    expect(m.leg_press).toBeUndefined()
    expect(m.farmer_carry.load).toBe(35)
    expect(migrateStates(m, program, 'sbcc')).toBeNull()
  })
})

describe('home workout', () => {
  const base = { program, gym, week: 3, phase: learn, deload: false, gapStage: null, restSeconds: 75, now: 1 }
  it('runs the home floor routine with 45 s rest and 30 lb goblet squat', () => {
    const w = buildWorkout({ ...base, key: 'H', mode: 'standard', states: {} })
    expect(w.exercises.map(e => e.exerciseId)).toEqual(['glute_bridge', 'dead_bug', 'side_plank', 'bird_dog', 'goblet_squat', 'hip_flexor_stretch', 'open_book'])
    expect(w.restSeconds).toBe(45)
    expect(w.exercises[4].sets[0].weight).toBe(30)
  })
  it('never changes gym progression, even for shared exercises', () => {
    const states = { dead_bug: st(null, 10), goblet_squat: st(30, 10) }
    const w = buildWorkout({ ...base, key: 'H', mode: 'standard', states })
    for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
    expect(finishWorkout(w, program, gym, states, 2).states).toEqual(states)
  })
  it('home sessions are not gym sessions (rotation, weekly 3, gap rule)', () => {
    expect(isGymSession({ key: 'H' })).toBe(false)
    expect(isGymSession({ key: 'A' })).toBe(true)
  })
})

describe('bonus modules', () => {
  const base = { program, gym, week: 2, phase: learn, deload: false, gapStage: null, restSeconds: 75, now: 1 }
  it('every module builds and uses 45 s rest', () => {
    for (const m of program.plusModules) {
      const w = buildWorkout({ ...base, key: m.id, mode: 'standard', states: {} })
      expect(w.exercises.length, m.id).toBe(m.items.length)
      expect(w.restSeconds).toBe(45)
      expect(workoutDef(program, m.id).name).toBe(m.name)
    }
  })
  it('bonus sessions are not gym sessions', () => {
    expect(isGymSession({ key: 'balance' })).toBe(false)
    expect(isGymSession({ key: 'B' })).toBe(true)
  })
  it('Balance is suggested first; Power unlocks in week 5', () => {
    expect(program.plusModules.find(m => m.suggested)?.id).toBe('balance')
    expect(program.plusModules.find(m => m.id === 'power')?.unlockWeek).toBe(5)
  })
  it('bonus exercises progress on their own and leave A/B alone', () => {
    const states = { hex_bar_deadlift: st(105, 8) }
    const w = buildWorkout({ ...base, key: 'arms', mode: 'standard', states })
    for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
    const r = finishWorkout(w, program, gym, states, 2)
    expect(r.states.hex_bar_deadlift).toEqual(states.hex_bar_deadlift)
    expect(r.states.db_curl).toMatchObject({ load: 15, target: 13 })
    expect(r.states['triceps_pushdown@g']).toMatchObject({ load: 20 })
  })
  it('timed holds progress 5 s at a time', () => {
    const r = updateLiftState(def('dead_hang'), st(null, 15), working(3, null, 15), [], ctx([15, 30]))
    expect(r.state.target).toBe(20)
    const top = updateLiftState(def('single_leg_stance'), st(null, 30), working(3, null, 30), [], ctx([30, 30]))
    expect(top.change.message).toContain('Eyes closed')
  })
})

describe('paired mode', () => {
  const base = { program, gym, week: 1, phase: learn, deload: false, gapStage: null, restSeconds: 75, states: {}, now: 1 }
  const ids = (w: ActiveWorkout) => w.exercises.map(e => e.exerciseId)
  /** Tap Done on the current set and follow the app wherever it goes; returns [exercise, warm-up?, rest?] for each tap. */
  const run = (w: ActiveWorkout) => {
    const log: [string, boolean, boolean][] = []
    for (let guard = 0; guard < 100; guard++) {
      let ex = w.exercises[w.cursor]
      let i = ex.sets.findIndex(s => !s.done)
      if (i === -1) {
        const n = nextIndex(w, program)
        if (n >= w.exercises.length) break
        w.cursor = n
        continue
      }
      ex.sets[i].done = true
      const r = afterSet(w, program, w.cursor, i, 0)
      log.push([ex.exerciseId, ex.sets[i].warmup, r.restEndsAt !== null])
      w.cursor = r.cursor
    }
    return log
  }

  it('is off by default and leaves the order alone', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard' })
    expect(w.paired).toBeUndefined()
    expect(w.restSeconds).toBe(75)
    expect(partnerIndex(w, program, 1)).toBe(-1)
  })
  it('puts each pair side by side and uses one shared rest', () => {
    const a = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    expect(ids(a)).toEqual(['hex_bar_deadlift', 'machine_chest_press', 'standing_cable_row', 'goblet_squat_to_bench', 'dead_bug', 'farmer_carry'])
    expect(a.restSeconds).toBe(rules.pairRestSeconds)
    const b = buildWorkout({ ...base, key: 'B', mode: 'standard', paired: true })
    expect(ids(b)).toEqual(['leg_press', 'pallof_press', 'assisted_pull_up', 'half_kneeling_db_press', 'db_step_up', 'back_extension', 'cable_crunch', 'suitcase_carry'])
  })
  it('pairs back extension with cable crunch in Workout B', () => {
    const w = buildWorkout({ ...base, key: 'B', mode: 'standard', paired: true })
    const i = w.exercises.findIndex(e => e.exerciseId === 'back_extension')
    expect(w.exercises[partnerIndex(w, program, i)].exerciseId).toBe('cable_crunch')
  })
  it('alternates one set of each, resting only after the second', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    const log = run(w).filter(([id, warm]) => !warm && (id === 'machine_chest_press' || id === 'standing_cable_row'))
    expect(log).toEqual([
      ['machine_chest_press', false, false], ['standing_cable_row', false, true],
      ['machine_chest_press', false, false], ['standing_cable_row', false, true],
      ['machine_chest_press', false, false], ['standing_cable_row', false, true]
    ])
  })
  it('does every set of every exercise, and unpaired lifts stay straight sets', () => {
    const w = buildWorkout({ ...base, key: 'B', mode: 'standard', paired: true })
    const total = w.exercises.reduce((n, e) => n + e.sets.length, 0)
    const log = run(w)
    expect(log).toHaveLength(total)
    expect(w.exercises.every(e => e.sets.every(s => s.done))).toBe(true)
    const steps = log.filter(([id]) => id === 'db_step_up')
    expect(steps.length).toBeGreaterThan(1)
    // Straight sets: consecutive, each followed by a rest.
    const first = log.findIndex(([id]) => id === 'db_step_up')
    expect(log.slice(first, first + steps.length).every(([id, , rest]) => id === 'db_step_up' && rest)).toBe(true)
    // No rest after the very last set.
    expect(log[log.length - 1][2]).toBe(false)
  })
  it('warm-ups for both come first, then the rounds start', () => {
    const states = { 'machine_chest_press@g': st(100, 10), 'standing_cable_row@g': st(80, 10) }
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true, states })
    const log = run(w).filter(([id]) => id === 'machine_chest_press' || id === 'standing_cable_row')
    expect(log.slice(0, 4)).toEqual([
      ['machine_chest_press', true, false], ['standing_cable_row', true, true],
      ['machine_chest_press', false, false], ['standing_cable_row', false, true]
    ])
  })
  it('uneven pairs (goblet 3 sets, dead bug 2) finish with straight sets', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    const log = run(w).filter(([id, warm]) => !warm && (id === 'goblet_squat_to_bench' || id === 'dead_bug')).map(([id]) => id)
    expect(log).toEqual(['goblet_squat_to_bench', 'dead_bug', 'goblet_squat_to_bench', 'dead_bug', 'goblet_squat_to_bench'])
  })
  it('a skipped partner hands back to straight sets', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    w.exercises[2].skipped = true
    const cp = w.exercises[1]
    const i = cp.sets.findIndex(s => !s.done)
    cp.sets[i].done = true
    const r = afterSet(w, program, 1, i, 0)
    expect(r.cursor).toBe(1)
    expect(r.restEndsAt).not.toBeNull()
  })
  it('"Next" steps over a partner that is already finished', () => {
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    w.exercises[3].sets.forEach(s => (s.done = true))
    w.exercises[4].sets.forEach(s => (s.done = true))
    w.cursor = 3
    expect(nextIndex(w, program)).toBe(5)
  })
  it('Express keeps only pairs that are both in it', () => {
    const b = buildWorkout({ ...base, key: 'B', mode: 'express', paired: true })
    expect(ids(b)).toEqual(['leg_press', 'assisted_pull_up', 'half_kneeling_db_press', 'suitcase_carry'])
    expect(b.restSeconds).toBe(60)
    expect(partnerIndex(b, program, 0)).toBe(-1)
    expect(partnerIndex(b, program, 1)).toBe(2)
  })
  it('home and bonus sessions are never paired', () => {
    const h = buildWorkout({ ...base, key: 'H', mode: 'standard', paired: true })
    expect(h.paired).toBeUndefined()
  })
  it('progression still works per exercise and the session is marked paired', () => {
    const states = { hex_bar_deadlift: st(105, 10), 'machine_chest_press@g': st(100, 12) }
    const w = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true, states })
    run(w)
    const r = finishWorkout(w, program, gym, states, 2)
    expect(r.states.hex_bar_deadlift.load).toBe(115)
    expect(r.states['machine_chest_press@g'].load).toBe(105)
    expect(r.session.paired).toBe(true)
  })
  it('a paired session is estimated shorter', () => {
    const defs = exerciseMap(program)
    const plain = buildWorkout({ ...base, key: 'A', mode: 'standard' })
    const paired = buildWorkout({ ...base, key: 'A', mode: 'standard', paired: true })
    expect(estimateMinutes(paired, defs, program)).toBeLessThan(estimateMinutes(plain, defs, program))
  })
})
