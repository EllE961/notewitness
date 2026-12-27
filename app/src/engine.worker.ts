import url from './engine.wasm?url'
import type { Reading } from './types.ts'

interface Exports {
  memory: WebAssembly.Memory
  room(words: number): number
  out_at(): number
  out_size(): number
  add(bytes: number): number
  remove(song: number): void
  build(): void
  learn(rate: number): number
  search(rate: number, deep: number): void
  sketch(rate: number): void
}

export type Ask =
  | { do: 'add'; peaks: Uint8Array }
  | { do: 'remove'; song: number }
  | { do: 'build' }
  | { do: 'learn'; samples: Float32Array; rate: number }
  | { do: 'sketch'; samples: Float32Array; rate: number }
  | { do: 'search'; samples: Float32Array; rate: number; deep: boolean }

const ready = fetch(url)
  .then(r => r.arrayBuffer())
  .then(b => WebAssembly.instantiate(b, {}))
  .then(w => w.instance.exports as unknown as Exports)

function answer(e: Exports, ask: Ask): unknown {
  const out = () => new Uint8Array(e.memory.buffer, e.out_at(), e.out_size()).slice()
  switch (ask.do) {
    case 'add': {
      const at = e.room(Math.ceil(ask.peaks.length / 4))
      new Uint8Array(e.memory.buffer, at, ask.peaks.length).set(ask.peaks)
      return e.add(ask.peaks.length)
    }
    case 'remove':
      return e.remove(ask.song)
    case 'build':
      return e.build()
    case 'learn': {
      const at = e.room(ask.samples.length)
      new Float32Array(e.memory.buffer, at, ask.samples.length).set(ask.samples)
      const count = e.learn(ask.rate)
      return { count, peaks: out() }
    }
    case 'sketch':
    case 'search': {
      const at = e.room(ask.samples.length)
      new Float32Array(e.memory.buffer, at, ask.samples.length).set(ask.samples)
      if (ask.do === 'sketch') e.sketch(ask.rate)
      else e.search(ask.rate, ask.deep ? 1 : 0)
      return JSON.parse(new TextDecoder().decode(out())) as Reading
    }
  }
}

onmessage = async (m: MessageEvent<{ id: number; ask: Ask }>) => {
  try {
    postMessage({ id: m.data.id, value: answer(await ready, m.data.ask) })
  } catch (e) {
    postMessage({ id: m.data.id, error: String(e) })
  }
}
