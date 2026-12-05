import { describe, expect, it } from 'vitest'
import programJson from '../src/data/program.json'
import type { Gym, Program } from '../src/engine/types'
import { buildWorkout, finishWorkout, type CompletedSession } from '../src/engine/session'
import { exerciseLine, gdpDate, sessionShareText, weeklyShareText, weekToShare } from '../src/engine/share'

const program = programJson as unknown as Program
const gym: Gym = { id: 'g', name: 'Test', hexBarWeight: 45 }
const learn = program.phases[0]

function session(key: string, at: Date, tweak?: (w: ReturnType<typeof buildWorkout>) => void, states = {}): CompletedSession {
  const w = buildWorkout({ program, key, mode: 'standard', gym, week: 1, phase: learn, deload: false, gapStage: null, restSeconds: 75, states, now: at.getTime() })
  for (const ex of w.exercises) ex.sets.forEach(s => (s.done = true))
  tweak?.(w)
  return finishWorkout(w, program, gym, states, at.getTime() + 52 * 60000).session
}

describe('share messages', () => {
  const mon = new Date(2026, 11, 7, 9)
  const a = session('A', mon, w => {
    w.exercises[0].sets[3].effort = 'hard'
    w.exercises[3].flags = ['too_hard']
    w.exercises[1].sets.forEach(s => { if (!s.warmup) s.weight = 30 })
  }, { farmer_carry: { load: 30, target: 40, hardStreak: 0, startLoad: 30 } })
  const ctx = { program, sessions: [a], walks: [{ id: 'w', at: mon.getTime() - 3600000, minutes: 25, pace: 'brisk' as const }], name: 'hype man', now: new Date(2026, 11, 7, 12) }

  it('after a workout: every exercise with weight and reps, notes and streak', () => {
    const t = sessionShareText(a, ctx)
    console.log('\n' + t + '\n')
    expect(t).toContain('Hey hype man')
    expect(t).toContain('07-Dec-2026 · 52 min · 17 sets')
    expect(t).toContain('Hex bar deadlift: 65 lb × 8, 8, 8 (1 hard)')
    expect(t).toContain('Machine chest press: 30 lb × 10, 10, 10')
    expect(t).toContain('Farmer carry: 30 lb × 40, 40, 40 m, each hand')
    expect(t).toContain('Dead bug: 8, 8/side')
    expect(t).toContain('Farmer carry: 30→35 lb next time')
    expect(t).toContain('Too hard: Goblet squat to bench')
    expect(t).toContain('1-week streak · 1 of 3 gym sessions this week')
  })
  it('weekly: counts, each session, what went up and coach notes', () => {
    const t = weeklyShareText(ctx.now, ctx)
    console.log('\n' + t + '\n')
    expect(t).toContain('This week (07-Dec-2026 to 13-Dec-2026), so far')
    expect(t).toContain('Gym: 1 of 3 (A)')
    expect(t).toContain('Walks: 1 (25 min)')
    expect(t).toContain('Mon 07-Dec-2026 · Workout A')
    expect(t).toContain('• Farmer carry: 30→35 lb')
    expect(t).toContain('program week 1 (Learn)')
  })
  it('assisted and mixed weights read clearly', () => {
    const b = session('B', mon, w => {
      const pu = w.exercises[1]
      pu.sets.filter(s => !s.warmup).forEach((s, i) => (s.weight = 90 - i * 5))
    })
    expect(exerciseLine(b.exercises[1], program.exercises.find(e => e.id === 'assisted_pull_up')!)).toBe('Assisted pull-up: 90 lb assist × 8, 85 lb assist × 8, 80 lb assist × 8')
  })
  it('groups repeated mixed-weight sets', () => {
    const a2 = session('A', new Date(2026, 11, 5, 9), w => {
      const fc = w.exercises[4].sets
      fc[0].weight = 35; fc[0].reps = 40; fc[1].weight = 50; fc[1].reps = 70; fc[2].weight = 50; fc[2].reps = 70
    })
    expect(exerciseLine(a2.exercises[4], program.exercises.find(e => e.id === 'farmer_carry')!)).toBe('Farmer carry: 35 lb × 40 m, 50 lb × 70 m (×2), each hand')
  })
  it('shares last week when nothing is logged yet this week', () => {
    const nextMon = new Date(2026, 11, 14, 8)
    expect(weekToShare({ ...ctx, now: nextMon }).getDate()).toBe(7)
    expect(weekToShare(ctx)).toBe(ctx.now)
    const last = weeklyShareText(weekToShare({ ...ctx, now: nextMon }), { ...ctx, now: nextMon })
    expect(last).toContain('Last week (07-Dec-2026 to 13-Dec-2026)')
  })
  it('formats dates as DD-MMM-YYYY', () => {
    expect(gdpDate(new Date(2026, 0, 5))).toBe('05-Jan-2026')
    expect(gdpDate(new Date(2026, 10, 30))).toBe('30-Nov-2026')
  })
})
