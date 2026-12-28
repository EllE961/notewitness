import { BINS, HOP, RATE } from './types.ts'

/** Points across the pitch range, and the most moments kept. */
export const COLUMNS = 160
export const ROWS = 520
/** Loudness of silence, in decibels. */
export const SILENCE = -120

const root = (b: number) => (Math.sqrt(b) - 2) / (Math.sqrt(BINS) - 2)
/** Where a pitch lies from low (0) to high (1). The flat picture uses the same scale. */
export const across = root
const binAt = (c: number) => ((c / (COLUMNS - 1)) * (Math.sqrt(BINS) - 2) + 2) ** 2

/** Turns sound into rows of loudness by pitch, one for every frame the engine looks at. */
export class Relief {
  readonly levels = new Float32Array(ROWS * COLUMNS).fill(SILENCE)
  rows = 0
  loudest = SILENCE
  private size: number
  private rate: number
  private window: Float32Array
  private re: Float32Array
  private im: Float32Array
  private power: Float32Array

  constructor(rate: number) {
    this.rate = rate
    // The power of two closest to the engine's own window in time.
    this.size = 2 ** Math.round(Math.log2((rate * 1024) / RATE))
    this.window = Float32Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size))
    this.re = new Float32Array(this.size)
    this.im = new Float32Array(this.size)
    this.power = new Float32Array(this.size / 2)
  }

  /** Adds up to `most` rows from the sound so far. Returns how many were added. */
  grow(sound: Float32Array, most: number): number {
    const before = this.rows
    while (this.rows < ROWS && this.rows - before < most) {
      const from = Math.round(((this.rows * HOP + 512) / RATE) * this.rate) - this.size / 2
      if (from + this.size > sound.length) break
      this.row(sound, from)
      this.rows++
    }
    return this.rows - before
  }

  private row(sound: Float32Array, from: number) {
    const { size, re, im, power } = this
    for (let i = 0; i < size; i++) {
      re[i] = (sound[from + i] ?? 0) * this.window[i]
      im[i] = 0
    }
    fft(re, im)
    for (let i = 0; i < size / 2; i++) power[i] = (re[i] * re[i] + im[i] * im[i]) / ((size * size) / 16)
    const scale = (RATE / 1024) * (size / this.rate)
    for (let c = 0; c < COLUMNS; c++) {
      const low = binAt(c - 0.5) * scale, high = binAt(c + 0.5) * scale
      let v = 0
      if (high - low < 1.5) {
        const at = binAt(c) * scale, i = Math.floor(at)
        v = power[i] + (power[i + 1] - power[i]) * (at - i)
      } else {
        for (let i = Math.floor(low); i <= high && i < power.length; i++) v = Math.max(v, power[i])
      }
      const db = Math.fround(Math.max(SILENCE, 10 * Math.log10(v + 1e-12)))
      this.levels[this.rows * COLUMNS + c] = db
      if (db > this.loudest) this.loudest = db
    }
  }
}

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = re[i], b = im[i]
      re[i] = re[j]; im[i] = im[j]
      re[j] = a; im[j] = b
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len / 2, wr = Math.cos((-2 * Math.PI) / len), wi = Math.sin((-2 * Math.PI) / len)
    let cr = 1, ci = 0
    for (let k = 0; k < half; k++) {
      for (let i = k; i < n; i += len) {
        const j = i + half
        const xr = re[j] * cr - im[j] * ci, xi = re[j] * ci + im[j] * cr
        re[j] = re[i] - xr; im[j] = im[i] - xi
        re[i] += xr; im[i] += xi
      }
      const next = cr * wr - ci * wi
      ci = cr * wi + ci * wr
      cr = next
    }
  }
}
