import { beforeAll, expect, test, vi } from 'vitest'

let stretch: typeof import('./library.ts').stretch
let nameParts: typeof import('./library.ts').nameParts
let clock: typeof import('./types.ts').clock
beforeAll(async () => {
  vi.stubGlobal('Worker', class {})
  stretch = (await import('./library.ts')).stretch
  nameParts = (await import('./library.ts')).nameParts
  clock = (await import('./types.ts')).clock
})

test('file names become artist and title', () => {
  expect(nameParts('03 Some Band - A Song.mp3')).toEqual(['Some Band', 'A Song'])
  expect(nameParts('07. evening_walk.flac')).toEqual(['', 'evening walk'])
  expect(nameParts('99 steps.wav')).toEqual(['', 'steps'])
  expect(nameParts('12.mp3')).toEqual(['', '12'])
  expect(nameParts('.mp3')).toEqual(['', '.mp3'])
})

test('seconds read as minutes and seconds', () => {
  expect(clock(0)).toBe('0:00')
  expect(clock(59.9)).toBe('0:59')
  expect(clock(125)).toBe('2:05')
  expect(clock(-3)).toBe('0:00')
})

test('stored peaks are read as the engine writes them', () => {
  // Bin 40 at frame 3, bin 300 at frame 3, bin 7 at frame 1003 (a long step).
  const bytes = new Uint8Array(10)
  const v = new DataView(bytes.buffer)
  v.setUint16(0, 40 | (3 << 9), true)
  v.setUint16(2, 300, true)
  v.setUint16(4, 7 | (127 << 9), true)
  v.setUint32(6, 1000, true)
  expect(stretch(bytes, 0, 60)).toEqual([3, 40, 3, 300, 1003, 7])
  expect(stretch(bytes, 0, 5)).toEqual([3, 40, 3, 300])
})
