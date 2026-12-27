/** Pairs of numbers in a row: time in frames, then pitch in bins. */
export type Points = number[]

export interface Match {
  song: number
  /** Where in the song the clip starts, in frames. */
  start: number
  /** Other places in the song that fit almost as well, in frames. */
  repeats: number[]
  speed: number
  score: number
  second: number
  votes: number
  shared: Points
  stored: Points
  shifts: Points
}

export interface Reading {
  outcome: 'found' | 'unknown' | 'quiet'
  heard: Points
  match?: Match
}

export interface Song {
  id: string
  title: string
  artist: string
  seconds: number
  /** Present for songs of the built-in catalogue. */
  clip?: string
  clipStart?: number
  release?: string
  source?: string
  licence?: string
  own?: boolean
}

export const RATE = 11025
export const HOP = 256
export const BINS = 512
export const seconds = (frames: number) => (frames * HOP) / RATE
export const clock = (s: number) => {
  const whole = Math.max(0, Math.floor(s))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
