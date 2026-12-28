// Uses the built app the way a person would, in real Chrome. Run `npm run build` first.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openApp, root, wav } from './chrome.mjs'

const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'notewitness-sound-'))
const songs = JSON.parse(readFileSync(join(root, 'app/public/catalogue/songs.json'), 'utf8'))
const file = (name, samples, rate = 48_000) => { const p = join(work, name); writeFileSync(p, wav(samples, rate)); return p }

let seed = 7
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
/** A tune nobody has heard before. */
function tune(seconds, rate) {
  const out = new Array(seconds * rate).fill(0)
  for (let t = 0; t < seconds - 0.6; t += 0.21) {
    const hz = 160 * 2 ** (Math.floor(random() * 36) / 12), from = Math.floor(t * rate)
    for (let i = 0; i < 0.6 * rate; i++) out[from + i] += 0.2 * Math.exp((-5 * i) / rate) * (Math.sin((6.2832 * hz * i) / rate) + 0.5 * Math.sin((12.566 * hz * i) / rate))
  }
  return out
}
const same = (a, b) => { if (a !== b) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`) }

const checks = {
  async 'names a song from the microphone'() {
    const song = songs[Math.floor(songs.length / 2)], clip = join(work, 'song.wav')
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(root, 'app/public', song.clip), '-ar', '48000', clip])
    const app = await openApp({ microphone: clip })
    if (shots) await app.picture(join(shots, 'start.png'))
    await app.press('Listen')
    await app.wait(`document.querySelector('main').dataset.phase==='found'`)
    same(await app.head(), song.title)
    await app.press('Show the evidence')
    await new Promise(r => setTimeout(r, 1300))
    if (shots) await app.picture(join(shots, 'found.png'))
    await app.press('History')
    await app.wait(`document.querySelector('.past .name')?.textContent===${JSON.stringify(song.title)}`)
    if (shots) await app.picture(join(shots, 'history.png'))
    return app
  },
  async 'does not invent a name for a new tune'() {
    const app = await openApp({ microphone: file('new.wav', tune(14, 48_000)), theme: 'light' })
    await app.press('Listen')
    await app.wait(`['found','unknown','quiet'].includes(document.querySelector('main').dataset.phase)`, 25_000)
    if (shots) await app.picture(join(shots, 'unknown-light.png'))
    same(await app.head(), 'I don’t know this one')
    return app
  },
  async 'says when it is too quiet'() {
    const app = await openApp({ microphone: file('quiet.wav', new Array(14 * 48_000).fill(0)) })
    await app.press('Listen')
    await app.wait(`document.querySelector('main').dataset.phase==='quiet'`, 25_000)
    return app
  },
  async 'explains a blocked microphone'() {
    const app = await openApp({ microphone: 'refused' })
    await app.press('Listen')
    await app.wait(`document.querySelector('main').dataset.phase==='trouble'`)
    same(await app.head(), 'The microphone is blocked')
    return app
  },
  async 'recognises a noisy clip on a phone'() {
    const app = await openApp({ width: 375, height: 812, mobile: true })
    if (shots) await app.picture(join(shots, 'phone.png'))
    await app.js(`const s=document.querySelector('fieldset select'); s.value=${JSON.stringify(songs[3].id)}; s.dispatchEvent(new Event('change',{bubbles:true}))`)
    await app.press('Play it')
    await app.wait(`document.querySelector('main').dataset.phase==='listening'`)
    await app.wait(`document.querySelector('main').dataset.phase!=='listening'`)
    same(await app.head(), songs[3].title)
    if (await app.js(`return document.documentElement.scrollWidth>innerWidth`)) throw new Error('the page is wider than the phone')
    if (shots) await app.picture(join(shots, 'phone-found.png'))
    return app
  },
  async 'shows the match in 3D and in flat'() {
    const app = await openApp()
    if (await app.js(`return !document.querySelector('.scene')`)) await app.press('3D')
    await app.wait(`document.querySelector('.scene canvas')`)
    await app.js(`const s=document.querySelector('fieldset select'); s.value=${JSON.stringify(songs[3].id)}; s.dispatchEvent(new Event('change',{bubbles:true}))`)
    await app.press('Play it')
    await app.wait(`document.querySelector('main').dataset.phase==='found'`, 30_000)
    await new Promise(r => setTimeout(r, 3000))
    if (shots) await app.picture(join(shots, 'deep.png'))
    // Before a match nothing in the scene is ember.
    const shot = (await app.send('Page.captureScreenshot', { clip: { x: 0, y: 80, width: 1280, height: 480, scale: 0.25 } })).result.data
    const red = await app.js(`const i=new Image(); i.src='data:image/png;base64,${shot}'; await i.decode(); const c=document.createElement('canvas'); c.width=i.width; c.height=i.height; const k=c.getContext('2d'); k.drawImage(i,0,0); const d=k.getImageData(0,0,c.width,c.height).data; let n=0; for(let p=0;p<d.length;p+=4) if(d[p]>150&&d[p]>d[p+2]+60) n++; return n`)
    if (red < 50) throw new Error(`the match did not light the landscape: ${red} ember points`)
    await app.press('Flat')
    await app.wait(`document.querySelector('.field') && !document.querySelector('.scene')`)
    same(await app.head(), songs[3].title)
    return app
  },
  async 'learns a song, keeps it, recognises it and forgets it'() {
    const sound = tune(16, 48_000), path = file('Tester - My tune.wav', sound)
    const app = await openApp({ microphone: path })
    await app.press('Library')
    const bytes = readFileSync(path).toString('base64')
    await app.js(`const b=Uint8Array.from(atob(${JSON.stringify(bytes)}),c=>c.charCodeAt(0)); const d=new DataTransfer(); d.items.add(new File([b],'Tester - My tune.wav')); d.items.add(new File(['no sound'],'notes.txt')); const i=document.querySelector('input[type=file]'); i.files=d.files; i.dispatchEvent(new Event('change',{bubbles:true}))`)
    await app.wait(`document.querySelector('[role=alert]')`)
    same(await app.js(`return document.querySelector('.songs .name').textContent`), 'My tune')
    if (shots) await app.picture(join(shots, 'library.png'))
    await app.send('Page.reload')
    await app.wait(`document.querySelector('.songs .name')?.textContent==='My tune'`)
    await app.press('Listen')
    await app.wait(`document.querySelector('.act .main')`)
    await app.press('Listen')
    await app.wait(`document.querySelector('main').dataset.phase==='found'`, 25_000)
    same(await app.head(), 'My tune')
    await app.press('Library')
    await app.wait(`document.querySelector('[aria-label="Remove My tune"]')`)
    await app.js(`document.querySelector('[aria-label="Remove My tune"]').click()`)
    await app.wait(`document.querySelector('.songs .name').textContent!=='My tune'`)
    return app
  },
}

let failed = 0
const only = process.argv[3]
const names = Object.keys(checks).filter(n => !only || n.includes(only))
// Two at a time: each one spends most of its time listening.
await Promise.all([0, 1].map(async () => {
  for (let name; (name = names.shift());) {
    let app
    const began = performance.now()
    try {
      app = await checks[name]()
      if (app.errors.length) throw new Error(`the page reported: ${app.errors.join(' | ')}`)
      console.log(`ok    ${name} (${((performance.now() - began) / 1000).toFixed(0)} s)`)
    } catch (e) {
      failed++
      console.log(`FAIL  ${name}\n      ${e.message}`)
    }
    await app?.close()
  }
}))
process.exit(failed ? 1 : 0)
