import { openDB, type IDBPDatabase } from 'idb'
import type { ActiveWorkout, CompletedSession } from './engine/session'
import type { LiftState, Settings, Walk } from './engine/types'

export interface Meta {
  /** Rebuild stage for the next session after a gap (see schedule.gapStage). */
  rebuildNext: number | null
}

export interface AppData {
  settings: Settings
  states: Record<string, LiftState>
  sessions: CompletedSession[]
  walks: Walk[]
  meta: Meta
  active: ActiveWorkout | null
}

export const defaultSettings: Settings = {
  gyms: [{ id: 'sbcc', name: 'South Bellevue CC', hexBarWeight: 45, barConfirmed: false }],
  activeGymId: 'sbcc',
  restSeconds: 75,
  mriCleared: false,
  sound: true,
  haptics: true,
  shareName: 'hype man'
}

let dbp: Promise<IDBPDatabase> | null = null
function db() {
  dbp ??= openDB('lift', 1, {
    upgrade(d) {
      d.createObjectStore('kv')
      d.createObjectStore('sessions', { keyPath: 'id' })
      d.createObjectStore('walks', { keyPath: 'id' })
    }
  })
  return dbp
}

export async function loadAll(): Promise<AppData> {
  const d = await db()
  // Ask the browser not to evict our data.
  navigator.storage?.persist?.().catch(() => {})
  const [settings, states, meta, active, sessions, walks] = await Promise.all([
    d.get('kv', 'settings'), d.get('kv', 'states'), d.get('kv', 'meta'), d.get('kv', 'active'),
    d.getAll('sessions'), d.getAll('walks')
  ])
  return {
    settings: { ...defaultSettings, ...(settings ?? {}) },
    states: states ?? {},
    meta: meta ?? { rebuildNext: null },
    active: active ?? null,
    sessions: (sessions as CompletedSession[]).sort((a, b) => a.startedAt - b.startedAt),
    walks: (walks as Walk[]).sort((a, b) => a.at - b.at)
  }
}

export async function saveKV(key: 'settings' | 'states' | 'meta' | 'active', value: unknown) {
  const d = await db()
  if (value === null) await d.delete('kv', key)
  else await d.put('kv', structuredClone(value), key)
}

export async function addSession(s: CompletedSession) {
  await (await db()).put('sessions', structuredClone(s))
}

export async function addWalk(w: Walk) {
  await (await db()).put('walks', structuredClone(w))
}

export async function deleteWalk(id: string) {
  await (await db()).delete('walks', id)
}

export function exportJSON(data: AppData): string {
  return JSON.stringify({ app: 'lift', exportedAt: new Date().toISOString(), version: 1, ...data }, null, 2)
}

export async function importJSON(text: string): Promise<void> {
  const j = JSON.parse(text)
  if (j.app !== 'lift' || !j.settings) throw new Error('This file is not a Lift backup.')
  const d = await db()
  const tx = d.transaction(['kv', 'sessions', 'walks'], 'readwrite')
  await Promise.all([tx.objectStore('kv').clear(), tx.objectStore('sessions').clear(), tx.objectStore('walks').clear()])
  await tx.objectStore('kv').put(j.settings, 'settings')
  await tx.objectStore('kv').put(j.states ?? {}, 'states')
  await tx.objectStore('kv').put(j.meta ?? { rebuildNext: null }, 'meta')
  if (j.active) await tx.objectStore('kv').put(j.active, 'active')
  for (const s of j.sessions ?? []) await tx.objectStore('sessions').put(s)
  for (const w of j.walks ?? []) await tx.objectStore('walks').put(w)
  await tx.done
}
