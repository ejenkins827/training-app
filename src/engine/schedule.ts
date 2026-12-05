import type { Phase, Rules, WorkoutKey } from './types'

const DAY = 86_400_000

/** Local date at midnight. */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Monday-start week key, e.g. "2026-12-07". */
export function weekKey(d: Date): string {
  const day = startOfDay(d)
  const offset = (day.getDay() + 6) % 7 // Mon=0 … Sun=6
  const mon = new Date(day.getFullYear(), day.getMonth(), day.getDate() - offset)
  return `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`
}

export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY)
}

/**
 * Program week for a session happening `now`: weeks that contain at least one gym session count,
 * calendar weeks with none don't. Week 1 = first week you train.
 */
export function programWeek(sessionDates: Date[], now: Date): number {
  const current = weekKey(now)
  const earlier = new Set(sessionDates.map(weekKey).filter(k => k < current))
  return earlier.size + 1
}

export function phaseFor(week: number, phases: Phase[]): Phase {
  return phases.find(p => week >= p.firstWeek && week <= p.lastWeek) ?? phases[phases.length - 1]
}

export function isDeload(week: number, rules: Rules): boolean {
  return rules.deloadWeeks.includes(week)
}

export function nextWorkoutKey(lastKey: WorkoutKey | null): WorkoutKey {
  return lastKey === 'A' ? 'B' : 'A'
}

/**
 * Rebuild-after-gap stage for the next session: 0 = first session back (e.g. 80%), 1 = second (90%), null = normal.
 * `rebuildNext` is what the previous session left behind.
 */
export function gapStage(lastSession: Date | null, now: Date, rebuildNext: number | null, rules: Rules): number | null {
  if (lastSession && daysBetween(lastSession, now) > rules.gapDays) return 0
  return rebuildNext
}

export function nextRebuild(stage: number | null, rules: Rules): number | null {
  if (stage === null) return null
  return stage + 1 < rules.gapFactors.length ? stage + 1 : null
}

export function sessionsThisWeek(sessionDates: Date[], now: Date): number {
  const k = weekKey(now)
  return sessionDates.filter(d => weekKey(d) === k).length
}

/**
 * Streak in weeks: consecutive weeks with any logged activity (gym at any level, or a walk).
 * The current week only breaks the streak once it's over.
 */
export function streakWeeks(activityDates: Date[], now: Date): number {
  const keys = new Set(activityDates.map(weekKey))
  const cursor = startOfDay(now)
  let n = 0
  if (keys.has(weekKey(cursor))) n++
  cursor.setDate(cursor.getDate() - 7)
  while (keys.has(weekKey(cursor))) {
    n++
    cursor.setDate(cursor.getDate() - 7)
  }
  return n
}
