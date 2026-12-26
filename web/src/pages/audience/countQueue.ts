// 列表人數：進入可視範圍才算、同時最多 2 個、這次瀏覽算過的不重算
import { ApiError, estimateAudience } from '../../api/client'
import type { Estimate } from '../../api/types'

export type CountState =
  | { status: 'queued' }
  | { status: 'busy' }
  | { status: 'done'; estimate: Estimate }
  | { status: 'error'; timeout: boolean }

export const MAX_RUNNING = 2

export function createCountQueue() {
  const states = new Map<string, CountState>()
  const waiting: string[] = []
  const listeners = new Set<() => void>()
  let running = 0

  const set = (id: string, state: CountState) => {
    states.set(id, state)
    listeners.forEach((l) => l())
  }
  function pump() {
    while (running < MAX_RUNNING && waiting.length) {
      const id = waiting.shift()!
      running += 1
      set(id, { status: 'busy' })
      estimateAudience(id)
        .then(
          (estimate) => set(id, { status: 'done', estimate }),
          (e: unknown) => set(id, { status: 'error', timeout: e instanceof ApiError && e.code === 'AUDIENCE_QUERY_TIMEOUT' }),
        )
        .finally(() => {
          running -= 1
          pump()
        })
    }
  }
  function enqueue(id: string) {
    set(id, { status: 'queued' })
    waiting.push(id)
    pump()
  }
  return {
    get: (id: string) => states.get(id),
    request(id: string) {
      if (!states.has(id)) enqueue(id)
    },
    retry(id: string) {
      if (states.get(id)?.status === 'error') enqueue(id)
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
export type CountQueue = ReturnType<typeof createCountQueue>
