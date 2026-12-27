import type { Ask } from './engine.worker.ts'
import type { Reading } from './types.ts'

const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
const waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>()
let last = 0

worker.onmessage = m => {
  const w = waiting.get(m.data.id)
  waiting.delete(m.data.id)
  if (m.data.error) w?.no(new Error(m.data.error))
  else w?.ok(m.data.value as never)
}
worker.onerror = () => {
  for (const w of waiting.values()) w.no(new Error('The engine did not start'))
  waiting.clear()
}

function send<T>(ask: Ask, move: Transferable[] = []): Promise<T> {
  return new Promise<T>((ok, no) => {
    waiting.set(++last, { ok, no })
    worker.postMessage({ id: last, ask }, move)
  })
}

export const engine = {
  add: (peaks: Uint8Array) => send<number>({ do: 'add', peaks }),
  remove: (song: number) => send<void>({ do: 'remove', song }),
  build: () => send<void>({ do: 'build' }),
  learn: (samples: Float32Array, rate: number) =>
    send<{ count: number; peaks: Uint8Array }>({ do: 'learn', samples, rate }, [samples.buffer]),
  sketch: (samples: Float32Array, rate: number) => send<Reading>({ do: 'sketch', samples, rate }, [samples.buffer]),
  search: (samples: Float32Array, rate: number, deep: boolean) =>
    send<Reading>({ do: 'search', samples, rate, deep }, [samples.buffer]),
}
