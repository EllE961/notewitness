// Opens the built app from `dist` in headless Chrome. Set CHROME if Chrome is in an unusual place.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '..')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' }
const PLACES = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']

/** `microphone` is a WAV file that Chrome plays into the page, or 'refused'. */
export async function openApp({ microphone, width = 1280, height = 860, mobile = false, scale = 1, theme = 'dark' } = {}) {
  const server = createServer((q, r) => {
    const path = join(root, 'dist', q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]))
    try {
      const body = readFileSync(path)
      r.setHeader('content-type', TYPES[extname(path)] ?? 'application/octet-stream').end(body)
    } catch {
      r.writeHead(404).end()
    }
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  const chromePath = process.env.CHROME ?? PLACES.find(existsSync)
  if (!chromePath) throw new Error('Chrome was not found. Set CHROME to its path.')
  const profile = mkdtempSync(join(tmpdir(), 'notewitness-'))
  const flags = ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`]
  if (microphone === 'refused') flags.push('--deny-permission-prompts', '--use-fake-device-for-media-stream')
  else if (microphone) flags.push('--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${microphone}`)
  // The machines that run the checks have no graphics card.
  if (process.env.CI) flags.push('--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  const chrome = spawn(chromePath, [...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const port = await new Promise(ok => {
    let text = ''
    chrome.stderr.on('data', d => {
      text += d
      const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(text)
      if (m) ok(m[1])
    })
  })
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page')
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise(ok => { ws.onopen = ok })
  const waiting = new Map(), hear = new Map(), errors = []
  let id = 0
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    hear.get(d.method)?.(d.params)
    if (d.id) waiting.get(d.id)(d)
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '))
  }
  // Chrome may be gone before it answers. Nothing may wait for it then.
  ws.onclose = () => { for (const answer of waiting.values()) answer({ result: {}, gone: true }) }
  const send = async (method, params = {}) => {
    if (ws.readyState !== WebSocket.OPEN) throw new Error(`Chrome is gone, before ${method}`)
    const d = await new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })) })
    waiting.delete(d.id)
    if (d.gone && method !== 'Browser.close') throw new Error(`Chrome went away during ${method}`)
    return d
  }
  const js = async text => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${text}})()`, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description)
    return r.result.result.value
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] })
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` })
  const wait = async (test, ms = 20_000) => js(`const t=performance.now(); while(!(()=>{return ${test}})()){ if(performance.now()-t>${ms}) throw new Error('Waited too long for: '+${JSON.stringify(test)}+' | page says: '+document.body.innerText.slice(0,300)); await new Promise(r=>setTimeout(r,30)) } return Math.round(performance.now()-t)`)
  await wait(`document.querySelector('.act .main') && !document.querySelector('.act .main').disabled`)
  return {
    send, js, wait, errors,
    on: (method, work) => hear.set(method, work),
    head: () => js(`return document.querySelector('h1').textContent`),
    press: text => js(`const b=[...document.querySelectorAll('main button,main summary'),...document.querySelectorAll('header a,header button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}); if(!b) throw new Error('No button ${text}'); b.click()`),
    picture: async path => writeFileSync(path, Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64')),
    async close() {
      const gone = new Promise(ok => chrome.once('exit', ok))
      await send('Browser.close').catch(() => {})
      await Promise.race([gone, new Promise(ok => setTimeout(ok, 3000))])
      chrome.kill()
      server.close()
      server.closeAllConnections()
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* Windows may hold it a little longer */ }
    },
  }
}

/** A mono WAV file from numbers between -1 and 1. */
export function wav(samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40)
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2))
  return b
}
