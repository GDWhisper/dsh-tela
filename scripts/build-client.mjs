// Build ./client.js from src/client/entry.js into DSH's exact ModuleLoader envelope.
// Uses esbuild (devDependency only) so src/client/ can use standard ES modules while
// keeping runtime `require('react')` external and zero runtime dependencies.
import { build } from 'esbuild'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT_DIR = path.resolve(__dirname, '..')
export const ENTRY_FILE = path.join(ROOT_DIR, 'src', 'client', 'entry.js')
export const OUT_FILE = path.join(ROOT_DIR, 'client.js')

const REACT_VIRTUAL_PLUGIN = {
  name: 'dsh-module-loader-react',
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /^react$/ }, () => ({
      path: 'react',
      namespace: 'dsh-external-react',
    }))
    pluginBuild.onLoad({ filter: /.*/, namespace: 'dsh-external-react' }, () => ({
      contents: 'module.exports = __dshRequire("react");',
      loader: 'js',
    }))
  },
}

export async function compileClientBundle() {
  const result = await build({
    entryPoints: [ENTRY_FILE],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: '__dshStudioPlugin',
    platform: 'browser',
    target: ['es2022'],
    charset: 'utf8',
    legalComments: 'inline',
    minify: false,
    keepNames: true,
    plugins: [REACT_VIRTUAL_PLUGIN],
  })
  const output = result.outputFiles[0].text.replace(/\r\n/g, '\n').trimEnd()
  const lines = [
    '// Generated from src/client/ by scripts/build-client.mjs — edit src/client/ and run `npm run build:client`.',
    'window.__ModuleLoader__.load({',
    "  id: 'dsh-creative-studio',",
    '  factory(require) {',
    '    const __dshRequire = require',
    output,
    '    return __dshStudioPlugin.default || __dshStudioPlugin',
    '  },',
    '})',
    '',
  ]
  return lines.join('\n')
}

export async function writeClientBundle() {
  const code = await compileClientBundle()
  await fsp.writeFile(OUT_FILE, code, 'utf8')
  return { outFile: OUT_FILE, bytes: Buffer.byteLength(code, 'utf8') }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  const checkOnly = process.argv.includes('--check')
  const expected = await compileClientBundle()
  if (checkOnly) {
    const current = (await fsp.readFile(OUT_FILE, 'utf8')).replace(/\r\n/g, '\n')
    if (current !== expected) {
      console.error('client.js is out of sync with src/client/. Run `npm run build:client`.')
      process.exit(1)
    }
    console.log('client.js matches src/client/ (' + Buffer.byteLength(expected, 'utf8') + ' bytes)')
  } else {
    await fsp.writeFile(OUT_FILE, expected, 'utf8')
    console.log('Built client.js (' + Buffer.byteLength(expected, 'utf8') + ' bytes)')
  }
}
