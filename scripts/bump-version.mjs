import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const mode = process.argv.includes('--major')
  ? 'major'
  : process.argv.includes('--minor')
  ? 'minor'
  : 'patch'

const targetFiles = [
  'package.json',
  'package-lock.json',
  'src-tauri/Cargo.toml',
  'src-tauri/tauri.conf.json',
  'src-tauri/sidecars/whatsapp/package.json',
]

function bump(version, bumpMode) {
  const m = String(version).trim().match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) throw new Error(`Unsupported semver: ${version}`)
  let major = Number(m[1])
  let minor = Number(m[2])
  let patch = Number(m[3])

  if (bumpMode === 'major') {
    major += 1
    minor = 0
    patch = 0
  } else if (bumpMode === 'minor') {
    minor += 1
    patch = 0
  } else {
    patch += 1
  }
  return `${major}.${minor}.${patch}`
}

function updateJsonVersion(filePath, nextVersion) {
  const abs = path.join(root, filePath)
  const raw = fs.readFileSync(abs, 'utf8')
  const data = JSON.parse(raw)

  if (typeof data.version === 'string') data.version = nextVersion
  if (data.packages && data.packages[''] && typeof data.packages[''].version === 'string') {
    data.packages[''].version = nextVersion
  }

  fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`)
}

function updateCargoVersion(filePath, nextVersion) {
  const abs = path.join(root, filePath)
  const raw = fs.readFileSync(abs, 'utf8')
  const next = raw.replace(/^(version\s*=\s*")([0-9]+\.[0-9]+\.[0-9]+)(")/m, `$1${nextVersion}$3`)
  fs.writeFileSync(abs, next)
}

function readCurrentVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  return pkg.version
}

function writeVersion(nextVersion) {
  updateJsonVersion('package.json', nextVersion)
  updateJsonVersion('package-lock.json', nextVersion)
  updateCargoVersion('src-tauri/Cargo.toml', nextVersion)
  updateJsonVersion('src-tauri/tauri.conf.json', nextVersion)
  updateJsonVersion('src-tauri/sidecars/whatsapp/package.json', nextVersion)
}

const current = readCurrentVersion()
const next = bump(current, mode)
writeVersion(next)

process.stdout.write(`Version bumped (${mode}): ${current} -> ${next}\n`)
