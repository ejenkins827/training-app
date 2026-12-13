import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import programJson from './data/program.json'
import type { Effort, ExerciseDef, Flag, Gym, Mode, Program, Settings, Walk, WorkoutKey } from './engine/types'
import { afterSet, buildWorkout, estimateMinutes, exerciseMap, finishWorkout, hasPairs, isGymSession, migrateStates, nextIndex, partnerIndex, stateKey, switchToExpress, workoutDef, type ActiveWorkout, type CompletedSession } from './engine/session'
import { gapStage, isDeload, nextRebuild, nextWorkoutKey, phaseFor, programWeek, sessionsThisWeek, streakWeeks, daysBetween } from './engine/schedule'
import { loadBase, platesPerSide } from './engine/progression'
import { addSession, addWalk, deleteWalk, exportJSON, importJSON, loadAll, saveKV, type AppData } from './store'
import { haptic, sounds, unlockAudio } from './feedback'
import { Library } from './library'
import { Stepper } from './ui'
import { ProteinCard } from './protein-ui'
import { sessionShareText, shareText, weeklyShareText, weekToShare } from './engine/share'

const program = programJson as unknown as Program
const defs = exerciseMap(program)

type Screen = { name: 'home' } | { name: 'workout' } | { name: 'done'; session: CompletedSession } | { name: 'library'; id?: string } | { name: 'settings' }

export function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [screen, setScreen] = useState<Screen>({ name: 'home' })

  useEffect(() => {
    loadAll().then(d => {
      const moved = migrateStates(d.states, program, d.settings.activeGymId)
      if (moved) { d.states = moved; saveKV('states', moved) }
      setData(d)
      if (d.active) setScreen({ name: 'workout' })
    })
  }, [])

  if (!data) return <div class="loading">Loading…</div>

  const update = (patch: Partial<AppData>) => {
    setData(prev => ({ ...prev!, ...patch }))
    for (const k of ['settings', 'states', 'meta', 'active', 'protein', 'proteinAnswers'] as const) if (k in patch) saveKV(k, patch[k] ?? null)
  }

  const gym = data.settings.gyms.find(g => g.id === data.settings.activeGymId) ?? data.settings.gyms[0]

  const finish = (w: ActiveWorkout) => {
    const now = Date.now()
    const { states, session } = finishWorkout(w, program, gym, data.states, now)
    addSession(session)
    setData(prev => ({ ...prev!, sessions: [...prev!.sessions, session] }))
    const meta = !isGymSession(w) ? data.meta : { ...data.meta, rebuildNext: nextRebuild(w.gapStage, program.rules) }
    update({ states, active: null, meta })
    if (data.settings.sound) sounds.finish()
    setScreen({ name: 'done', session })
  }

  /** Start a home or bonus session (not part of the A/B rotation). */
  const startExtra = (key: string) => {
    const c = planContext(data, new Date())
    update({ active: buildWorkout({
      program, key, mode: 'standard', gym, week: c.week, phase: c.phase, deload: false, gapStage: null,
      restSeconds: data.settings.restSeconds, states: data.states, now: Date.now()
    }) })
    setScreen({ name: 'workout' })
  }

  return (
    <div class="app" onPointerDown={unlockAudio}>
      {screen.name === 'home' && <Home data={data} gym={gym} update={update} setData={setData} go={setScreen} startExtra={startExtra} />}
      {screen.name === 'workout' && data.active && (
        <WorkoutScreen
          w={data.active}
          data={data}
          gym={gym}
          save={w => update({ active: w })}
          saveSettings={s => update({ settings: s })}
          finish={finish}
          abandon={() => { update({ active: null }); setScreen({ name: 'home' }) }}
          openLibrary={id => setScreen({ name: 'library', id })}
        />
      )}
      {screen.name === 'workout' && !data.active && <Home data={data} gym={gym} update={update} setData={setData} go={setScreen} startExtra={startExtra} />}
      {screen.name === 'done' && <DoneScreen session={screen.session} data={data} gym={gym} update={update} onDone={() => setScreen({ name: 'home' })} startExtra={startExtra} />}
      {screen.name === 'library' && <Library program={program} initialId={screen.id} onBack={() => setScreen(data.active ? { name: 'workout' } : { name: 'home' })} />}
      {screen.name === 'settings' && <SettingsScreen data={data} update={update} onBack={() => setScreen({ name: 'home' })} />}
    </div>
  )
}

/* ---------------- Encouragement ---------------- */

const DAY_LINES = [
  'Show up. The app handles the rest.',
  'Strong is a look, and you wear it well. 💅',
  'Walk in like you own the place. You kind of do.',
  'Be proud of every single rep. 🌈',
  'Main character energy, every set.',
  'Every rep is a deposit in the strength bank.',
  'Strong legs, steady balance, many good years.',
  "Today's best is enough.",
  'Small steps, done often, add up big.',
  "Muscle is the organ you can build at any age.",
  'Consistency beats intensity. Just start.',
  'The hardest part is walking through the door.'
]
const DONE_LINES = [
  'Slayed it. 💅',
  'That was a serve. 🌈',
  'Proud of you. Truly.',
  'Look at you, being strong and fabulous.',
  'Iconic behavior. ✨',
  'Stronger than yesterday.',
  'Future you says thank you.',
  'You showed up. That was the hard part.',
  'Bones, muscle and balance all got a deposit today.',
  'That is how strong is built: one set at a time.',
  'Nicely done. Go enjoy the rest of your day.'
]
const pick = (lines: string[], seed: number) => lines[Math.abs(Math.floor(seed)) % lines.length]

/* ---------------- Home ---------------- */

function planContext(data: AppData, now: Date) {
  // Only gym sessions drive rotation, weeks, the weekly 3 and the gap rule.
  const gymSessions = data.sessions.filter(isGymSession)
  const dates = gymSessions.map(s => new Date(s.startedAt))
  const last = gymSessions[gymSessions.length - 1] ?? null
  const week = programWeek(dates, now)
  const phase = phaseFor(week, program.phases)
  const stage = gapStage(last ? new Date(last.startedAt) : null, now, data.meta.rebuildNext, program.rules)
  return { dates, last, week, phase, deload: isDeload(week, program.rules), stage, key: nextWorkoutKey(last?.key ?? null) as WorkoutKey }
}

function Home({ data, gym, update, setData, go, startExtra }: { data: AppData; gym: Gym; update: (p: Partial<AppData>) => void; setData: (f: (d: AppData | null) => AppData | null) => void; go: (s: Screen) => void; startExtra: (key: string) => void }) {
  const now = new Date()
  const c = planContext(data, now)
  const [walkOpen, setWalkOpen] = useState(false)
  const [bonusOpen, setBonusOpen] = useState(false)
  // Paired mode is a per-session choice (quiet gym), so it starts off every time.
  const [paired, setPaired] = useState(false)
  const canPair = hasPairs(program, c.key)
  const [toast, setToastState] = useState<{ text: string; undo?: () => void } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const showToast = (text: string, undo?: () => void) => {
    setToastState({ text, undo })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToastState(null), 3500)
  }

  const make = (mode: Mode) => buildWorkout({
    program, key: c.key, mode, gym, week: c.week, phase: c.phase, deload: c.deload, gapStage: c.stage,
    restSeconds: data.settings.restSeconds, states: data.states, now: Date.now(), paired: paired && canPair
  })
  const preview = useMemo(() => make('standard'), [data.sessions.length, data.states, gym, data.settings.restSeconds, paired])
  const minutes = estimateMinutes(preview, defs, program)

  const start = (mode: Mode) => {
    update({ active: make(mode) })
    go({ name: 'workout' })
  }

  const thisWeek = sessionsThisWeek(c.dates, now)
  const activity = [...data.sessions.map(s => new Date(s.startedAt)), ...data.walks.map(w => new Date(w.at))]
  const extrasThisWeek = data.sessions.filter(s => !isGymSession(s) && sessionsThisWeek([new Date(s.startedAt)], now) === 1)
  const homeThisWeek = extrasThisWeek.filter(s => s.key === 'H').length
  const bonusThisWeek = extrasThisWeek.length - homeThisWeek
  const streak = streakWeeks(activity, now)
  const walksThisWeek = data.walks.filter(w => sessionsThisWeek([new Date(w.at)], now) === 1)
  const daysAway = c.last ? daysBetween(new Date(c.last.startedAt), now) : 0

  const logWalk = (minutes: number, pace: Walk['pace']) => {
    const w: Walk = { id: `w${Date.now()}`, at: Date.now(), minutes, pace }
    addWalk(w)
    setData(d => ({ ...d!, walks: [...d!.walks, w] }))
    setWalkOpen(false)
    showToast(`Logged: ${minutes} min ${pace} walk ✓`, () => {
      deleteWalk(w.id)
      setData(d => ({ ...d!, walks: d!.walks.filter(x => x.id !== w.id) }))
    })
  }

  return (
    <main class="home">
      <header class="topbar">
        <div class="muted">Week {c.week} · {c.phase.name}{c.deload ? ' · lighter week' : ''}</div>
        <div class="row gap">
          <button class="icon" aria-label="Exercise library" onClick={() => go({ name: 'library' })}>📖</button>
          <button class="icon" aria-label="Settings" onClick={() => go({ name: 'settings' })}>⚙︎</button>
        </div>
      </header>

      <p class="cheer">{pick(DAY_LINES, Math.floor(Date.now() / 86_400_000))}</p>

      {c.stage === 0 && daysAway > program.rules.gapDays && <div class="banner good">Welcome back. Weights adjusted for an easy restart.</div>}

      <section class="ringwrap">
        <Ring value={thisWeek} target={3} />
        <div class="grow">
          <div class="big">{thisWeek >= 3 ? 'Week done, icon! 🌈' : `${thisWeek} of 3 this week`}</div>
          <div class="muted">{streak > 0 ? `${streak}-week streak` : 'Any session or walk starts a streak ✨'}{homeThisWeek ? ` · ${homeThisWeek} home` : ''}{bonusThisWeek ? ` · ${bonusThisWeek} bonus` : ''}{walksThisWeek.length ? ` · ${walksThisWeek.length} walk${walksThisWeek.length > 1 ? 's' : ''}` : ''}</div>
          {(data.sessions.length > 0 || data.walks.length > 0) && (
            <button class="link sharelink" onClick={async () => {
              const ctx = { program, sessions: data.sessions, walks: data.walks, name: data.settings.shareName, now: new Date(), protein: { entries: data.protein, answers: data.proteinAnswers, target: data.settings.protein.target } }
              const r = await shareText(weeklyShareText(weekToShare(ctx), ctx))
              if (r === 'copied') showToast('Copied. Paste it into a text ✓')
            }}>📤 Share my week</button>
          )}
        </div>
      </section>

      {!data.active && <GymPicker settings={data.settings} gym={gym} onChange={settings => update({ settings })} />}

      {data.active ? (
        <button class="start" onClick={() => go({ name: 'workout' })}>
          <span class="start-title">Resume {workoutDef(program, data.active.key).name}</span>
          <span class="start-sub">Pick up where you left off</span>
        </button>
      ) : (
        <button class="start" onClick={() => start('standard')}>
          <span class="start-title">Start {workoutDef(program, c.key).name}</span>
          <span class="start-sub">{preview.exercises.length} exercises · ~{minutes} min{preview.paired ? ' · paired' : ''}</span>
        </button>
      )}

      {!data.active && canPair && (
        <button class={`pairtoggle ${paired ? 'on' : ''}`} role="switch" aria-checked={paired} onClick={() => setPaired(!paired)}>
          <span class="grow">
            <span class="pairtoggle-title">🔁 Pair up sets</span>
            <span class="muted small">{paired ? 'Alternate two exercises, one rest after both. Quiet-gym speed run ✨' : 'For a quiet gym: alternate two exercises, one rest after both.'}</span>
          </span>
          <span class="switch" aria-hidden="true"><span /></span>
        </button>
      )}

      {!data.active && (
        <div class="row gap wrap">
          <button class="secondary grow" onClick={() => start('express')}>⚡ Express ~20 min</button>
          <button class="secondary grow" onClick={() => start('light')}>😮‍💨 I'm wiped</button>
        </div>
      )}

      <div class="row gap wrap">
        {!data.active && <button class="secondary grow" onClick={() => startExtra('H')}>🏠 Home workout</button>}
        <button class="secondary grow" onClick={() => setWalkOpen(true)}>🐕 Log dog walk</button>
      </div>
      {!data.active && <button class="secondary" aria-expanded={bonusOpen} onClick={() => setBonusOpen(!bonusOpen)}>✨ Bonus modules (~10 min)</button>}
      {bonusOpen && <BonusPicker week={c.week} onPick={startExtra} />}

      <ProteinCard data={data} update={update} toast={showToast} />
      {walkOpen && <WalkSheet last={data.walks[data.walks.length - 1]} onSave={logWalk} onClose={() => setWalkOpen(false)} />}
      {toast && <div class="toast" role="status">{toast.text}{' '}
        {toast.undo && <button class="link" onClick={() => { toast.undo!(); setToastState(null) }}>Undo</button>}
      </div>}
    </main>
  )
}

function GymPicker({ settings, gym, onChange }: { settings: Settings; gym: Gym; onChange: (s: Settings) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const add = () => {
    const n = name.trim()
    if (!n) return
    const id = `g${Date.now()}`
    onChange({ ...settings, gyms: [...settings.gyms, { id, name: n, hexBarWeight: 45 }], activeGymId: id })
    setName('')
    setOpen(false)
  }
  return (
    <div class="gympick">
      <button class="gymbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>📍 {gym.name}</span><span class="muted">{open ? 'Close' : 'Change'}</span>
      </button>
      {open && (
        <div class="sheet">
          {settings.gyms.map(g => (
            <button class={`gymopt ${g.id === gym.id ? 'on' : ''}`} aria-pressed={g.id === gym.id}
              onClick={() => { onChange({ ...settings, activeGymId: g.id }); setOpen(false) }}>
              <span>{g.name}</span>{g.id === gym.id && <span>✓</span>}
            </button>
          ))}
          <div class="row gap">
            <input class="text" placeholder="New gym name" value={name} aria-label="New gym name"
              onInput={e => setName((e.target as HTMLInputElement).value)} onKeyDown={e => e.key === 'Enter' && add()} />
            <button class="secondary" disabled={!name.trim()} onClick={add}>Add</button>
          </div>
          <p class="muted small">Machine and cable weights are remembered separately at each gym. Dumbbells and carries are shared.</p>
        </div>
      )}
    </div>
  )
}

function BonusPicker({ week, onPick }: { week: number; onPick: (id: string) => void }) {
  return (
    <div class="sheet bonus">
      {program.plusModules.map(m => {
        const locked = week < m.unlockWeek
        return (
          <button class="gymopt" disabled={locked} onClick={() => onPick(m.id)}>
            <span><strong>{m.name}</strong>{m.suggested && <span class="tag">Start here</span>}</span>
            <span class="muted small">{locked ? `Unlocks week ${m.unlockWeek}` : `~${m.minutes} min`}</span>
          </button>
        )
      })}
      <p class="muted small">Bonus sessions keep your streak going. They don't count toward the 3 gym sessions or change your A/B weights.</p>
    </div>
  )
}

function Ring({ value, target }: { value: number; target: number }) {
  const r = 34, c = 2 * Math.PI * r
  const p = Math.min(1, value / target)
  return (
    <svg class="ring" viewBox="0 0 84 84" role="img" aria-label={`${value} of ${target} sessions this week`}>
      <defs>
        <linearGradient id="rainbow" x1="0" y1="0" x2="1" y2="1">
          {['#ff3b5c', '#ff8a3d', '#ffd23f', '#3ddc84', '#3fa7ff', '#a86bff'].map((c, i) => <stop offset={`${i * 20}%`} stop-color={c} />)}
        </linearGradient>
      </defs>
      <circle cx="42" cy="42" r={r} class="ring-bg" />
      <circle cx="42" cy="42" r={r} class="ring-fg" stroke-dasharray={`${c * p} ${c}`} transform="rotate(-90 42 42)" />
      <text x="42" y="49" text-anchor="middle" class="ring-text">{value}/{target}</text>
    </svg>
  )
}

function WalkSheet({ last, onSave, onClose }: { last?: Walk; onSave: (m: number, p: Walk['pace']) => void; onClose: () => void }) {
  const [min, setMin] = useState(last?.minutes ?? 25)
  const [pace, setPace] = useState<Walk['pace']>(last?.pace ?? 'brisk')
  return (
    <div class="sheet" role="dialog" aria-label="Log walk">
      <button class="primary huge" onClick={() => onSave(min, pace)}>Log {min} min {pace} walk</button>
      <Stepper label="Minutes" value={min} step={5} min={5} onChange={setMin} />
      <div class="seg">
        {(['easy', 'brisk'] as const).map(p => <button class={pace === p ? 'on' : ''} aria-pressed={pace === p} onClick={() => setPace(p)}>{p === 'easy' ? 'Easy' : 'Brisk'}</button>)}
      </div>
      <button class="link" onClick={onClose}>Cancel</button>
    </div>
  )
}

/* ---------------- Workout ---------------- */

const FLAGS: { id: Flag; label: string }[] = [
  { id: 'too_easy', label: 'Too easy' }, { id: 'too_hard', label: 'Too hard' }, { id: 'confusing', label: 'Confusing' },
  { id: 'too_long', label: 'Took too long' }, { id: 'pain', label: 'Pain' }
]

function loadLabel(def: ExerciseDef, weight: number | null, gym: Gym): string {
  if (weight === null) return ''
  if (def.kind === 'assisted') return `${weight} lb assist`
  if (def.loadBase === 'hexBar') return `${weight} lb`
  if (def.id === 'db_step_up' && weight === 0) return 'Bodyweight'
  return `${weight} lb${def.loadNote === 'per hand' ? ' each hand' : ''}`
}

function unitLabel(def: ExerciseDef): string {
  const u = def.unit === 'm' ? 'm' : def.unit === 's' ? 's' : 'reps'
  return def.perSide ? `${u} / side` : u
}

function WorkoutScreen({ w, data, gym, save, saveSettings, finish, abandon, openLibrary }: {
  w: ActiveWorkout; data: AppData; gym: Gym; save: (w: ActiveWorkout) => void; saveSettings: (s: Settings) => void
  finish: (w: ActiveWorkout) => void; abandon: () => void; openLibrary: (id: string) => void
}) {
  const [, tick] = useState(0)
  const [showInfo, setShowInfo] = useState(false)
  const [menu, setMenu] = useState(false)
  const [pulse, setPulse] = useState(0)
  const chimed = useRef<number | null>(null)
  const ex = w.exercises[w.cursor]
  const def = defs.get(ex.exerciseId)!
  const setIdx = ex.sets.findIndex(s => !s.done)
  const exDone = ex.skipped || setIdx === -1
  const nextIdx = nextIndex(w, program)
  const isLast = nextIdx >= w.exercises.length
  const partner = partnerIndex(w, program, w.cursor)
  const resting = w.restEndsAt !== null && w.restEndsAt > Date.now()
  const restLeft = w.restEndsAt ? Math.max(0, Math.ceil((w.restEndsAt - Date.now()) / 1000)) : 0
  const step = program.rules.loadStep

  useEffect(() => {
    if (!w.restEndsAt) return
    const id = setInterval(() => {
      tick(t => t + 1)
      if (w.restEndsAt && Date.now() >= w.restEndsAt && chimed.current !== w.restEndsAt) {
        chimed.current = w.restEndsAt
        if (data.settings.sound) sounds.restDone()
      }
    }, 250)
    return () => clearInterval(id)
  }, [w.restEndsAt])

  useEffect(() => setShowInfo(false), [w.cursor])

  const mutate = (fn: (d: ActiveWorkout) => void) => {
    const d = structuredClone(w)
    fn(d)
    save(d)
  }

  const changeWeight = (delta: number) => mutate(d => {
    const e = d.exercises[d.cursor]
    const s = e.sets[setIdx]
    const min = loadBase(def, gym)
    const nw = Math.max(min, (s.weight ?? 0) + delta)
    s.weight = nw
    // Carry the change to the remaining working sets.
    if (!s.warmup) e.sets.forEach((x, i) => { if (i > setIdx && !x.done && !x.warmup) x.weight = nw })
  })
  const changeReps = (delta: number) => mutate(d => {
    const s = d.exercises[d.cursor].sets[setIdx]
    s.reps = Math.max(0, s.reps + delta * (def.unit === 'm' ? 5 : def.unit === 's' ? 5 : 1))
  })

  const completeSet = () => {
    if (data.settings.haptics) haptic()
    if (data.settings.sound) sounds.set()
    setPulse(p => p + 1)
    mutate(d => {
      const e = d.exercises[d.cursor]
      e.sets[setIdx].done = true
      d.lastSet = [d.cursor, setIdx]
      const after = afterSet(d, program, d.cursor, setIdx, Date.now())
      d.cursor = after.cursor
      d.restEndsAt = after.restEndsAt
    })
  }

  const rate = (effort: Effort) => mutate(d => {
    if (!d.lastSet) return
    const [e, s] = d.lastSet
    const set = d.exercises[e].sets[s]
    set.effort = set.effort === effort ? undefined : effort
  })

  const toggleFlag = (f: Flag, i = w.cursor) => mutate(d => {
    const e = d.exercises[i]
    e.flags = e.flags.includes(f) ? e.flags.filter(x => x !== f) : [...e.flags, f]
  })

  const next = () => mutate(d => { d.cursor = Math.min(d.exercises.length - 1, nextIndex(d, program)); d.lastSet = null })
  const prev = () => mutate(d => { d.cursor = Math.max(0, d.cursor - 1); d.lastSet = null })
  const skipExercise = () => mutate(d => {
    const e = d.exercises[d.cursor]
    if (!e.sets.some(s => s.done)) e.skipped = true
    else e.sets = e.sets.filter(s => s.done)
    d.restEndsAt = null
    // Paired: carry on with the partner's sets.
    const j = partnerIndex(d, program, d.cursor)
    if (j !== -1 && !d.exercises[j].skipped && d.exercises[j].sets.some(s => !s.done)) { d.cursor = j; d.lastSet = null }
  })

  const setBar = (delta: number) => {
    const nb = Math.max(15, gym.hexBarWeight + delta)
    const diff = nb - gym.hexBarWeight
    saveSettings({ ...data.settings, gyms: data.settings.gyms.map(g => g.id === gym.id ? { ...g, hexBarWeight: nb, barConfirmed: true } : g) })
    // Keep the same plates on the bar for sets not yet done.
    mutate(d => d.exercises.forEach(e => {
      if (defs.get(e.exerciseId)?.loadBase === 'hexBar') e.sets.forEach(s => { if (!s.done && s.weight !== null) s.weight += diff })
    }))
  }

  const lastSetObj = w.lastSet ? w.exercises[w.lastSet[0]]?.sets[w.lastSet[1]] : null
  // Paired: the set you just finished may belong to the partner now waiting behind you.
  const showEffort = w.lastSet && (w.lastSet[0] === w.cursor || w.lastSet[0] === partner) && lastSetObj && !lastSetObj.warmup
  const ratedName = w.lastSet && w.lastSet[0] !== w.cursor ? defs.get(w.exercises[w.lastSet[0]].exerciseId)!.name : null
  // Flags for both exercises of a finished pair, in workout order.
  const partnerDone = partner !== -1 && (w.exercises[partner].skipped || w.exercises[partner].sets.every(s => s.done))
  const flagTargets = partnerDone ? [Math.min(w.cursor, partner), Math.max(w.cursor, partner)] : [w.cursor]
  const workingNo = (i: number) => ex.sets.slice(0, i + 1).filter(s => !s.warmup).length
  const cur = setIdx >= 0 ? ex.sets[setIdx] : null
  const phase = program.phases.find(p => p.name === w.phaseName) ?? program.phases[0]
  const rpe = data.settings.mriCleared && phase.rpeCleared ? phase.rpeCleared : phase.rpe

  return (
    <main class="workout">
      <header class="topbar">
        <div>
          <div class="title">{workoutDef(program, w.key).name}{w.mode === 'express' ? ' · Express' : w.mode === 'light' ? ' · Lighter' : ''}{w.paired ? ' · Paired' : ''}</div>
          <div class="dots" aria-label={`Exercise ${w.cursor + 1} of ${w.exercises.length}`}>
            {w.exercises.map((e, i) => <span class={`dot ${i === w.cursor ? 'cur' : ''} ${e.skipped || e.sets.every(s => s.done) ? 'done' : ''}`} />)}
          </div>
        </div>
        <button class="icon" aria-label="Workout menu" onClick={() => setMenu(!menu)}>⋯</button>
      </header>

      {menu && (
        <div class="sheet">
          {w.mode !== 'express' && isGymSession(w) && <button class="secondary" onClick={() => { save(switchToExpress(w, program)); setMenu(false) }}>⚡ Switch to Express</button>}
          <button class="secondary" onClick={() => { setMenu(false); finish(w) }}>Finish now and save</button>
          <button class="secondary danger" onClick={() => { if (confirm('Discard this workout? Nothing will be saved.')) abandon() }}>Discard workout</button>
          <button class="link" onClick={() => setMenu(false)}>Close</button>
        </div>
      )}

      {w.cursor === 0 && !ex.sets.some(s => s.done) && !data.settings.mriCleared && (
        <div class="banner">Today's effort: RPE {rpe}. Stop each set with 2–3 reps left in the tank. Exhale on the effort, and never hold your breath.</div>
      )}
      {w.cursor === 0 && !ex.sets.some(s => s.done) && !isGymSession(w) && workoutDef(program, w.key).note && <div class="banner good">{workoutDef(program, w.key).note}</div>}
      {w.cursor === 0 && !ex.sets.some(s => s.done) && w.gapStage !== null && <div class="banner good">Easing back in: weights at {Math.round((program.rules.gapFactors[w.gapStage] ?? 1) * 100)}% today.</div>}

      <section class="card">
        <div class="row between">
          <h1>{def.name}</h1>
          <button class="icon small" aria-expanded={showInfo} aria-label="How to do it" onClick={() => setShowInfo(!showInfo)}>ⓘ</button>
        </div>
        <div class="muted">{def.equipment}</div>
        {partner !== -1 && <div class="pairtag">🔁 Paired with {defs.get(w.exercises[partner].exerciseId)!.name}</div>}
        {showInfo && (
          <div class="info">
            <p>{def.description}</p>
            <ul>{def.cues.map(c => <li>{c}</li>)}</ul>
            <p class="purpose"><strong>For:</strong> {def.purpose}</p>
            <button class="link" onClick={() => openLibrary(def.id)}>Open in library</button>
          </div>
        )}
        {!showInfo && !ex.sets.some(x => x.done) && <p class="desc">{def.description.split('. ')[0]}.</p>}

        {def.loadBase === 'hexBar' && (
          <div class="barrow">
            <span>Bar weight at {gym.name}: <strong>{gym.hexBarWeight} lb</strong>{!gym.barConfirmed && <span class="muted">: check the bar</span>}</span>
            <span class="row gap">
              <button class="mini" aria-label="Lighter bar" onClick={() => setBar(-1)}>−</button>
              <button class="mini" aria-label="Heavier bar" onClick={() => setBar(1)}>+</button>
            </span>
          </div>
        )}
        {ex.needsWeightPick && !ex.sets.some(s => s.done && !s.warmup) && (
          <div class="banner">First time on this machine here: pick a weight you could lift about 15 times. Adjust with − / +. The app remembers it for this gym.</div>
        )}

      </section>

      {resting && (
        <section class="rest" aria-live="polite">
          <div class="rest-time">{Math.floor(restLeft / 60)}:{String(restLeft % 60).padStart(2, '0')}</div>
          <div class="row gap">
            <button class="secondary" onClick={() => mutate(d => { d.restEndsAt = (d.restEndsAt ?? Date.now()) + 15000 })}>+15 s</button>
            <button class="secondary" onClick={() => mutate(d => { d.restEndsAt = null })}>Skip rest</button>
          </div>
        </section>
      )}

      {showEffort && (
        <section class="effort">
          <div class="muted">{ratedName ? `How did that ${ratedName} set feel?` : 'How did that set feel?'}</div>
          <div class="seg">
            {(['easy', 'right', 'hard'] as const).map(e => (
              <button class={lastSetObj!.effort === e ? 'on' : ''} aria-pressed={lastSetObj!.effort === e} onClick={() => rate(e)}>{e === 'easy' ? 'Easy' : e === 'right' ? 'Right' : 'Hard'}</button>
            ))}
          </div>
        </section>
      )}

      {cur && !ex.skipped && (
        <section class="current" key={`${w.cursor}-${setIdx}`}>
          <div class="cur-label">{cur.warmup ? 'Warm-up set: light and easy' : `Set ${workingNo(setIdx)} of ${ex.sets.filter(s => !s.warmup).length}`}</div>
          {def.kind !== 'bodyweight' && (
            <div>
              <Stepper label={def.kind === 'assisted' ? 'Assistance (lb)' : def.loadNote === 'per hand' ? 'Weight each hand (lb)' : 'Weight (lb)'} value={cur.weight ?? 0} step={step} min={loadBase(def, gym)} onChange={v => changeWeight(v - (cur.weight ?? 0))} />
              {def.loadBase === 'hexBar' && cur.weight !== null && <div class="muted center">Bar {gym.hexBarWeight} + {fmt(platesPerSide(cur.weight, gym))} lb per side</div>}
            </div>
          )}
          <Stepper label={def.unit === 'm' ? `Distance (${unitLabel(def)})` : def.unit === 's' ? `Seconds${def.perSide ? ' / side' : ''}` : `Reps${def.perSide ? ' / side' : ''}`} value={cur.reps} step={def.unit === 'reps' ? 1 : 5} min={0} onChange={v => changeReps(Math.sign(v - cur.reps))} />
          <button class={`primary huge done-btn pulse-${pulse % 2}`} onClick={completeSet}>✓ Done</button>
          <button class="link" onClick={skipExercise}>Skip the rest of this exercise</button>
        </section>
      )}

      {exDone && (
        <section class="card">
          {flagTargets.map(i => {
            const e = w.exercises[i]
            return (
              <div>
                <div class="muted">Anything to tell your coach about {defs.get(e.exerciseId)!.name}? (optional)</div>
                <div class="flags">
                  {FLAGS.map(f => <button class={`chip ${e.flags.includes(f.id) ? 'on' : ''}`} aria-pressed={e.flags.includes(f.id)} onClick={() => toggleFlag(f.id, i)}>{f.label}</button>)}
                </div>
              </div>
            )
          })}
          {flagTargets.some(i => w.exercises[i].flags.includes('pain')) && (
            <div class="banner warn">Stop this exercise if it hurts. Swap it or skip it next time, and don't push through joint pain. The weight won't go up while pain is flagged.</div>
          )}
          {isLast
            ? <button class="primary huge" onClick={() => finish(w)}>Finish workout 🌈</button>
            : <button class="primary huge" onClick={next}>Next: {defs.get(w.exercises[nextIdx].exerciseId)!.name} →</button>}
        </section>
      )}

      <ol class="sets card">
        {ex.sets.map((s, i) => (
          <li class={`${s.done ? 'done' : ''} ${i === setIdx ? 'cur' : ''}`}>
            <span class="setname">{s.warmup ? 'Warm-up' : `Set ${workingNo(i)}`}</span>
            <span>{def.kind === 'bodyweight' ? '' : loadLabel(def, s.weight, gym)}{def.kind === 'bodyweight' ? '' : ' × '}{s.reps} {unitLabel(def)}</span>
            <span class="check">{s.done ? (s.effort ? { easy: '🙂', right: '👍', hard: '😤' }[s.effort] : '✓') : ''}</span>
          </li>
        ))}
      </ol>
      <nav class="row between pager">
        <button class="link" disabled={w.cursor === 0} onClick={prev}>‹ Previous</button>
        {!exDone && !isLast && <button class="link" onClick={next}>Jump ahead ›</button>}
      </nav>
    </main>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))


/* ---------------- Done ---------------- */

function DoneScreen({ session, data, gym, update, onDone, startExtra }: { session: CompletedSession; data: AppData; gym: Gym; update: (p: Partial<AppData>) => void; onDone: () => void; startExtra: (key: string) => void }) {
  const [accepted, setAccepted] = useState<string[]>([])
  const [shareMsg, setShareMsg] = useState('')
  const share = async () => {
    const r = await shareText(sessionShareText(session, { program, sessions: data.sessions, walks: data.walks, name: data.settings.shareName, now: new Date() }))
    setShareMsg(r === 'copied' ? 'Copied. Paste it into a text ✓' : r === 'failed' ? "Couldn't open sharing on this device." : '')
  }
  const mins = Math.max(1, Math.round((session.finishedAt - session.startedAt) / 60000))
  const sets = session.exercises.reduce((n, e) => n + e.sets.filter(s => s.done && !s.warmup).length, 0)
  const rows = session.exercises.map(e => ({ def: defs.get(e.exerciseId)!, change: session.changes[e.exerciseId], plan: e })).filter(r => r.change && r.change.kind !== 'skipped')
  const progress = rows.map(({ def }) => {
    const st = data.states[stateKey(def, session.gymId)]
    if (!st || st.load === null || st.startLoad === null || st.load === st.startLoad) return null
    const d = st.load - st.startLoad
    if (def.kind === 'assisted') return d < 0 ? `${def.name}: assistance down ${-d} lb since you started` : null
    return d > 0 ? `${def.name} up ${d} lb since you started` : null
  }).filter(Boolean)

  const acceptJump = (id: string) => {
    const j = session.changes[id].bigJump!
    const key = stateKey(defs.get(id)!, session.gymId)
    update({ states: { ...data.states, [key]: { ...data.states[key], load: j.load, target: j.target } } })
    setAccepted([...accepted, id])
  }

  return (
    <main class="done">
      <div class="confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i style={`--i:${i}`} />)}</div>
      <h1>{workoutDef(program, session.key).name} done! 🎉</h1>
      <p class="cheer">{pick(DONE_LINES, session.finishedAt)}</p>
      <p class="muted">{mins} min · {sets} working sets · {session.key === 'H' ? 'Home' : gym.name}</p>
      <button class="secondary" onClick={share}>📤 Share with {data.settings.shareName}</button>
      {shareMsg && <p class="muted small center" role="status">{shareMsg}</p>}

      {session.key === 'H' && <section class="card"><div class="win">✨ Counted toward your streak, superstar.</div><div class="muted">Home sessions don't change your gym weights.</div></section>}

      {session.key !== 'H' && progress.length > 0 && <section class="card">{progress.map(p => <div class="win">📈 {p}</div>)}</section>}

      {session.key !== 'H' && <section class="card">
        <h2>Next time</h2>
        <ul class="changes">
          {rows.map(({ def, change }) => (
            <li>
              <strong>{def.name}</strong>
              <span class={change.kind === 'load' ? 'up' : change.kind === 'reduce' || change.kind === 'pain' ? 'warnc' : 'muted'}>{change.message}</span>
              {change.bigJump && !accepted.includes(def.id) && (
                <button class="chip" onClick={() => acceptJump(def.id)}>Felt too easy? Jump to {change.bigJump.load} lb</button>
              )}
              {accepted.includes(def.id) && <span class="up">Bigger jump set: {change.bigJump!.load} lb</span>}
            </li>
          ))}
        </ul>
      </section>}
      {isGymSession(session) && (
        <section class="card">
          <h2>Got 10 more minutes? ✨</h2>
          <BonusPicker week={session.week} onPick={startExtra} />
        </section>
      )}
      <button class="primary huge" onClick={onDone}>Done</button>
    </main>
  )
}

/* ---------------- Settings ---------------- */

function SettingsScreen({ data, update, onBack }: { data: AppData; update: (p: Partial<AppData>) => void; onBack: () => void }) {
  const s = data.settings
  const set = (patch: Partial<Settings>) => update({ settings: { ...s, ...patch } })
  const setGym = (id: string, patch: Partial<Gym>) => set({ gyms: s.gyms.map(g => (g.id === id ? { ...g, ...patch } : g)) })
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = () => {
    const blob = new Blob([exportJSON(data)], { type: 'application/json' })
    const file = new File([blob], `lift-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })
    if (navigator.canShare?.({ files: [file] })) navigator.share({ files: [file] }).catch(() => {})
    else {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = file.name
      a.click()
    }
  }
  const doImport = async (f: File) => {
    if (!confirm('Replace ALL data on this phone with this backup?')) return
    try {
      await importJSON(await f.text())
      location.reload()
    } catch (e) {
      alert((e as Error).message)
    }
  }

  return (
    <main class="settings">
      <header class="topbar"><button class="link" onClick={onBack}>‹ Back</button><div class="title">Settings</div><span /></header>

      <section class="card safety">
        <h2>Stop and call your doctor if…</h2>
        <ul>
          <li>New exertional headache, or a sudden severe headache</li>
          <li>Chest pressure or pain</li>
          <li>Unusual shortness of breath or palpitations</li>
          <li>Near-fainting or lightheadedness</li>
          <li>Neurologic symptoms: weakness, numbness, vision or speech change</li>
        </ul>
        <p class="muted">Severe or persistent symptoms: call 911. Shaky, sweaty or foggy mid-workout? Stop, check your glucose if you can, and eat something with fast sugar before continuing.</p>
      </section>

      <section class="card">
        <h2>Effort</h2>
        <label class="toggle"><input type="checkbox" checked={s.mriCleared} onChange={e => set({ mriCleared: (e.target as HTMLInputElement).checked })} /> MRI cleared / heavier work OK</label>
        <p class="muted small">Off: every set stops at RPE ≤7 (2–3 reps in reserve), and a reminder shows at workout start. On: weeks 9–12 allow RPE 8.</p>
      </section>

      <section class="card">
        <h2>Gyms</h2>
        {s.gyms.map(g => (
          <div class="gym">
            <label class="row gap"><input type="radio" name="gym" checked={s.activeGymId === g.id} onChange={() => set({ activeGymId: g.id })} />
              <input class="text" value={g.name} aria-label="Gym name" onChange={e => setGym(g.id, { name: (e.target as HTMLInputElement).value })} />
            </label>
            <Stepper label="Hex bar weight (lb)" value={g.hexBarWeight} step={1} min={15} onChange={v => setGym(g.id, { hexBarWeight: v, barConfirmed: true })} />
            {s.gyms.length > 1 && <button class="link danger" onClick={() => { if (confirm(`Remove ${g.name}?`)) set({ gyms: s.gyms.filter(x => x.id !== g.id), activeGymId: s.activeGymId === g.id ? s.gyms.find(x => x.id !== g.id)!.id : s.activeGymId }) }}>Remove</button>}
          </div>
        ))}
        <button class="secondary" onClick={() => { const id = `g${Date.now()}`; set({ gyms: [...s.gyms, { id, name: 'New gym', hexBarWeight: 45 }], activeGymId: id }) }}>+ Add gym</button>
      </section>

      <section class="card">
        <h2>Workout</h2>
        <Stepper label="Rest between sets (s)" value={s.restSeconds} step={15} min={30} onChange={v => set({ restSeconds: v })} />
        <label class="toggle"><input type="checkbox" checked={s.sound} onChange={e => set({ sound: (e.target as HTMLInputElement).checked })} /> Sounds</label>
        <label class="toggle"><input type="checkbox" checked={s.haptics} onChange={e => set({ haptics: (e.target as HTMLInputElement).checked })} /> Haptic tap (iOS 18+, best effort)</label>
      </section>

      <section class="card">
        <h2>Sharing</h2>
        <label class="muted small" for="sharename">Share messages start with "Hey …"</label>
        <input id="sharename" class="text" value={s.shareName} onInput={e => set({ shareName: (e.target as HTMLInputElement).value || 'hype man' })} />
      </section>

      <section class="card">
        <h2>Your data</h2>
        <p class="muted small">Everything stays on this phone. Back up now and then: the backup file can go to Files or iCloud Drive.</p>
        <div class="row gap wrap">
          <button class="secondary grow" onClick={doExport}>Export backup</button>
          <button class="secondary grow" onClick={() => fileRef.current?.click()}>Import backup</button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) doImport(f) }} />
        <p class="muted small">{data.sessions.length} workouts · {data.walks.length} walks logged</p>
      </section>
    </main>
  )
}
