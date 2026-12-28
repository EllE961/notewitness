import { useEffect, useRef } from 'react'
import { Stage, type Show } from './stage.ts'

interface Props extends Show {
  insist: boolean
  failed: () => void
  label: string
}

/** The same points as the flat picture, standing on a landscape of the sound itself. */
export function Scene({ sound, listening, heard, shared, stored, insist, failed, label }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<Stage>(undefined)

  useEffect(() => {
    const [canvas, labels] = [document.createElement('canvas'), document.createElement('canvas')]
    canvas.tabIndex = 0
    canvas.setAttribute('role', 'img')
    labels.setAttribute('aria-hidden', 'true')
    box.current!.append(canvas, labels)
    let made: Stage | undefined
    try {
      made = stage.current = new Stage(canvas, labels, insist, failed)
    } catch (e) {
      if ((e as Error).message !== 'no 3D here') console.error(e)
      failed()
    }
    return () => {
      canvas.remove()
      labels.remove()
      made?.end()
      stage.current = undefined
    }
  }, [insist, failed])

  useEffect(() => {
    box.current!.querySelector('canvas')?.setAttribute('aria-label', `${label}. Drag or use the arrow keys to turn it.`)
  }, [label, insist])
  useEffect(() => {
    stage.current?.set({ sound, listening, heard, shared, stored })
  }, [sound, listening, heard, shared, stored, insist])

  return <div ref={box} className="scene" />
}
