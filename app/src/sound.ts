import { mono } from './library.ts'

/** Something to listen to: all the samples heard so far, and a way to stop. */
export interface Source {
  rate: number
  heard(): Float32Array<ArrayBuffer>
  /** The same samples without a copy, to look at and not to keep. */
  view(): Float32Array
  stop(): void
}

export const LONGEST = 12

export type Trouble = 'refused' | 'missing' | 'busy' | 'unsupported'

export class SourceError extends Error {
  trouble: Trouble
  constructor(trouble: Trouble) {
    super(trouble)
    this.trouble = trouble
  }
}

const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true }
})`

export async function microphone(): Promise<Source> {
  if (!navigator.mediaDevices?.getUserMedia) throw new SourceError('unsupported')
  let stream: MediaStream
  try {
    // This processing is made for speech and removes parts of music.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (e) {
    const name = (e as DOMException).name
    throw new SourceError(name === 'NotFoundError' ? 'missing' : name === 'NotReadableError' ? 'busy' : 'refused')
  }
  const context = new AudioContext()
  const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
  try {
    await context.audioWorklet.addModule(url)
    await context.resume()
  } catch {
    stream.getTracks().forEach(t => t.stop())
    void context.close()
    throw new SourceError('unsupported')
  } finally {
    URL.revokeObjectURL(url)
  }
  const kept = new Float32Array(context.sampleRate * (LONGEST + 1))
  let filled = 0
  const tap = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 0 })
  tap.port.onmessage = (m: MessageEvent<Float32Array>) => {
    const part = m.data.subarray(0, kept.length - filled)
    kept.set(part, filled)
    filled += part.length
  }
  const input = context.createMediaStreamSource(stream)
  input.connect(tap)
  return {
    rate: context.sampleRate,
    heard: () => kept.slice(0, filled),
    view: () => kept.subarray(0, filled),
    stop() {
      stream.getTracks().forEach(t => t.stop())
      void context.close()
    },
  }
}

export type NoiseKind = 'rain' | 'crowd'

/** Plays a clip with noise over it. The engine hears exactly what you hear. */
export async function noisyClip(url: string, kind: NoiseKind, db: number, from = 0): Promise<Source> {
  const context = new AudioContext()
  let sound: AudioBuffer
  try {
    await context.resume()
    const r = await fetch(url)
    if (!r.ok) throw new Error(String(r.status))
    sound = await context.decodeAudioData(await r.arrayBuffer())
  } catch (e) {
    void context.close()
    throw e
  }
  const rate = sound.sampleRate
  const music = mono(sound).slice(Math.floor(from * rate), Math.floor((from + LONGEST + 0.5) * rate))
  const mixed = mix(music, makeNoise(kind, music.length, rate), db)
  const buffer = context.createBuffer(1, mixed.length, rate)
  buffer.copyToChannel(mixed, 0)
  const player = context.createBufferSource()
  player.buffer = buffer
  player.connect(context.destination)
  const began = context.currentTime
  player.start(began)
  const played = () => Math.max(0, Math.min(mixed.length, Math.floor((context.currentTime - began) * rate)))
  return {
    rate,
    heard: () => mixed.slice(0, played()),
    view: () => mixed.subarray(0, played()),
    stop() {
      void context.close()
    },
  }
}

const power = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length)

/** Adds noise so the music is `db` decibels louder, then levels the result. */
export function mix(music: Float32Array, noise: Float32Array, db: number): Float32Array<ArrayBuffer> {
  const gain = Math.sqrt(power(music) / Math.max(power(noise), 1e-12) / 10 ** (db / 10))
  const out = new Float32Array(music.length)
  let peak = 1e-6
  for (let i = 0; i < out.length; i++) {
    out[i] = music[i] + gain * noise[i]
    peak = Math.max(peak, Math.abs(out[i]))
  }
  for (let i = 0; i < out.length; i++) out[i] *= 0.7 / peak
  return out
}

export function makeNoise(kind: NoiseKind, length: number, rate: number): Float32Array {
  const out = new Float32Array(length)
  if (kind === 'rain') {
    let a = 0, b = 0, c = 0
    for (let i = 0; i < length; i++) {
      const w = Math.random() * 2 - 1
      a = 0.99765 * a + w * 0.099046
      b = 0.963 * b + w * 0.2965164
      c = 0.57 * c + w * 1.0526913
      out[i] = a + b + c + w * 0.1848
    }
    return out
  }
  // Eight made-up voices: buzzing tones through changing vowels.
  for (let voice = 0; voice < 8; voice++) {
    const base = 90 + 140 * Math.random()
    let at = 0, phase = 0
    while (at < length) {
      const n = Math.floor((0.08 + 0.22 * Math.random()) * rate)
      const loud = Math.random() < 0.25 ? 0 : 0.4 + 0.6 * Math.random()
      const vowels = [300 + 500 * Math.random(), 900 + 1400 * Math.random(), 2400 + 800 * Math.random()]
      const q = Math.exp((-Math.PI * 110) / rate)
      const turn = vowels.map(f => 2 * q * Math.cos((2 * Math.PI * f) / rate))
      const y1 = [0, 0, 0], y2 = [0, 0, 0]
      for (let i = 0; i < n && at + i < length; i++) {
        phase += base / rate
        const pulse = phase >= 1 ? 1 : 0
        phase -= pulse
        let v = 0
        for (let k = 0; k < 3; k++) {
          const y = pulse + turn[k] * y1[k] - q * q * y2[k]
          y2[k] = y1[k]
          y1[k] = y
          v += y
        }
        out[at + i] += v * loud * Math.sin((Math.PI * i) / n)
      }
      at += n
    }
  }
  return out
}
