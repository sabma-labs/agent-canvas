import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const root = path.resolve(__dirname, '..')
const sidecarDir = path.join(root, 'src-tauri', 'sidecars', 'whatsapp')
const outputDir = path.join(sidecarDir, 'dist')
const outputBundle = path.join(outputDir, 'sidecar-bundle.cjs')
const stableBundleScript = path.join(root, 'src-tauri', 'whatsapp-sidecar.cjs')
const stableNodeBin = path.join(root, 'src-tauri', 'whatsapp-node')
const stableNodeExe = path.join(root, 'src-tauri', 'whatsapp-node.exe')
const outputWinExe = path.join(outputDir, 'whatsapp-sidecar.exe')

function resolveNpmCommand() {
  const execDir = path.dirname(process.execPath)
  const npmCliCandidates = [
    path.join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(execDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]
  for (const p of npmCliCandidates) {
    if (existsSync(p)) {
      return { cmd: process.execPath, baseArgs: [p] }
    }
  }
  if (process.platform === 'win32') {
    return { cmd: 'npm.cmd', baseArgs: [] }
  }
  return { cmd: 'npm', baseArgs: [] }
}

function run(cmd, args, cwd) {
  const fullArgs = args
  const res = spawnSync(cmd, fullArgs, {
    cwd,
    stdio: 'inherit',
    shell: false,
  })
  if (res.error) {
    throw new Error(`${cmd} ${fullArgs.join(' ')} failed to start: ${res.error.message}`)
  }
  if (res.signal) {
    throw new Error(`${cmd} ${fullArgs.join(' ')} terminated by signal ${res.signal}`)
  }
  if (res.status !== 0) {
    throw new Error(`${cmd} ${fullArgs.join(' ')} failed with exit code ${res.status}`)
  }
}

function runNpm(args, cwd) {
  const npm = resolveNpmCommand()
  run(npm.cmd, [...npm.baseArgs, ...args], cwd)
}

function main() {
  if (!existsSync(sidecarDir)) {
    throw new Error(`[sidecar-build] sidecar directory not found: ${sidecarDir}`)
  }

  mkdirSync(outputDir, { recursive: true })

  console.log('[sidecar-build] installing sidecar dependencies...')
  runNpm(['install'], sidecarDir)

  console.log('[sidecar-build] building whatsapp-sidecar.exe...')
  runNpm(['run', 'build:bundle'], sidecarDir)

  if (process.platform === 'win32') {
    console.log('[sidecar-build] building Windows whatsapp-sidecar.exe...')
    runNpm(['run', 'build:win'], sidecarDir)
  }

  if (!existsSync(outputBundle)) {
    throw new Error(`[sidecar-build] expected output not found: ${outputBundle}`)
  }

  // Keep stable resource paths so runtime auto-start does not depend on nested
  // directory layout inside the installer resources directory.
  copyFileSync(outputBundle, stableBundleScript)
  copyFileSync(process.execPath, stableNodeBin)

  if (process.platform === 'win32') {
    copyFileSync(process.execPath, stableNodeExe)
  }

  console.log(`[sidecar-build] built bundle: ${outputBundle}`)
  if (process.platform === 'win32' && existsSync(outputWinExe)) {
    console.log(`[sidecar-build] built exe: ${outputWinExe}`)
  }
  console.log(`[sidecar-build] copied script: ${stableBundleScript}`)
  console.log(`[sidecar-build] copied node runtime: ${stableNodeBin}`)
  if (process.platform === 'win32') {
    console.log(`[sidecar-build] copied node runtime: ${stableNodeExe}`)
  }
}

main()
