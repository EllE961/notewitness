import { useEffect, useRef } from 'react'
import { BINS, seconds, type Points } from './types.ts'

const LONGEST = 12

interface Props {
  heard: Points
  shared?: Points
  stored?: Points
  /** Seconds heard so far, read on every frame while listening. */
  progress?: () => number
  /** Stored points of a song, shown quietly while nothing is heard. */
  sample?: Points
  label: string
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Time runs to the right and pitch upwards. Every mark is one peak. */
export function Field({ heard, shared, stored, progress, sample, label }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const born = useRef(new Map<number, number>())
  const settled = useRef(0)
  const span = useRef(LONGEST)

  useEffect(() => {
    if (!heard.length) born.current.clear()
  }, [heard])
  useEffect(() => {
    settled.current = performance.now()
  }, [shared])

  useEffect(() => {
    const c = canvas.current!
    const ink = c.getContext('2d')!
    let frame = 0
    const draw = () => {
      const now = performance.now()
      const { width, height } = c.getBoundingClientRect()
      const scale = Math.min(devicePixelRatio || 1, 2)
      if (c.width !== Math.round(width * scale) || c.height !== Math.round(height * scale)) {
        c.width = Math.round(width * scale)
        c.height = Math.round(height * scale)
      }
      ink.setTransform(scale, 0, 0, scale, 0, 0)
      ink.clearRect(0, 0, width, height)
      const style = getComputedStyle(c)
      // The time shown grows with what was heard, and closes in on the answer.
      const wide = shared ? Math.max(2, seconds(heard.at(-2) ?? 0) + 0.1) : progress ? Math.min(LONGEST, Math.max(4, progress() + 0.4)) : heard.length ? Math.max(4, seconds(heard.at(-2)!)) : LONGEST
      span.current = calm() || Math.abs(wide - span.current) < 0.01 ? wide : span.current + (wide - span.current) * 0.14
      const SPAN = span.current
      const color = (name: string) => style.getPropertyValue(name).trim()
      const x = (f: number) => 12 + ((width - 24) * seconds(f)) / SPAN
      // Between a plain scale and a keyboard's, so neither end is crowded.
      const y = (b: number) => height - 30 - ((height - 44) * (Math.sqrt(b) - 2)) / (Math.sqrt(BINS) - 2)

      ink.strokeStyle = color('--rule')
      ink.lineWidth = 1
      ink.fillStyle = color('--faint')
      ink.font = '11px "Schibsted Grotesk Variable", sans-serif'
      for (let s = 0, step = SPAN > 7 ? 2 : 1; s <= SPAN; s += step) {
        const at = Math.round(12 + ((width - 24) * s) / SPAN) + 0.5
        ink.beginPath()
        ink.moveTo(at, 8)
        ink.lineTo(at, height - 20)
        ink.stroke()
        ink.textAlign = s === 0 ? 'left' : s > SPAN - 0.2 ? 'right' : 'center'
        ink.fillText(`${s} s`, at, height - 5)
      }

      const r = width < 520 ? 1.7 : 2.3
      if (sample && !heard.length && !progress) {
        ink.fillStyle = color('--stored')
        for (let i = 0; i < sample.length; i += 2) {
          ink.beginPath()
          ink.arc(x(sample[i]), y(sample[i + 1]), r, 0, 7)
          ink.fill()
        }
      }
      const reveal = calm() ? 1 : Math.min(1, (now - settled.current) / 900)
      const edge = reveal * width * 1.05
      if (stored) {
        ink.strokeStyle = color('--stored')
        for (let i = 0; i < stored.length; i += 2) {
          const px = x(stored[i])
          if (px > edge) continue
          ink.beginPath()
          ink.arc(px, y(stored[i + 1]), r + 2.2, 0, 7)
          ink.stroke()
        }
      }
      const agree = new Set<number>()
      if (shared) for (let i = 0; i < shared.length; i += 2) agree.add(shared[i] * BINS + shared[i + 1])
      const plain = color('--peak')
      const ember = color('--ember')
      for (let i = 0; i < heard.length; i += 2) {
        const key = heard[i] * BINS + heard[i + 1]
        if (!born.current.has(key)) born.current.set(key, now)
        const age = calm() ? 1 : Math.min(1, (now - born.current.get(key)!) / 320)
        const px = x(heard[i])
        const hit = agree.has(key) && px <= edge
        ink.globalAlpha = shared && !hit ? 0.45 * age : age
        ink.fillStyle = hit ? ember : plain
        ink.beginPath()
        ink.arc(px, y(heard[i + 1]), (hit ? r + 0.5 : r) * (1.6 - 0.6 * age), 0, 7)
        ink.fill()
      }
      ink.globalAlpha = 1
      if (progress) {
        const at = 12 + ((width - 24) * Math.min(progress(), SPAN)) / SPAN
        ink.strokeStyle = color('--ink')
        ink.beginPath()
        ink.moveTo(at, 8)
        ink.lineTo(at, height - 20)
        ink.stroke()
      }
      const moving = now - settled.current < 1200 || [...born.current.values()].some(b => now - b < 400)
      if (progress || moving || span.current !== wide) frame = requestAnimationFrame(draw)
    }
    draw()
    const again = () => {
      cancelAnimationFrame(frame)
      draw()
    }
    const size = new ResizeObserver(again)
    size.observe(c)
    const theme = new MutationObserver(again)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      theme.disconnect()
    }
  }, [heard, shared, stored, progress, sample])

  return <canvas ref={canvas} className="field" role="img" aria-label={label} />
}
