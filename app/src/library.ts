import { engine } from './engine.ts'
import { HOP, RATE, seconds, type Points, type Song } from './types.ts'

interface Stored extends Song {
  peaks: Uint8Array
}

/** Songs by the number the engine gave them. */
const byNumber = new Map<number, Song>()

/** Twelve seconds of a stored song, to show what the library keeps. */
export let sample: { title: string; points: Points; clip?: string } | undefined

export const songOf = (number: number) => byNumber.get(number)

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open('notewitness', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
}

async function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('songs', mode)
      const r = work(t.objectStore('songs'))
      t.oncomplete = () => ok(r.result)
      t.onerror = t.onabort = () => no(t.error)
    })
  } finally {
    db.close()
  }
}

async function put(song: Song, peaks: Uint8Array) {
  const number = await engine.add(peaks)
  if (number >= 0) byNumber.set(number, song)
}

/** Loads the catalogue, then the songs added on this device. */
export async function load(): Promise<Song[]> {
  const base = new URL('./catalogue/', document.baseURI)
  const [songs, peaks] = await Promise.all([
    fetch(new URL('songs.json', base)).then(r => r.json() as Promise<(Song & { at: number; size: number })[]>),
    fetch(new URL('peaks.bin', base)).then(r => r.arrayBuffer()),
  ])
  for (const { at, size, ...song } of songs) await put(song, new Uint8Array(peaks, at, size).slice())
  const shown = songs[Math.floor(Math.random() * songs.length)]
  sample = { title: shown.title, clip: shown.clip, points: stretch(new Uint8Array(peaks, shown.at, shown.size), shown.clipStart ?? 0, 12) }
  let own: Stored[] = []
  try {
    own = await store<Stored[]>('readonly', s => s.getAll())
  } catch {
    // Private windows may refuse storage. The catalogue still works.
  }
  for (const { peaks: p, ...song } of own) await put(song, p)
  await engine.build()
  return [...byNumber.values()]
}

/** Reads stored peaks: pitch in 9 bits, then the step in time in 7. */
export function stretch(bytes: Uint8Array, from: number, length: number): Points {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const first = (from * RATE) / HOP, last = ((from + length) * RATE) / HOP
  const out: Points = []
  for (let at = 0, frame = 0; at + 1 < bytes.length;) {
    const word = view.getUint16(at, true)
    at += 2
    let step = word >> 9
    if (step === 127) {
      step = view.getUint32(at, true)
      at += 4
    }
    frame += step
    if (frame > last) break
    if (frame >= first) out.push(frame - first, word & 511)
  }
  return out
}

/** Seconds of the sample on the landscape. More would crowd it. */
export const SHORT = 6
export const shortSample = () => {
  shorter ??= sample?.points.filter((_, i, all) => seconds(all[i & ~1]) < SHORT)
  return shorter
}
let shorter: Points | undefined

/** The sound of the sample, for the landscape under its points. */
export async function sampleSound(): Promise<{ rate: number; view: () => Float32Array } | undefined> {
  if (!sample?.clip) return
  const r = await fetch(sample.clip)
  if (!r.ok) return
  const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer())
  const all = mono(sound).subarray(0, (SHORT + 0.2) * sound.sampleRate)
  return { rate: sound.sampleRate, view: () => all }
}

export async function learn(file: File): Promise<Song> {
  const context = new OfflineAudioContext(1, 1, 44100)
  const sound = await context.decodeAudioData(await file.arrayBuffer())
  if (sound.duration < 5) throw new Error('shorter than 5 seconds')
  if (sound.duration > 1200) throw new Error('longer than 20 minutes')
  const { count, peaks } = await engine.learn(mono(sound), sound.sampleRate)
  if (count < 40) throw new Error('almost silent')
  const [artist, title] = nameParts(file.name)
  const song: Song = { id: crypto.randomUUID(), title, artist, seconds: sound.duration, own: true }
  await put(song, peaks)
  await engine.build()
  await store('readwrite', s => s.put({ ...song, peaks }))
  return song
}

export async function forget(song: Song) {
  for (const [number, s] of byNumber) {
    if (s.id !== song.id) continue
    byNumber.delete(number)
    await engine.remove(number)
  }
  await store('readwrite', s => s.delete(song.id))
  await engine.build()
}

export function mono(sound: AudioBuffer): Float32Array {
  const out = new Float32Array(sound.length)
  for (let c = 0; c < sound.numberOfChannels; c++) {
    const side = sound.getChannelData(c)
    for (let i = 0; i < out.length; i++) out[i] += side[i] / sound.numberOfChannels
  }
  return out
}

/** "03 Artist - Title.mp3" gives the artist and the title. */
export function nameParts(file: string): [string, string] {
  const name = file.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.)-]+(?=\S)/, '').trim()
  const cut = name.indexOf(' - ')
  return cut > 0 ? [name.slice(0, cut).trim(), name.slice(cut + 3).trim()] : ['', name || file]
}
