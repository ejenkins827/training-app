import { useState } from 'preact/hooks'
import { dayKey, gramsOn, needsYesterdayQuestion, yesterday, type ProteinAnswer, type ProteinEntry, type ProteinFood } from './engine/protein'
import type { AppData } from './store'
import { Stepper } from './ui'

export function ProteinCard({ data, update, toast }: {
  data: AppData
  update: (p: Partial<AppData>) => void
  toast: (text: string, undo?: () => void) => void
}) {
  const [editing, setEditing] = useState(false)
  const [custom, setCustom] = useState<string | null>(null)
  const p = data.settings.protein
  const now = new Date()
  const today = gramsOn(data.protein, dayKey(now))
  const pct = Math.min(1, today / p.target)
  const yKey = dayKey(yesterday(now))
  const yLogged = gramsOn(data.protein, yKey)
  const ask = needsYesterdayQuestion(data.protein, data.proteinAnswers, p.target, now)

  const add = (grams: number, name: string) => {
    if (!(grams > 0)) return
    const e: ProteinEntry = { id: `p${Date.now()}`, at: Date.now(), grams: Math.round(grams), name }
    const next = [...data.protein, e]
    update({ protein: next })
    toast(`+${e.grams} g ${name} ✓`, () => update({ protein: next.filter(x => x.id !== e.id) }))
  }
  const answer = (a: ProteinAnswer) => update({ proteinAnswers: { ...data.proteinAnswers, [yKey]: a } })
  const setFoods = (foods: ProteinFood[]) => update({ settings: { ...data.settings, protein: { ...p, foods } } })
  const setFood = (id: string, patch: Partial<ProteinFood>) => setFoods(p.foods.map(f => (f.id === id ? { ...f, ...patch } : f)))

  return (
    <section class="card protein">
      {ask && (
        <div class="retro">
          <div><strong>Yesterday's protein:</strong> did you get about {p.target} g?{yLogged > 0 && <span class="muted"> ({yLogged} g tap-logged)</span>}</div>
          <div class="seg">
            {(['yes', 'close', 'no'] as const).map(a => <button onClick={() => answer(a)}>{a === 'yes' ? 'Yes' : a === 'close' ? 'Close' : 'No'}</button>)}
          </div>
          <button class="link small" onClick={() => answer('skip')}>Skip</button>
        </div>
      )}

      <div class="row between">
        <div><strong>🥚 Protein today</strong> <span class={today >= p.target ? 'up' : 'muted'}>{today} / {p.target} g{today >= p.target ? ' ✓' : ''}</span></div>
        <button class="link small" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>
      </div>
      <div class="pbar" role="progressbar" aria-valuemin={0} aria-valuemax={p.target} aria-valuenow={today}><span style={`width:${pct * 100}%`} /></div>

      {!editing && (
        <div class="flags">
          {p.foods.map(f => <button class="chip" onClick={() => add(f.grams, f.name)}>{f.name} +{f.grams}</button>)}
          {custom === null
            ? <button class="chip" onClick={() => setCustom('')}>+ grams</button>
            : (
              <span class="row gap">
                <input class="text gin" type="number" inputmode="numeric" placeholder="g" aria-label="Grams of protein" value={custom}
                  onInput={e => setCustom((e.target as HTMLInputElement).value)}
                  onKeyDown={e => { if (e.key === 'Enter') { add(Number(custom), 'Other'); setCustom(null) } }} />
                <button class="chip on" onClick={() => { add(Number(custom), 'Other'); setCustom(null) }}>Add</button>
              </span>
            )}
        </div>
      )}

      {editing && (
        <div class="pedit">
          <Stepper label="Daily target (g)" value={p.target} step={5} min={20} onChange={v => update({ settings: { ...data.settings, protein: { ...p, target: v } } })} />
          {p.foods.map(f => (
            <div class="pfood">
              <input class="text" value={f.name} aria-label="Food name" onInput={e => setFood(f.id, { name: (e.target as HTMLInputElement).value })} />
              <Stepper label="grams protein" value={f.grams} step={1} min={1} onChange={v => setFood(f.id, { grams: v })} />
              <button class="link danger small" onClick={() => setFoods(p.foods.filter(x => x.id !== f.id))}>Remove {f.name}</button>
            </div>
          ))}
          <button class="secondary" onClick={() => setFoods([...p.foods, { id: `f${Date.now()}`, name: 'New food', grams: 10 }])}>+ New food button</button>
          <p class="muted small">Tip: grams of protein are on the nutrition label. Greek yogurt is ~17 g per ¾ cup, nuts ~5 g per handful, one egg ~6 g, hummus ~5 g per ¼ cup.</p>
        </div>
      )}
    </section>
  )
}
