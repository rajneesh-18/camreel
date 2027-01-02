// Installs the package the way a user would and imports it, so a missing file,
// a wrong `exports` path or a stray dependency is found before publishing.
// Run `npm run build` first.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'camreel-'))
const run = (command, args) => execFileSync(command, args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const names = (path) => JSON.parse(run('node', ['--input-type=module', '-e', `console.log(JSON.stringify(Object.keys(await import('${path}')).sort()))`]))

function expectNames(path, expected) {
  const found = names(path)
  if (String(found) !== String(expected)) throw new Error(`${path} exports ${found}, expected ${expected}`)
  console.log(`${path}: ${found.join(', ')}`)
}

try {
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', dir], { encoding: 'utf8' }))
  writeFileSync(join(dir, 'package.json'), '{ "private": true, "type": "module" }')
  const install = (...packages) => run('npm', ['install', '--no-audit', '--no-fund', ...packages])

  install(`./${filename}`, 'three')
  const installed = run('npm', ['ls', '--all', '--parseable'])
  if (/node_modules\/react(-dom)?$/m.test(installed)) throw new Error('Installing for plain Three.js pulled in React.')
  expectNames('camreel/three', ['createReel'])
  expectNames('camreel/three/debug', ['debugReel'])

  install('react', 'react-dom', '@react-three/fiber')
  expectNames('camreel', ['Reel', 'ReelCamera', 'ReelGroup', 'useReel', 'useReelValue', 'useSectionProgress'])
  expectNames('camreel/debug', ['ReelDebug'])
} finally {
  rmSync(dir, { recursive: true, force: true })
}
