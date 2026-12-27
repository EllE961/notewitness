// Builds the engine for the browser. Paths of the machine that builds it stay out of the file.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const cargo = process.env.CARGO_HOME ?? join(homedir(), '.cargo')
const target = 'wasm32-unknown-unknown'
const flags = [`--remap-path-prefix=${cargo}=cargo`, `--remap-path-prefix=${root}=notewitness`]
execFileSync('cargo', ['build', '--release', '--target', target, '-p', 'notewitness-wasm', '-j', '4'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
})
const built = join(root, 'target', target, 'release/notewitness_wasm.wasm')
if (readFileSync(built, 'latin1').includes(homedir())) throw new Error('The engine contains a path of this machine')
copyFileSync(built, join(root, 'app/src/engine.wasm'))
console.log(`engine.wasm ${Math.round(statSync(built).size / 1024)} KB`)
