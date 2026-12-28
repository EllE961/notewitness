import { expect, test } from 'vitest'
import { across, COLUMNS, Relief } from './relief.ts'
import { HOP, RATE } from './types.ts'

test.each([44_100, 48_000])('a beep makes a hill at its pitch and time, at %i Hz', rate => {
  const sound = new Float32Array(rate * 2)
  for (let i = 0; i < 0.1 * rate; i++) sound[rate + i] = Math.sin((Math.PI * i) / (0.1 * rate)) * Math.sin((2 * Math.PI * 1000 * i) / rate)
  const relief = new Relief(rate)
  while (relief.grow(sound, 50)) { /* until all of it is in */ }
  const top = relief.levels.indexOf(relief.loudest)
  expect(Math.abs((top % COLUMNS) - across((1000 * 1024) / RATE) * (COLUMNS - 1))).toBeLessThan(2)
  expect(Math.abs(Math.floor(top / COLUMNS) - (1.05 * RATE - 512) / HOP)).toBeLessThan(2)
})

test('silence stays flat', () => {
  const relief = new Relief(48_000)
  relief.grow(new Float32Array(48_000), 100)
  expect(relief.rows).toBeGreaterThan(30)
  expect(relief.loudest).toBeLessThanOrEqual(-119)
})
