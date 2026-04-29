import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const root = path.resolve(__dirname, '..')

const userArgs = process.argv.slice(2)
const isBuild = userArgs.includes('build')
const isWindows = process.platform === 'win32'

const tauriBin = isWindows
  ? path.join(root, 'node_modules', '.bin', 'tauri.cmd')
  : path.join(root, 'node_modules', '.bin', 'tauri')

const finalArgs = [...userArgs]
if (isBuild && isWindows) {
  finalArgs.push('--config', 'src-tauri/tauri.windows.conf.json')
}

const res = spawnSync(tauriBin, finalArgs, {
  cwd: root,
  stdio: 'inherit',
  // On Windows, .cmd files must be launched through a shell.
  shell: isWindows,
})

if (res.error) {
  throw new Error(`failed to run tauri: ${res.error.message}`)
}
if (res.signal) {
  throw new Error(`tauri terminated by signal ${res.signal}`)
}
process.exit(res.status ?? 1)
