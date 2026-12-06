// Protein tracking: tap-logged grams per day, plus a morning yes/close/no question for
// days that weren't fully tap-logged.

export interface ProteinFood {
  id: string
  name: string
  grams: number
}

export interface ProteinEntry {
  id: string
  at: number
  grams: number
  name: string
}

export type ProteinAnswer = 'yes' | 'close' | 'no' | 'skip'

export interface ProteinSettings {
  target: number
  foods: ProteinFood[]
}

export const defaultProtein: ProteinSettings = {
  target: 115,
  foods: [
    { id: 'yogurt', name: 'Yogurt + nuts', grams: 22 },
    { id: 'eggs', name: 'Eggs ×2', grams: 12 },
    { id: 'hummus', name: 'Hummus', grams: 5 }
  ]
}

/** Local calendar day, e.g. "2026-12-06". */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function yesterday(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12)
}

export function gramsOn(entries: ProteinEntry[], day: string): number {
  return entries.filter(e => dayKey(new Date(e.at)) === day).reduce((n, e) => n + e.grams, 0)
}

/** Ask about yesterday only if tap-logging didn't already reach the target and it hasn't been answered. */
export function needsYesterdayQuestion(entries: ProteinEntry[], answers: Record<string, ProteinAnswer>, target: number, now: Date): boolean {
  const y = dayKey(yesterday(now))
  return !(y in answers) && gramsOn(entries, y) < target
}

/** Did a day hit the target? Tap-logged total wins; otherwise the morning answer. */
export function dayStatus(entries: ProteinEntry[], answers: Record<string, ProteinAnswer>, target: number, day: string): 'yes' | 'close' | 'no' | null {
  if (gramsOn(entries, day) >= target) return 'yes'
  const a = answers[day]
  return a && a !== 'skip' ? a : null
}
