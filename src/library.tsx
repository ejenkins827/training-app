import { useState } from 'preact/hooks'
import type { Program } from './engine/types'

export function Library({ program, initialId, onBack }: { program: Program; initialId?: string; onBack: () => void }) {
  const [id, setId] = useState<string | undefined>(initialId)
  const [q, setQ] = useState('')
  const ex = id ? program.exercises.find(e => e.id === id) : undefined

  if (ex) {
    const swaps = program.travelSwaps.find(s => s.exercise === ex.id)
    const name = (i: string) => program.exercises.find(e => e.id === i)?.name ?? i
    return (
      <main class="library">
        <header class="topbar"><button class="link" onClick={() => (initialId ? onBack() : setId(undefined))}>‹ Back</button><span /></header>
        <section class="card">
          <div class="muted small">{ex.group}</div>
          <h1>{ex.name}</h1>
          <div class="muted">{ex.equipment}</div>
          <p>{ex.description}</p>
          <h2>Form cues</h2>
          <ul>{ex.cues.map(c => <li>{c}</li>)}</ul>
          <p class="purpose"><strong>For:</strong> {ex.purpose}</p>
          {ex.harderVariation && <p><strong>Harder version:</strong> {ex.harderVariation}</p>}
          {swaps && <p><strong>Travel:</strong> hotel gym: {name(swaps.hotelGym)} · hotel room: {name(swaps.hotelRoom)}</p>}
          {ex.video
            ? <a class="secondary" href={ex.video} target="_blank" rel="noopener">▶ Watch demo</a>
            : <p class="muted small">Video: none yet. Add a link in program.json ("video").</p>}
        </section>
      </main>
    )
  }

  const ql = q.trim().toLowerCase()
  const list = program.exercises.filter(e => !ql || e.name.toLowerCase().includes(ql) || e.purpose.toLowerCase().includes(ql))
  const groups = [...new Set(list.map(e => e.group))]
  return (
    <main class="library">
      <header class="topbar"><button class="link" onClick={onBack}>‹ Back</button><div class="title">Exercise library</div><span /></header>
      <input class="text search" type="search" placeholder="Search exercises" value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} aria-label="Search exercises" />
      {groups.map(g => (
        <section>
          <h2 class="group">{g}</h2>
          <ul class="list">
            {list.filter(e => e.group === g).map(e => (
              <li><button onClick={() => setId(e.id)}><strong>{e.name}</strong><span class="muted small">{e.purpose}</span></button></li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
