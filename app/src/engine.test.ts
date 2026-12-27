import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// `crates/engine/tests/recognise.rs` expects the same number from the terminal's engine.
test('the browser and the terminal agree', async () => {
  const file = readFileSync(new URL('./engine.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(file, {})
  const e = instance.exports as Record<string, (...n: number[]) => number> & { memory: WebAssembly.Memory }
  const count = 48_000 * 4
  const at = e.room(count)
  const sound = new Float32Array(e.memory.buffer, at, count)
  let state = 1
  let held = 0
  for (let i = 0; i < count; i++) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    // Every step is rounded to 32 bits, as it is in Rust.
    const f = Math.fround
    held = f(f(f(held * 0.75) + f((state >>> 16) / 65_536) * 0.25) - 0.125)
    sound[i] = held
  }
  e.learn(48_000)
  const bytes = new Uint8Array(e.memory.buffer, e.out_at(), e.out_size())
  const sum = bytes.reduce((h, b) => Math.imul(h ^ b, 16_777_619) >>> 0, 2_166_136_261)
  expect([bytes.length, sum]).toEqual([406, 336923891])
})
