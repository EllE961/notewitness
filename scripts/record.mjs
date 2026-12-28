// Records the built app recognising a noisy clip. Needs Chrome and ffmpeg.
//   node scripts/record.mjs docs/assets/listen.gif
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openApp, root } from './chrome.mjs'

const out = resolve(process.argv[2] ?? join(root, 'docs/assets/listen.gif'))
const title = process.argv[3] ?? 'Punk Rock Circuit'
const work = mkdtempSync(join(tmpdir(), 'notewitness-film-'))
const song = JSON.parse(readFileSync(join(root, 'app/public/catalogue/songs.json'), 'utf8')).find(s => s.title === title)
const app = await openApp({ width: 1120, height: 800 })
await app.js(`const set=(e,v)=>{Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,v); e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))}
  const [s,n]=document.querySelectorAll('fieldset select'); set(s,${JSON.stringify(song.id)}); set(n,'crowd'); set(document.querySelector('input[type=range]'),'13')`)
const frames = []
app.on('Page.screencastFrame', p => {
  frames.push({ at: p.metadata.timestamp, data: p.data })
  app.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {})
})
await app.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
const rest = ms => new Promise(ok => setTimeout(ok, ms))
await rest(1800)
await app.press('Play it')
await app.wait(`document.querySelector('main').dataset.phase==='listening'`)
await app.wait(`document.querySelector('main').dataset.phase!=='listening'`)
console.log('it said:', await app.head())
await rest(4600)
await app.press('Show the evidence')
await app.js(`window.scrollTo({top:document.body.scrollHeight,behavior:'smooth'})`)
await rest(1600)
await app.send('Page.stopScreencast')
await app.close()

// Each picture is shown for as long as it was on the screen.
const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at)
const list = frames.map((f, i) => {
  const file = join(work, `${String(i).padStart(4, '0')}.png`)
  writeFileSync(file, Buffer.from(f.data, 'base64'))
  return `file '${file.replaceAll('\\', '/')}'\nduration ${(gaps[i] ?? 2.5).toFixed(4)}`
})
writeFileSync(join(work, 'list.txt'), list.join('\n'))
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-vf', 'fps=16.667,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=112:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', out])
gaps.sort((a, b) => a - b)
console.log(`${frames.length} pictures, middle gap ${(gaps[gaps.length >> 1] * 1000).toFixed(0)} ms, ${(readFileSync(out).length / 1e6).toFixed(1)} MB`)
