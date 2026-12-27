import { useEffect, useRef, useState } from 'react'
import { forget, learn } from './library.ts'
import { clock, type Song } from './types.ts'

interface Props {
  songs: Song[]
  changed: (songs: Song[]) => void
}

export function Library({ songs, changed }: Props) {
  const [find, setFind] = useState('')
  const [work, setWork] = useState('')
  const [failed, setFailed] = useState<string[]>([])
  const [playing, setPlaying] = useState('')
  const [over, setOver] = useState(false)
  const sound = useRef<HTMLAudioElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  useEffect(() => () => sound.current?.pause(), [])

  const add = async (files: File[]) => {
    const bad: string[] = []
    let all = songs
    for (const [i, file] of files.entries()) {
      setWork(`Learning ${i + 1} of ${files.length}: ${file.name}`)
      try {
        all = [...all, await learn(file)]
        changed(all)
      } catch (e) {
        const why = (e as Error).name === 'EncodingError' ? 'this browser cannot read it' : (e as Error).message
        bad.push(`${file.name}: ${why}`)
      }
    }
    setFailed(bad)
    setWork('')
  }
  const play = (song: Song) => {
    const a = sound.current!
    if (playing === song.id) {
      a.pause()
      setPlaying('')
      return
    }
    a.src = song.clip!
    setPlaying(song.id)
    a.play().catch(() => setPlaying(''))
  }
  const wanted = find.trim().toLowerCase()
  const shown = songs.filter(s => `${s.title} ${s.artist}`.toLowerCase().includes(wanted))
  const own = shown.filter(s => s.own)
  const built = shown.filter(s => !s.own)
  const row = (s: Song) => (
    <li key={s.id}>
      {s.clip ? (
        <button className="round" onClick={() => play(s)} aria-label={`${playing === s.id ? 'Stop' : 'Play a clip of'} ${s.title}`}>
          <svg viewBox="0 0 16 16" aria-hidden="true">{playing === s.id ? <path d="M4 4h8v8H4z" /> : <path d="M5 3l8 5-8 5z" />}</svg>
        </button>
      ) : <span />}
      <span className="name">{s.title}</span>
      <span className="by">{s.artist}</span>
      <span className="long">{clock(s.seconds)}</span>
      {s.own ? (
        <button className="text" onClick={async () => { await forget(s); changed(songs.filter(o => o.id !== s.id)) }} aria-label={`Remove ${s.title}`}>Remove</button>
      ) : <a href={s.source} target="_blank" rel="noreferrer" aria-label={`Source of ${s.title}`}>Source</a>}
    </li>
  )
  return (
    <main className="page">
      <audio ref={sound} onEnded={() => setPlaying('')} />
      <h1>Library</h1>
      <p className="lead">Only songs on this page can be recognised. Add your own and they work the same way.</p>
      <div
        className={`drop${over ? ' over' : ''}`}
        onDragOver={e => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); if (!work) void add([...e.dataTransfer.files]) }}
      >
        <input ref={picker} type="file" accept="audio/*" multiple hidden onChange={e => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
        <button className="main" disabled={!!work} onClick={() => picker.current!.click()}>Add your songs</button>
        <p role="status">{work || 'Or drop files here. They stay on this device, and only their peaks are kept.'}</p>
      </div>
      {failed.length > 0 && (
        <div className="trouble" role="alert">
          <p>{failed.length === 1 ? 'One file was not added.' : `${failed.length} files were not added.`}</p>
          <ul>{failed.map(f => <li key={f}>{f}</li>)}</ul>
        </div>
      )}
      <label className="find">
        <span>Find</span>
        <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Title or artist" />
      </label>
      {own.length > 0 && <section><h2>Yours</h2><ul className="songs">{own.map(row)}</ul></section>}
      {built.length > 0 && <section><h2>Built in</h2><ul className="songs">{built.map(row)}</ul></section>}
      {shown.length === 0 && <p>No song matches “{find}”.</p>}
    </main>
  )
}
