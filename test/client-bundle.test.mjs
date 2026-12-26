import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import vm from 'node:vm'
import { compileClientBundle, OUT_FILE } from '../scripts/build-client.mjs'

test('client.js matches freshly compiled src/client/ bundle', async () => {
  const [currentRaw, expected] = await Promise.all([
    fsp.readFile(OUT_FILE, 'utf8'),
    compileClientBundle(),
  ])
  const current = currentRaw.replace(/\r\n/g, '\n')
  assert.equal(
    current,
    expected,
    'client.js is out of sync with src/client/ — run `npm run build:client`',
  )
})

test('client.js registers with window.__ModuleLoader__.load and exposes inject + apply(ctx)', async () => {
  const code = await fsp.readFile(OUT_FILE, 'utf8')
  let registered = null
  class FakeComponent {}
  const fakeReact = {
    Component: FakeComponent,
    createElement: () => null,
    createContext: () => ({ Provider: () => null }),
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useContext: () => null,
  }
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(descriptor) {
          registered = descriptor
        },
      },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
      },
    },
    document: {
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      head: { appendChild: () => {} },
    },
    console,
    URL,
    Map,
    Set,
    RegExp,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Promise,
    Error,
  }
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  assert.ok(registered, 'window.__ModuleLoader__.load must be called')
  assert.equal(registered.id, 'dsh-tela')
  assert.equal(typeof registered.factory, 'function')

  const plugin = registered.factory((mod) => {
    assert.equal(mod, 'react', 'client bundle should only require external react')
    return fakeReact
  })
  assert.ok(plugin && typeof plugin === 'object')
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof plugin.apply, 'function')
})
