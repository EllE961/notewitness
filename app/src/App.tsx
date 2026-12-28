import { useCallback, useEffect, useRef, useState } from 'react'
import { Answer } from './Answer.tsx'
import { engine } from './engine.ts'
import { Field } from './Field.tsx'
import { History, readHistory, writeHistory, type Past } from './History.tsx'
import { Library } from './Library.tsx'
import { load, sample, sampleSound, SHORT, shortSample, songOf } from './library.ts'
import { Scene } from './Scene.tsx'
import { LONGEST, microphone, noisyClip, SourceError, type NoiseKind, type Source, type Trouble } from './sound.ts'
import type { Reading, Song } from './types.ts'

type Phase = 'idle' | 'starting' | 'listening' | 'found' | 'unknown' | 'quiet' | 'trouble'
type View = 'deep' | 'flat'
type Page = 'listen' | 'library' | 'history'

const TROUBLE: Record<Trouble | 'clip', [string, string]> = {
  refused: ['The microphone is blocked', 'Allow it for this page in the browser’s address bar, then try again. A noisy clip works without it.'],
  missing: ['No microphone found', 'Connect one and try again. A noisy clip works without it.'],
  busy: ['The microphone is in use', 'Another program holds it. Close that program and try again.'],
  unsupported: ['This browser cannot listen', 'It needs a recent browser and a secure page. A noisy clip may still work.'],
  clip: ['The clip did not load', 'Check the connection and try again.'],
}

const NOTHING: number[] = []
/** The first check, the time between checks, and when other speeds are tried too. The measurements use the same. */
const FIRST = 2, EVERY = 0.5, DEEP = [6, 9, 12]

const pageNow = (): Page => (location.hash === '#library' ? 'library' : location.hash === '#history' ? 'history' : 'listen')
const loudness = (db: number) => (db >= 12 ? 'faint' : db >= 5 ? 'noticeable' : db > 0 ? 'loud' : db > -4 ? 'as loud as the music' : 'louder than the music')

export function App() {
  const [page, setPage] = useState<Page>(pageNow)
  const [songs, setSongs] = useState<Song[]>([])
  const [loading, setLoading] = useState<'wait' | 'done' | 'failed'>('wait')
  const [phase, setPhase] = useState<Phase>('idle')
  const [reading, setReading] = useState<Reading>()
  const [trouble, setTrouble] = useState<Trouble | 'clip'>('refused')
  const [past, setPast] = useState<Past[]>(readHistory)
  const [noise, setNoise] = useState<NoiseKind>('rain')
  const [db, setDb] = useState(3)
  const [pick, setPick] = useState('')
  const [playing, setPlaying] = useState<Song>()
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'dark')
  const [view, setView] = useState<View>(() => {
    try { return localStorage.getItem('notewitness-view') === 'flat' ? 'flat' : 'deep' } catch { return 'deep' }
  })
  const [insist, setInsist] = useState(false)
  const [sound, setSound] = useState<Pick<Source, 'rate' | 'view'>>()
  const [quietSound, setQuietSound] = useState<Pick<Source, 'rate' | 'view'>>()
  const source = useRef<Source>(undefined)
  const turn = useRef(0)

  useEffect(() => {
    load().then(s => { setSongs(s); setLoading('done') }, () => setLoading('failed'))
    const go = () => setPage(pageNow())
    addEventListener('hashchange', go)
    return () => removeEventListener('hashchange', go)
  }, [])

  const stop = useCallback(() => {
    turn.current++
    source.current?.stop()
    source.current = undefined
  }, [])
  useEffect(() => {
    if (page === 'listen') return
    stop()
    setPhase(p => (p === 'listening' || p === 'starting' ? 'idle' : p))
  }, [page, stop])
  useEffect(() => stop, [stop])

  const progress = useCallback(() => {
    const s = source.current
    return s ? s.view().length / s.rate : 0
  }, [])

  const listen = async (begin: () => Promise<Source>, about?: Song) => {
    stop()
    const mine = turn.current
    setPlaying(about)
    setReading(undefined)
    setSound(undefined)
    setPhase('starting')
    let s: Source
    try {
      s = await begin()
    } catch (e) {
      if (mine !== turn.current) return
      setTrouble(e instanceof SourceError ? e.trouble : 'clip')
      setPhase('trouble')
      return
    }
    if (mine !== turn.current) return s.stop()
    source.current = s
    setSound(s)
    setPhase('listening')
    let next = FIRST
    let deep = 0
    let latest: Reading | undefined
    while (mine === turn.current) {
      await new Promise(r => setTimeout(r, 80))
      const heard = s.heard()
      const long = heard.length / s.rate
      if (mine !== turn.current) return
      if (long < next) {
        const peaks = await engine.sketch(heard, s.rate)
        if (mine === turn.current) setReading(peaks)
        continue
      }
      const last = long >= LONGEST
      const all = long >= DEEP[deep]
      if (all) deep++
      latest = await engine.search(last ? heard.slice(0, LONGEST * s.rate) : heard, s.rate, all)
      if (mine !== turn.current) return
      setReading(latest)
      const song = latest.match && songOf(latest.match.song)
      if (song || last) {
        stop()
        setPhase(song ? 'found' : latest.outcome === 'quiet' ? 'quiet' : 'unknown')
        if (song) {
          setPast(p => {
            const all = [{ id: song.id, title: song.title, artist: song.artist, when: Date.now() }, ...p]
            writeHistory(all)
            return all
          })
        }
        return
      }
      next = Math.min(Math.max(next + EVERY, long), LONGEST)
    }
  }

  const withClips = songs.filter(s => s.clip)
  const tryClip = () => {
    const song = withClips.find(s => s.id === pick) ?? withClips[Math.floor(Math.random() * withClips.length)]
    if (song) void listen(() => noisyClip(song.clip!, noise, db, Math.random() * 6), song)
  }
  const failed = useCallback(() => setView('flat'), [])
  const choose = (v: View) => {
    if (v === view) return
    setInsist(v === 'deep')
    setView(v)
    try { localStorage.setItem('notewitness-view', v) } catch { /* not kept */ }
  }
  // The sample's sound is only fetched when there is a landscape to show it in.
  const wanted = view === 'deep' && loading === 'done' && page === 'listen'
  useEffect(() => {
    if (wanted && !quietSound) sampleSound().then(setQuietSound, () => {})
  }, [wanted, quietSound])
  const cancel = () => { stop(); setPhase('idle'); setReading(undefined) }
  const turnTheme = () => {
    const t = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = t
    try { localStorage.setItem('notewitness-theme', t) } catch { /* not kept */ }
    setTheme(t)
  }

  const busy = phase === 'listening' || phase === 'starting'
  const match = phase === 'found' ? reading?.match : undefined
  const song = match && songOf(match.song)
  const count = songs.length
  const idle = phase === 'idle' && loading === 'done'
  const label = match ? 'Peaks that were heard, with the ones this song shares marked' : 'Peaks heard so far, by time and pitch'

  return (
    <>
      <header>
        <a className="mark" href="#listen">
          <svg viewBox="0 0 26 20" aria-hidden="true"><path d="M3 16 9 5l6 7 8-9" /><circle cx="3" cy="16" r="2.4" /><circle cx="9" cy="5" r="2.4" /><circle cx="15" cy="12" r="2.4" /><circle cx="23" cy="3" r="2.4" /></svg>
          Notewitness
        </a>
        <nav aria-label="Pages">
          <a href="#listen" aria-current={page === 'listen' ? 'page' : undefined}>Listen</a>
          <a href="#library" aria-current={page === 'library' ? 'page' : undefined}>Library</a>
          <a href="#history" aria-current={page === 'history' ? 'page' : undefined}>History</a>
          <button className="text" onClick={turnTheme}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
        </nav>
      </header>
      {page === 'library' && <Library songs={songs} changed={setSongs} />}
      {page === 'history' && <History past={past} clear={() => { setPast([]); writeHistory([]) }} />}
      {page === 'listen' && (
        <main className="listen" data-phase={phase}>
          <div className="picture">
            {view === 'deep' ? (
              <Scene
                sound={idle ? quietSound : sound}
                listening={phase === 'listening'}
                heard={reading?.heard ?? (idle ? shortSample() : undefined) ?? NOTHING}
                shared={match?.shared}
                stored={match?.stored}
                insist={insist}
                failed={failed}
                label={label}
              />
            ) : (
              <Field
                heard={reading?.heard ?? NOTHING}
                shared={match?.shared}
                stored={match?.stored}
                progress={phase === 'listening' ? progress : undefined}
                sample={idle ? sample?.points : undefined}
                label={label}
              />
            )}
            <div className="views" role="group" aria-label="Picture">
              <button aria-pressed={view === 'deep'} onClick={() => choose('deep')}>3D</button>
              <button aria-pressed={view === 'flat'} onClick={() => choose('flat')}>Flat</button>
            </div>
          </div>
          <div className="below">
            <div className="say" aria-live="polite">
              {song && match && reading ? <Answer song={song} match={match} reading={reading} /> : <Say phase={phase} trouble={trouble} count={count} loading={loading} playing={playing} deep={view === 'deep'} />}
            </div>
            <div className="act">
              {busy ? (
                <button className="main" onClick={cancel}>Stop</button>
              ) : (
                <button className="main" disabled={loading !== 'done'} onClick={() => void listen(microphone)}>{phase === 'idle' ? 'Listen' : 'Listen again'}</button>
              )}
              <fieldset disabled={busy || loading !== 'done'}>
                <legend>Or try a noisy clip</legend>
                <label>
                  <span>Song</span>
                  <select value={pick} onChange={e => setPick(e.target.value)}>
                    <option value="">Surprise me</option>
                    {withClips.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </select>
                </label>
                <label>
                  <span>Noise</span>
                  <select value={noise} onChange={e => setNoise(e.target.value as NoiseKind)}>
                    <option value="rain">Heavy rain</option>
                    <option value="crowd">People talking</option>
                  </select>
                </label>
                <label className="wide">
                  <span>The noise is <b>{loudness(db)}</b></span>
                  <input type="range" min={-6} max={15} step={1} value={-db + 9} onChange={e => setDb(9 - +e.target.value)} aria-valuetext={loudness(db)} />
                </label>
                <button className="second" onClick={tryClip}>Play it</button>
              </fieldset>
            </div>
          </div>
        </main>
      )}
    </>
  )
}

function Say({ phase, trouble, count, loading, playing, deep }: { deep: boolean; phase: Phase; trouble: Trouble | 'clip'; count: number; loading: string; playing?: Song }) {
  const [head, text] = ((): [string, string] => {
    switch (phase) {
      case 'starting': return ['Getting ready', playing ? 'Loading the clip.' : 'Allow the microphone if the browser asks.']
      case 'listening': return ['Listening', playing ? 'This is what the noise leaves of the song. Each mark is a point that stood out.' : 'Hold it near the music. Each mark is a point that stood out from the noise.']
      case 'unknown': return ['I don’t know this one', 'It is not in the library, or the noise covered too much of it. You can add songs in the library.']
      case 'quiet': return ['Too quiet to tell', 'Almost no sound arrived. Move closer, or check which microphone the browser uses.']
      case 'trouble': return TROUBLE[trouble]
      default:
        if (loading === 'failed') return ['The library did not load', 'Check the connection and load the page again.']
        return ['Which song is this?', count ? `Play it a few seconds of one of the ${count} songs it knows, or of a song you added. Nothing you play leaves this device.` : 'Loading the library.']
    }
  })()
  return (
    <>
      <h1>{head}</h1>
      <p className="lead">{text}</p>
      {phase === 'idle' && count > 0 && (
        <>
          <p className="links"><a href="#library">See the songs, or add yours</a></p>
          {sample && (
            <p className="note">
              {deep
                ? `Above are ${SHORT} seconds of “${sample.title}”. The hills are its sound, higher where it is louder. The library keeps only the points on top. Drag to turn it.`
                : `Above are 12 seconds of “${sample.title}” as the library keeps them: only the points that stand out, by time and pitch.`}
            </p>
          )}
        </>
      )}
      {phase === 'unknown' && playing && <p className="lead">The clip was {playing.title}. Try again with less noise.</p>}
    </>
  )
}
