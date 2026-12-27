import { beforeAll, expect, test, vi } from 'vitest'

let sound: typeof import('./sound.ts')
beforeAll(async () => {
  vi.stubGlobal('Worker', class {})
  sound = await import('./sound.ts')
})

const power = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0) / x.length

test('noise is added at the asked loudness', () => {
  const n = 40_000
  const music = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(i / 9))
  for (const kind of ['rain', 'crowd'] as const) {
    const noise = sound.makeNoise(kind, n, 44_100)
    expect(noise.every(Number.isFinite)).toBe(true)
    for (const db of [-5, 0, 10]) {
      const mixed = sound.mix(music, noise, db)
      // Take the music out again by its share of the mix.
      let a = 0
      for (let i = 0; i < n; i++) a += mixed[i] * music[i]
      a /= power(music) * n
      const rest = mixed.map((v, i) => v - a * music[i])
      expect(10 * Math.log10((a * a * power(music)) / power(rest))).toBeCloseTo(db, 0)
      expect(mixed.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeCloseTo(0.7, 3)
    }
  }
})
