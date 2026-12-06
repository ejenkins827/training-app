import { describe, expect, it } from 'vitest'
import programJson from '../src/data/program.json'
import type { Program } from '../src/engine/types'
import { dayKey, dayStatus, gramsOn, needsYesterdayQuestion, type ProteinEntry } from '../src/engine/protein'
import { weeklyShareText } from '../src/engine/share'

const at = (d: number, h: number, grams: number): ProteinEntry => ({ id: `${d}-${h}-${grams}`, at: new Date(2026, 11, d, h).getTime(), grams, name: 'x' })
const now = new Date(2026, 11, 6, 8) // Sun 06-Dec, morning

describe('protein', () => {
  it('totals grams per local day', () => {
    const e = [at(5, 8, 22), at(5, 19, 40), at(6, 7, 12)]
    expect(gramsOn(e, '2026-12-05')).toBe(62)
    expect(gramsOn(e, dayKey(now))).toBe(12)
  })
  it('asks about yesterday only if tap-logging fell short and it is unanswered', () => {
    expect(needsYesterdayQuestion([], {}, 115, now)).toBe(true)
    expect(needsYesterdayQuestion([at(5, 9, 60)], {}, 115, now)).toBe(true)
    expect(needsYesterdayQuestion([at(5, 9, 60), at(5, 18, 60)], {}, 115, now)).toBe(false)
    expect(needsYesterdayQuestion([], { '2026-12-05': 'no' }, 115, now)).toBe(false)
    expect(needsYesterdayQuestion([], { '2026-12-05': 'skip' }, 115, now)).toBe(false)
  })
  it('a fully tap-logged day counts as hit, otherwise the answer', () => {
    expect(dayStatus([at(5, 9, 120)], {}, 115, '2026-12-05')).toBe('yes')
    expect(dayStatus([at(5, 9, 50)], { '2026-12-05': 'close' }, 115, '2026-12-05')).toBe('close')
    expect(dayStatus([], { '2026-12-05': 'skip' }, 115, '2026-12-05')).toBeNull()
  })
  it('weekly share shows protein days', () => {
    const t = weeklyShareText(now, {
      program: programJson as unknown as Program, sessions: [], walks: [], name: 'hype man', now,
      protein: { entries: [at(1, 9, 120), at(3, 9, 115)], answers: { '2026-12-02': 'close', '2026-11-30': 'no' }, target: 115 }
    })
    expect(t).toContain('🥚 Protein ~115 g: 2 of 7 days (+1 close)')
  })
})
