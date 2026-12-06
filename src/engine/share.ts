// Plain-text share messages for the iOS share sheet.
import type { Change } from './progression'
import type { CompletedSession } from './session'
import { exerciseMap, isGymSession, workoutDef } from './session'
import { programWeek, phaseFor, sessionsThisWeek, streakWeeks, weekKey } from './schedule'
import type { ExercisePlan } from './progression'
import { dayKey, dayStatus, type ProteinAnswer, type ProteinEntry } from './protein'
import type { ExerciseDef, Flag, Program, Walk } from './types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Unambiguous GDocP-style date: 05-Dec-2026, or 05-Dec without the year. */
export function gdpDate(d: Date, withYear = false): string {
  return `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}${withYear ? `-${d.getFullYear()}` : ''}`
}

const FLAG_LABEL: Record<Flag, string> = {
  too_easy: 'Too easy', too_hard: 'Too hard', confusing: 'Confusing', too_long: 'Took too long', pain: 'Pain'
}
const FLAG_ORDER: Flag[] = ['pain', 'too_hard', 'confusing', 'too_long', 'too_easy']

function headline(s: CompletedSession, program: Program): string {
  const name = workoutDef(program, s.key).name
  if (s.key === 'H') return `🏠 ${name} done!`
  if (!isGymSession(s)) return `✨ ${name} bonus done!`
  const mode = s.mode === 'express' ? ' (Express)' : s.mode === 'light' ? ' (lighter day)' : ''
  return `💪 ${name}${mode} done!`
}

function loadText(c: Change, assisted: boolean): string {
  return assisted ? `assistance ${c.fromLoad}→${c.toLoad} lb` : `${c.fromLoad}→${c.toLoad} lb`
}

/** Flags grouped by type: "Too hard: Leg press, Pallof press". */
function flagLines(sessions: CompletedSession[], program: Program): string[] {
  const defs = exerciseMap(program)
  const by = new Map<Flag, Set<string>>()
  for (const s of sessions) for (const e of s.exercises) for (const f of e.flags) {
    if (!by.has(f)) by.set(f, new Set())
    by.get(f)!.add(defs.get(e.exerciseId)?.name ?? e.exerciseId)
  }
  return FLAG_ORDER.filter(f => by.has(f)).map(f => `${FLAG_LABEL[f]}: ${[...by.get(f)!].join(', ')}`)
}

const unit = (d: ExerciseDef) => (d.unit === 'm' ? ' m' : d.unit === 's' ? ' s' : '') + (d.perSide ? '/side' : '')

/** "Hex bar deadlift: 65 lb × 8, 8, 8 (1 hard)". Working sets only. */
export function exerciseLine(e: ExercisePlan, def: ExerciseDef): string {
  const sets = e.sets.filter(x => !x.warmup && x.done)
  if (e.skipped || sets.length === 0) return `${def.name}: skipped`
  const reps = sets.map(x => `${x.reps}`)
  let body: string
  if (def.kind === 'bodyweight') body = `${reps.join(', ')}${unit(def)}`
  else {
    const same = sets.every(x => x.weight === sets[0].weight)
    const hand = def.loadNote === 'per hand' ? ', each hand' : ''
    const lb = (w: number | null) => (def.kind === 'assisted' ? `${w} lb assist` : def.id === 'db_step_up' && w === 0 ? 'bodyweight' : `${w} lb`)
    if (same) body = `${lb(sets[0].weight)} × ${reps.join(', ')}${unit(def)}${hand}`
    else {
      // Group identical consecutive sets: "35 lb × 40 m, 50 lb × 70 m (×2)".
      const groups: { w: number | null; r: number; n: number }[] = []
      for (const x of sets) {
        const g = groups[groups.length - 1]
        if (g && g.w === x.weight && g.r === x.reps) g.n++
        else groups.push({ w: x.weight, r: x.reps, n: 1 })
      }
      body = groups.map(g => `${lb(g.w)} × ${g.r}${unit(def)}${g.n > 1 ? ` (×${g.n})` : ''}`).join(', ') + hand
    }
  }
  const hard = sets.filter(x => x.effort === 'hard').length
  const easy = sets.filter(x => x.effort === 'easy').length
  const notes = [hard && `${hard} hard`, easy && `${easy} easy`].filter(Boolean)
  return `${def.name}: ${body}${notes.length ? ` (${notes.join(', ')})` : ''}`
}

function exerciseLines(s: CompletedSession, program: Program): string[] {
  const defs = exerciseMap(program)
  return s.exercises.map(e => `• ${exerciseLine(e, defs.get(e.exerciseId)!)}`)
}

export interface ShareContext {
  program: Program
  sessions: CompletedSession[]
  walks: Walk[]
  name: string
  now: Date
  protein?: { entries: ProteinEntry[]; answers: Record<string, ProteinAnswer>; target: number }
}

/** "🥚 Protein ~115 g: 4 of 6 days (+1 close)" for the days of the week so far. */
function proteinLine(monday: Date, c: ShareContext): string | null {
  if (!c.protein) return null
  let hit = 0, close = 0, days = 0
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12)
    if (dayKey(d) > dayKey(c.now)) break
    days++
    const st = dayStatus(c.protein.entries, c.protein.answers, c.protein.target, dayKey(d))
    if (st === 'yes') hit++
    else if (st === 'close') close++
  }
  if (hit + close === 0 && !c.protein.entries.length && !Object.keys(c.protein.answers).length) return null
  return `🥚 Protein ~${c.protein.target} g: ${hit} of ${days} day${days > 1 ? 's' : ''}${close ? ` (+${close} close)` : ''}`
}

function streakLine(c: ShareContext): string {
  const gymDates = c.sessions.filter(isGymSession).map(s => new Date(s.startedAt))
  const all = [...c.sessions.map(s => new Date(s.startedAt)), ...c.walks.map(w => new Date(w.at))]
  const streak = streakWeeks(all, c.now)
  return `🔥 ${streak}-week streak · ${sessionsThisWeek(gymDates, c.now)} of 3 gym sessions this week`
}

export function sessionShareText(s: CompletedSession, c: ShareContext): string {
  const defs = exerciseMap(c.program)
  const mins = Math.max(1, Math.round((s.finishedAt - s.startedAt) / 60000))
  const sets = s.exercises.reduce((n, e) => n + e.sets.filter(x => x.done && !x.warmup).length, 0)
  const lines = [`Hey ${c.name} 👋`, '', headline(s, c.program), `${gdpDate(new Date(s.startedAt))} · ${mins} min · ${sets} sets${isGymSession(s) ? ` · week ${s.week}` : ''}`, '', ...exerciseLines(s, c.program), '']
  const ups = Object.entries(s.changes).filter(([, ch]) => ch.kind === 'load')
  for (const [id, ch] of ups) lines.push(`📈 ${defs.get(id)?.name}: ${loadText(ch, defs.get(id)?.kind === 'assisted')} next time`)
  const reps = Object.values(s.changes).filter(ch => ch.kind === 'reps').length
  if (reps) lines.push(`➕ More reps next time on ${reps} exercise${reps > 1 ? 's' : ''}`)
  const flags = flagLines([s], c.program)
  if (flags.length) lines.push('', '🗒 Notes for my coach:', ...flags.map(f => `• ${f}`))
  lines.push('', streakLine(c), '', 'Sent from Lift 🌈')
  return lines.join('\n')
}

/** Summary of the week containing `weekOf` (Monday–Sunday). */
export function weeklyShareText(weekOf: Date, c: ShareContext): string {
  const defs = exerciseMap(c.program)
  const key = weekKey(weekOf)
  const inWeek = c.sessions.filter(s => weekKey(new Date(s.startedAt)) === key)
  const gym = inWeek.filter(isGymSession)
  const home = inWeek.filter(s => s.key === 'H').length
  const bonus = inWeek.length - gym.length - home
  const walks = c.walks.filter(w => weekKey(new Date(w.at)) === key)
  const walkMin = walks.reduce((n, w) => n + w.minutes, 0)
  const [y, m, d] = key.split('-').map(Number)
  const monday = new Date(y, m - 1, d)
  const sunday = new Date(y, m - 1, d + 6)
  const isThisWeek = key === weekKey(c.now)
  const range = `${gdpDate(monday)} to ${gdpDate(sunday)}`

  const lines = [`Hey ${c.name} 👋`, '', isThisWeek ? `📅 This week (${range}), so far` : `📅 Last week (${range})`]
  const kinds = gym.map(s => s.key + (s.mode === 'express' ? ' express' : s.mode === 'light' ? ' light' : '')).join(', ')
  lines.push(`🏋️ Gym: ${gym.length} of 3${gym.length >= 3 ? ' ✅' : ''}${kinds ? ` (${kinds})` : ''}`)
  const extras = [home && `🏠 Home: ${home}`, bonus && `✨ Bonus: ${bonus}`, walks.length && `🐕 Walks: ${walks.length} (${walkMin} min)`].filter(Boolean)
  if (extras.length) lines.push(extras.join(' · '))
  const pl = proteinLine(monday, c)
  if (pl) lines.push(pl)

  // Each gym session with weights and reps.
  for (const s of [...gym].sort((a, b) => a.startedAt - b.startedAt)) {
    const at = new Date(s.startedAt)
    const day = `${at.toLocaleDateString('en-US', { weekday: 'short' })} ${gdpDate(at)}`
    lines.push('', `${day} · ${workoutDef(c.program, s.key).name}${s.mode === 'express' ? ' (Express)' : s.mode === 'light' ? ' (lighter)' : ''}`, ...exerciseLines(s, c.program))
  }

  // Lifts that went up this week: first "from" to last "to" per exercise.
  const ups = new Map<string, { from: number; to: number }>()
  for (const s of [...inWeek].sort((a, b) => a.startedAt - b.startedAt)) for (const [id, ch] of Object.entries(s.changes)) {
    if (ch.kind !== 'load' || ch.fromLoad === null || ch.toLoad === null) continue
    const prev = ups.get(id)
    ups.set(id, { from: prev?.from ?? ch.fromLoad, to: ch.toLoad })
  }
  if (ups.size) {
    lines.push('', '📈 Going up:')
    for (const [id, u] of ups) {
      const def = defs.get(id)
      lines.push(`• ${def?.name}: ${def?.kind === 'assisted' ? `assistance ${u.from}→${u.to}` : `${u.from}→${u.to}`} lb`)
    }
  }
  const flags = flagLines(inWeek, c.program)
  if (flags.length) lines.push('', '🗒 Notes for my coach:', ...flags.map(f => `• ${f}`))

  const gymDates = c.sessions.filter(isGymSession).map(s => new Date(s.startedAt))
  const week = gym.length ? gym[gym.length - 1].week : programWeek(gymDates, c.now)
  const phase = phaseFor(week, c.program.phases)
  const all = [...c.sessions.map(s => new Date(s.startedAt)), ...c.walks.map(w => new Date(w.at))]
  lines.push('', `🔥 ${streakWeeks(all, c.now)}-week streak · program week ${week} (${phase.name})`, '', 'Sent from Lift 🌈')
  return lines.join('\n')
}

/** Which week to share: this week if anything's logged, otherwise last week. */
export function weekToShare(c: ShareContext): Date {
  const k = weekKey(c.now)
  const any = c.sessions.some(s => weekKey(new Date(s.startedAt)) === k) || c.walks.some(w => weekKey(new Date(w.at)) === k)
  if (any) return c.now
  const last = new Date(c.now)
  last.setDate(last.getDate() - 7)
  return last
}

/** Open the share sheet, or copy to the clipboard where sharing isn't available. Returns what happened. */
export async function shareText(text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled'
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copied'
  } catch {
    return 'failed'
  }
}
