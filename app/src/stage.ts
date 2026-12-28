import { across, COLUMNS, Relief, ROWS } from './relief.ts'
import * as shaders from './shaders.ts'
import type { Source } from './sound.ts'
import { BINS, HOP, RATE, seconds, type Points } from './types.ts'

const LONG = 6.4, DEEP = 2.7, TALL = 1.05

export interface Show {
  sound?: Pick<Source, 'rate' | 'view'>
  listening: boolean
  heard: Points
  shared?: Points
  stored?: Points
}
type Vec = [number, number, number]
interface Program { at: WebGLProgram; of(name: string): WebGLUniformLocation | null }
interface Target { frame: WebGLFramebuffer; picture: WebGLTexture; w: number; h: number }

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The landscape: time to the right, pitch into the distance, loudness upwards. */
export class Stage {
  private gl: WebGL2RenderingContext
  private canvas: HTMLCanvasElement
  private ink: CanvasRenderingContext2D
  private programs: Record<'land' | 'floor' | 'dots' | 'beams' | 'sparks' | 'links' | 'shrink' | 'spread' | 'finish', Program>
  private levels: WebGLTexture
  private heat: WebGLTexture
  private marks: { array: WebGLVertexArrayObject; data: WebGLBuffer; count: number }[] = []
  private bare: WebGLVertexArrayObject
  private grid: WebGLVertexArrayObject
  private solid?: { frame: WebGLFramebuffer; parts: WebGLRenderbuffer[] }
  private chain: Target[] = []
  private deepColor: boolean
  private show: Show = { listening: false, heard: [] }
  private relief?: Relief
  private born = new Map<number, number>()
  private agree = new Set<number>()
  private locked = -1
  private span = 12
  private top = -30
  private view = new Float32Array(16)
  private eye: Vec = [0, 3, 8]
  private look = { turn: -0.5, lift: 0.5, far: 10 }
  private hand = { turn: 0, lift: 0 }
  private pointer?: { x: number; y: number }
  private began = performance.now()
  private woken = performance.now()
  private started = 0
  private last = 0
  private slow = 0
  private sharp = 1
  /** The processor draws the scene, so it gets fewer and smaller pictures. */
  private weak: boolean
  private frame = 0
  private jolt = 0
  private seen = true
  private ends = new AbortController()

  /** `insist` also accepts a computer without a graphics card. */
  constructor(canvas: HTMLCanvasElement, labels: HTMLCanvasElement, insist: boolean, lost: () => void) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, failIfMajorPerformanceCaveat: !insist })
    if (!gl) throw new Error('no 3D here')
    const card = gl.getExtension('WEBGL_debug_renderer_info')
    this.weak = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(card ? card.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
    if (this.weak && !insist) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      throw new Error('no 3D here')
    }
    this.gl = gl
    this.canvas = canvas
    this.ink = labels.getContext('2d')!
    this.deepColor = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
    const p = (s: string[]) => program(gl, s[0], s[1])
    this.programs = {
      land: p(shaders.land), floor: p(shaders.floor), dots: p(shaders.dots), beams: p(shaders.beams), sparks: p(shaders.sparks),
      links: p(shaders.links), shrink: p(shaders.shrink), spread: p(shaders.spread), finish: p(shaders.finish),
    }
    this.levels = texture(gl, gl.NEAREST)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, COLUMNS, ROWS)
    this.heat = texture(gl, gl.LINEAR)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, COLUMNS, ROWS)
    this.bare = gl.createVertexArray()
    this.grid = gl.createVertexArray()
    gl.bindVertexArray(this.grid)
    const order = new Uint32Array((ROWS - 1) * (COLUMNS - 1) * 6)
    for (let r = 0, i = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLUMNS - 1; c++) {
        const a = r * COLUMNS + c, b = a + COLUMNS
        order.set([a, b, a + 1, a + 1, b, b + 1], i)
        i += 6
      }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW)
    // All the points, only the ones that agree, and the lines between those.
    for (let i = 0; i < 3; i++) {
      const array = gl.createVertexArray(), data = gl.createBuffer()
      gl.bindVertexArray(array)
      gl.bindBuffer(gl.ARRAY_BUFFER, data)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
      gl.vertexAttribDivisor(0, 1)
      this.marks.push({ array, data, count: 0 })
    }
    gl.bindVertexArray(null)

    const { signal } = this.ends
    canvas.addEventListener('webglcontextlost', lost, { signal })
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId)
      this.pointer = undefined
    }, { signal })
    canvas.addEventListener('pointermove', e => {
      const box = canvas.getBoundingClientRect()
      if (e.buttons) this.turn(-e.movementX * 0.006, e.movementY * 0.005)
      else if (e.pointerType === 'mouse') this.pointer = { x: e.clientX - box.x, y: e.clientY - box.y }
      this.wake()
    }, { signal })
    canvas.addEventListener('pointerleave', () => { this.pointer = undefined; this.wake() }, { signal })
    canvas.addEventListener('dblclick', () => { this.hand = { turn: 0, lift: 0 }; this.wake() }, { signal })
    canvas.addEventListener('keydown', e => {
      const by = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]
      if (!by) return
      e.preventDefault()
      this.turn(by[0], by[1])
    }, { signal })
    const size = new ResizeObserver(() => this.wake())
    size.observe(canvas)
    const near = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; if (this.seen) this.wake() })
    near.observe(canvas)
    signal.addEventListener('abort', () => { size.disconnect(); near.disconnect() })
    this.wake()
  }

  end() {
    cancelAnimationFrame(this.frame)
    this.frame = -1
    this.ends.abort()
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  private turn(turn: number, lift: number) {
    this.hand.turn = Math.max(-1.6, Math.min(1.6, this.hand.turn + turn))
    this.hand.lift = Math.max(-0.4, Math.min(0.9, this.hand.lift + lift))
    this.wake()
  }

  private wake() {
    this.woken = performance.now()
    if (!this.frame) this.frame = requestAnimationFrame(this.draw)
  }

  set(show: Show) {
    const before = this.show
    this.show = show
    if (show.sound !== before.sound) {
      this.relief = show.sound && new Relief(show.sound.rate)
      this.top = -30
      this.born.clear()
      this.started = this.clock()
    }
    if (show.shared !== before.shared) {
      this.locked = show.shared ? performance.now() : -1
      this.agree = new Set()
      for (let i = 0; i < (show.shared?.length ?? 0); i += 2) this.agree.add(show.shared![i] * BINS + show.shared![i + 1])
      this.warm(show.shared ?? [])
    }
    this.place()
    this.wake()
  }

  private place() {
    const { heard, stored } = this.show
    const now = this.clock(), all: number[] = [], same: number[] = [], lines: number[] = []
    for (let i = 0; i < heard.length; i += 2) {
      const key = heard[i] * BINS + heard[i + 1], hit = this.agree.has(key)
      // The sample appears together with its landscape, not all at once.
      if (!this.born.has(key)) this.born.set(key, this.show.listening ? now : now + heard[i] * 0.0022)
      all.push(heard[i], heard[i + 1], hit ? 1 : 0, this.born.get(key)!)
      if (hit) same.push(heard[i], heard[i + 1], 1, 0)
    }
    for (let i = 0; i < (stored?.length ?? 0); i += 2) all.push(stored![i], stored![i + 1], 2, 0)
    for (let i = 4; i < same.length; i += 4) lines.push(same[i - 4], same[i - 3], same[i], same[i + 1])
    const gl = this.gl
    ;[all, same, lines].forEach((list, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.marks[i].data)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list), gl.DYNAMIC_DRAW)
      this.marks[i].count = list.length / 4
    })
  }

  /** How close every part of the landscape is to a point that agrees. */
  private warm(points: Points) {
    const map = new Uint8Array(COLUMNS * ROWS)
    for (let i = 0; i < points.length; i += 2) {
      const c = Math.round(across(points[i + 1]) * (COLUMNS - 1)), r = points[i]
      for (let y = Math.max(0, r - 9); y <= Math.min(ROWS - 1, r + 9); y++) {
        for (let x = Math.max(0, c - 14); x <= Math.min(COLUMNS - 1, c + 14); x++) {
          const v = 255 * Math.exp(-((x - c) ** 2) / 50 - (y - r) ** 2 / 22)
          if (v > map[y * COLUMNS + x]) map[y * COLUMNS + x] = v
        }
      }
    }
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, this.heat)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLUMNS, ROWS, gl.RED, gl.UNSIGNED_BYTE, map)
  }

  private clock = () => (performance.now() - this.began) / 1000

  private draw = (at: number) => {
    this.frame = 0
    if (!this.seen) return
    const { listening, shared, heard, sound } = this.show
    const quiet = calm()
    const since = this.locked < 0 ? 0 : at - this.locked
    const lively = listening || (this.locked >= 0 && since < 6000) || at - this.woken < 3000
    // Nothing new to see: half the frames, and none at all after a while.
    if (at - this.last < (this.weak ? 120 : lively ? 0 : 30)) { this.frame = requestAnimationFrame(this.draw); return }
    const step = Math.min(0.1, (at - this.last) / 1000)
    if (lively && step < 0.1) this.pace(step)
    this.last = at

    const relief = this.relief
    let grown = 0
    if (relief && sound) {
      const from = relief.rows
      grown = relief.grow(sound.view(), quiet ? ROWS : 12)
      if (grown) {
        const gl = this.gl
        gl.bindTexture(gl.TEXTURE_2D, this.levels)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, COLUMNS, grown, gl.RED, gl.FLOAT, relief.levels, from * COLUMNS)
      }
    }
    const heardFor = seconds(relief?.rows ?? 0)
    const wide = shared ? Math.max(1.6, seconds(heard.at(-2) ?? 0) + 0.1) : listening ? Math.min(12, Math.max(1.6, heardFor + 0.12)) : heard.length ? Math.max(3, seconds(heard.at(-2)!)) : 12
    const ease = (k: number) => (quiet ? 1 : 1 - Math.exp(-step * k))
    this.span += (wide - this.span) * ease(4)
    this.top += (Math.max(-46, relief?.loudest ?? -30) - this.top) * ease(6)

    this.aim(at, since, quiet, ease)
    this.paint(since, quiet, wide)
    this.write()
    const busy = !quiet || grown > 0 || at - this.woken < 300
    if (busy && (lively || at - this.woken < 45_000)) this.frame ||= requestAnimationFrame(this.draw)
  }

  /** Draws fewer dots when this computer cannot keep up. */
  private pace(step: number) {
    this.slow = this.slow * 0.95 + step * 0.05
    if (this.slow > 0.026 && this.sharp > 0.5) {
      this.sharp = Math.max(0.5, this.sharp - 0.2)
      this.slow = 0.012
    }
  }

  private aim(at: number, since: number, quiet: boolean, ease: (k: number) => number) {
    const { clientWidth: w, clientHeight: h } = this.canvas
    const ratio = w / Math.max(h, 1), t = quiet ? 0 : (at - this.began) / 1000
    const narrow = Math.max(0, Math.min(1, (1.9 - ratio) / 1.1))
    let turn = -0.42 + 0.3 * Math.sin(t * 0.13), lift = 0.44
    if (this.show.listening) { turn = 0.5 + 0.12 * Math.sin(t * 0.3); lift = 0.33 }
    let pull = 1
    if (this.locked >= 0) {
      const s = quiet ? 99 : since / 1000
      turn = s < 0.95 ? 0.2 : -0.45 + 0.35 * Math.sin((s - 0.95) * 0.16)
      lift = s < 0.95 ? 0.3 : 0.5
      pull = s < 0.95 ? 1.12 : 1
    }
    turn = turn * (1 - narrow) - 0.85 * narrow + this.hand.turn
    lift = Math.max(0.08, Math.min(1.45, lift + this.hand.lift + 0.08 * narrow))
    const k = ease(this.locked >= 0 && since > 950 && since < 4000 ? 1.7 : 2.6)
    this.look.turn += (turn - this.look.turn) * k
    this.look.lift += (lift - this.look.lift) * k
    // Close enough that the landscape fills the picture from this side.
    let far = 9
    for (let i = 0; i < 4; i++) {
      this.point(far, ratio)
      let most = 0
      for (let c = 0; c < 8; c++) {
        const [x, y] = this.project([(c & 1 ? 0.5 : -0.5) * LONG, c & 2 ? TALL * 0.75 : 0, (c & 4 ? 0.5 : -0.5) * DEEP])
        most = Math.max(most, Math.abs(x) / 0.93, Math.abs(y) / 0.84)
      }
      far *= 0.25 + 0.75 * most
    }
    this.look.far += (far * pull - this.look.far) * k
    // The whole picture jolts as the recording lands.
    const hit = this.locked < 0 || quiet ? -1 : since / 1000 - 0.95
    this.jolt = hit > 0 && hit < 1.2 ? 0.05 * Math.exp(-hit * 5) * Math.sin(hit * 42) : 0
    this.point(this.look.far, ratio)
  }

  private point(far: number, ratio: number) {
    const { turn, lift } = this.look, mid = 0.24 + this.jolt
    const e: Vec = [Math.sin(turn) * Math.cos(lift) * far, Math.sin(lift) * far + mid, Math.cos(turn) * Math.cos(lift) * far]
    this.eye = e
    const f: Vec = [-e[0] / far, (mid - e[1]) / far, -e[2] / far]
    const flat = Math.hypot(f[0], f[2]), r: Vec = [-f[2] / flat, 0, f[0] / flat]
    const u: Vec = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    const dot = (a: Vec) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2])
    const zoom = 1 / Math.tan(0.3), a = zoom / ratio, near = 0.2, end = 60
    const z = -(end + near) / (end - near), zw = (-2 * end * near) / (end - near)
    this.view.set([
      r[0] * a, u[0] * zoom, -f[0] * z, f[0],
      r[1] * a, u[1] * zoom, -f[1] * z, f[1],
      r[2] * a, u[2] * zoom, -f[2] * z, f[2],
      dot(r) * a, dot(u) * zoom, -dot(f) * z + zw, dot(f),
    ])
  }

  private project([x, y, z]: Vec): Vec {
    const v = this.view, w = v[3] * x + v[7] * y + v[11] * z + v[15]
    return [(v[0] * x + v[4] * y + v[8] * z + v[12]) / w, (v[1] * x + v[5] * y + v[9] * z + v[13]) / w, w]
  }

  private paint(since: number, quiet: boolean, wide: number) {
    const gl = this.gl, { canvas, programs } = this
    const scale = this.weak ? 0.4 : Math.min(devicePixelRatio || 1, 2) * this.sharp
    const w = Math.max(2, Math.round(canvas.clientWidth * scale)), h = Math.max(2, Math.round(canvas.clientHeight * scale))
    if (canvas.width !== w || canvas.height !== h || !this.solid) this.room(w, h)
    const rows = Math.min(this.relief?.rows ?? 0, this.show.listening ? ROWS : Math.ceil((wide * RATE) / HOP) + 1)
    const lock = this.locked < 0 ? -1 : quiet ? 99 : since / 1000
    const run = this.locked < 0 ? this.clock() - this.started - 1.2 : lock - 3.2
    const sweep = quiet || this.show.listening || run < 0 ? -99 : ((run % (this.span + 1.2)) / this.span - 0.5) * LONG

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.solid!.frame)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 1)
    gl.depthMask(true)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    const use = (p: Program) => {
      gl.useProgram(p.at)
      gl.uniformMatrix4fv(p.of('view'), false, this.view)
      gl.uniform1i(p.of('levels'), 0)
      gl.uniform1i(p.of('heat'), 1)
      gl.uniform1f(p.of('top'), this.top)
      gl.uniform1f(p.of('rows'), rows)
      gl.uniform1f(p.of('span'), this.span)
      gl.uniform1f(p.of('now'), this.clock())
      gl.uniform1f(p.of('lock'), lock)
      gl.uniform1f(p.of('sweep'), sweep)
      gl.uniform1f(p.of('still'), quiet ? 1 : 0)
      gl.uniform1f(p.of('live'), this.show.listening ? 1 : 0)
      gl.uniform2f(p.of('screen'), w, h)
      gl.uniform3fv(p.of('eye'), this.eye)
      return p
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.heat)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.levels)
    if (rows > 1) {
      gl.bindVertexArray(this.grid)
      const land = use(programs.land)
      for (const flip of [-1, 1]) {
        gl.uniform1f(land.of('flip'), flip)
        gl.drawElements(gl.TRIANGLES, (rows - 1) * (COLUMNS - 1) * 6, gl.UNSIGNED_INT, 0)
        // The reflection must not hide what stands on the floor.
        if (flip < 0) gl.clear(gl.DEPTH_BUFFER_BIT)
      }
    }
    // Everything from here on is light.
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    gl.depthMask(false)
    gl.bindVertexArray(this.bare)
    use(programs.floor)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    const many = (p: Program, i: number, mode: number, corners: number) => {
      if (!this.marks[i].count) return
      gl.bindVertexArray(this.marks[i].array)
      use(p)
      gl.drawArraysInstanced(mode, 0, corners, this.marks[i].count)
    }
    if (lock > 0.95) {
      many(programs.links, 2, gl.TRIANGLE_STRIP, 26)
      many(programs.beams, 1, gl.TRIANGLE_STRIP, 4)
      if (!quiet) many(programs.sparks, 1, gl.POINTS, 5)
    }
    many(programs.dots, 0, gl.TRIANGLE_STRIP, 4)

    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(this.bare)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.solid!.frame)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.chain[0].frame)
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    const pass = (p: Program, from: Target, to: Target | null, add?: Target) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null)
      gl.viewport(0, 0, to?.w ?? w, to?.h ?? h)
      gl.useProgram(p.at)
      gl.uniform1i(p.of('a'), 0)
      gl.uniform1i(p.of('b'), 1)
      gl.uniform2f(p.of('px'), 1 / from.w, 1 / from.h)
      gl.uniform1f(p.of('first'), from === this.chain[0] ? 1 : 0)
      if (add) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, add.picture)
      }
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, from.picture)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    for (let i = 1; i < this.chain.length; i++) pass(programs.shrink, this.chain[i - 1], this.chain[i])
    gl.blendFunc(gl.ONE, gl.ONE)
    for (let i = this.chain.length - 1; i > 1; i--) {
      gl.enable(gl.BLEND)
      pass(programs.spread, this.chain[i], this.chain[i - 1])
    }
    gl.disable(gl.BLEND)
    pass(programs.finish, this.chain[0], null, this.chain[1])
  }

  private room(w: number, h: number) {
    const gl = this.gl
    this.canvas.width = w
    this.canvas.height = h
    for (const t of this.chain) { gl.deleteFramebuffer(t.frame); gl.deleteTexture(t.picture) }
    if (this.solid) { gl.deleteFramebuffer(this.solid.frame); this.solid.parts.forEach(p => gl.deleteRenderbuffer(p)) }
    const kind = this.deepColor ? gl.RGBA16F : gl.RGBA8
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    const smooth = this.weak ? 0 : Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, kind, gl.SAMPLES) as Int32Array | null)?.[0] ?? 0)
    const parts = ([[kind, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const).map(([format, spot]) => {
      const part = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, part)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, smooth, format, w, h)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, spot, gl.RENDERBUFFER, part)
      return part
    })
    this.solid = { frame, parts }
    this.chain = []
    for (let i = 0; i < 7 && Math.min(w, h) >> i > 3; i++) {
      const picture = texture(gl, gl.LINEAR), tw = w >> i, th = h >> i
      gl.texStorage2D(gl.TEXTURE_2D, 1, kind, tw, th)
      const f = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0)
      this.chain.push({ frame: f, picture, w: tw, h: th })
    }
  }

  /** The scale, and the point under the mouse. */
  private write() {
    const { ink } = this, c = ink.canvas, w = this.canvas.clientWidth, h = this.canvas.clientHeight
    const scale = Math.min(devicePixelRatio || 1, 2)
    if (c.width !== Math.round(w * scale) || c.height !== Math.round(h * scale)) {
      c.width = Math.round(w * scale)
      c.height = Math.round(h * scale)
    }
    ink.setTransform(scale, 0, 0, scale, 0, 0)
    ink.clearRect(0, 0, w, h)
    ink.font = '12px "Schibsted Grotesk Variable", sans-serif'
    ink.textAlign = 'center'
    ink.textBaseline = 'middle'
    ink.fillStyle = 'rgba(214, 224, 234, 0.9)'
    ink.strokeStyle = 'rgba(5, 7, 10, 0.8)'
    ink.lineWidth = 3
    ink.lineJoin = 'round'
    const put = (text: string, p: Vec) => {
      const [x, y] = this.project(p)
      const half = ink.measureText(text).width / 2 + 8
      const left = Math.max(half, Math.min(w - half, (x * 0.5 + 0.5) * w)), down = (0.5 - y * 0.5) * h
      ink.strokeText(text, left, down)
      ink.fillText(text, left, down)
    }
    const x = (s: number) => (s / this.span - 0.5) * LONG
    for (let s = 0, by = this.span > 7 ? 2 : 1; s <= this.span + 0.01; s += by) put(`${s} s`, [x(s), 0, DEEP / 2 + 0.17])
    const side = this.look.turn > 0 ? 1 : -1
    put('low', [side * (LONG / 2 + 0.22), 0, DEEP / 2 - 0.15])
    put('high', [side * (LONG / 2 + 0.42), 0, -DEEP / 2 + 0.1])

    const mouse = this.pointer, relief = this.relief
    if (!mouse || !relief) return
    let best = 18, found: [number, number, number, number] | undefined
    const { heard } = this.show
    for (let i = 0; i < heard.length; i += 2) {
      const col = across(heard[i + 1]), level = relief.levels[Math.min(ROWS - 1, heard[i]) * COLUMNS + Math.round(col * (COLUMNS - 1))]
      const hill = Math.max(0, Math.min(1, (level - this.top + 58) / 58)) ** 1.9
      const [px, py] = this.project([x(seconds(heard[i])), hill * TALL * 0.9 + 0.035, (0.5 - col) * DEEP])
      const sx = (px * 0.5 + 0.5) * w, sy = (0.5 - py * 0.5) * h, d = Math.hypot(sx - mouse.x, sy - mouse.y)
      if (d < best) { best = d; found = [sx, sy, heard[i], heard[i + 1]] }
    }
    if (!found) return
    const [sx, sy, f, b] = found
    const lines = [`${Math.round((b * RATE) / 1024)} Hz at ${seconds(f).toFixed(1)} s`]
    if (this.show.shared) lines.push(this.agree.has(f * BINS + b) ? 'Also in the recording' : 'Not in the recording')
    const wide = Math.max(...lines.map(l => ink.measureText(l).width)) + 22, tall = lines.length * 18 + 12
    const left = Math.max(6, Math.min(w - wide - 6, sx - wide / 2)), up = sy - tall - 14 < 6 ? sy + 14 : sy - tall - 14
    ink.strokeStyle = '#fff'
    ink.lineWidth = 1.5
    ink.beginPath()
    ink.arc(sx, sy, 9, 0, 7)
    ink.stroke()
    ink.fillStyle = 'rgba(12, 14, 18, 0.92)'
    ink.beginPath()
    ink.roundRect(left, up, wide, tall, 7)
    ink.fill()
    ink.fillStyle = '#eef2f6'
    lines.forEach((l, i) => ink.fillText(l, left + wide / 2, up + 15 + i * 18))
  }
}

function texture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  return t
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const at = gl.createProgram()
  for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(kind)!
    gl.shaderSource(s, text)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    gl.attachShader(at, s)
  }
  gl.linkProgram(at)
  if (!gl.getProgramParameter(at, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(at) ?? 'program')
  const known = new Map<string, WebGLUniformLocation | null>()
  return {
    at,
    of(name) {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(at, name))
      return known.get(name)!
    },
  }
}
