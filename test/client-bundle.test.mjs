import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import vm from 'node:vm'
import { compileClientBundle, OUT_FILE } from '../scripts/build-client.mjs'

function createClientSandbox({ initialLang = null } = {}) {
  let registered = null
  const storage = new Map()
  if (initialLang) storage.set('studio-workbench.lang.v1', initialLang)
  const appendedStyles = []
  class FakeComponent {
    constructor(props) { this.props = props; this.state = {} }
  }
  const fakeReact = {
    Component: FakeComponent,
    createElement(type, props, ...children) {
      return { type, props: props || {}, children }
    },
    createContext(defaultValue) {
      const ctxObj = { _currentValue: defaultValue }
      ctxObj.Provider = ({ value, children }) => ({ type: 'Provider', value, children })
      return ctxObj
    },
    useState(init) {
      const val = typeof init === 'function' ? init() : init
      return [val, () => {}]
    },
    useEffect() {},
    useLayoutEffect() {},
    useRef(init) { return { current: init } },
    useMemo(fn) { return fn() },
    useCallback(fn) { return fn },
    useContext(ctxObj) { return ctxObj ? ctxObj._currentValue : null },
  }
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(descriptor) { registered = descriptor },
      },
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => { storage.set(k, String(v)) },
        removeItem: (k) => { storage.delete(k) },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1400,
      innerHeight: 920,
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    },
    document: {
      getElementById: (id) => appendedStyles.find((s) => s.id === id) || null,
      createElement: () => ({ id: '', textContent: '' }),
      head: { appendChild: (el) => { appendedStyles.push(el) } },
      activeElement: null,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    navigator: { clipboard: {} },
    console, URL, Map, Set, RegExp, Date, Math, JSON, Object, Array, String, Number, Boolean, Promise, Error,
    setTimeout, clearTimeout, setInterval, clearInterval,
  }
  return {
    sandbox,
    fakeReact,
    appendedStyles,
    getRegistered: () => registered,
  }
}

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

test('client.js registers with ModuleLoader, runs apply(ctx), renders Panel & slots, and disposes cleanly', async () => {
  const code = await fsp.readFile(OUT_FILE, 'utf8')
  const { sandbox, fakeReact, appendedStyles, getRegistered } = createClientSandbox()
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  const registered = getRegistered()
  assert.ok(registered, 'window.__ModuleLoader__.load must be called')
  assert.equal(registered.id, 'dsh-creative-studio')
  assert.equal(typeof registered.factory, 'function')

  const plugin = registered.factory((mod) => {
    assert.equal(mod, 'react', 'client bundle should only require external react')
    return fakeReact
  })
  assert.ok(plugin && typeof plugin === 'object')
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof plugin.apply, 'function')

  const registeredSlots = []
  const registeredRightTabs = []
  const effectCleanups = []
  let disposedCount = 0
  const fakeCtx = {
    sidebarRightTabs: {
      register(def) {
        registeredRightTabs.push(def)
        return () => { disposedCount += 1 }
      },
    },
    sidebarRight: { openTab() {} },
    get(key) { return this[key] },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') effectCleanups.push(cleanup)
    },
    slots: {
      inject(_name, factory) {
        return factory()
      },
      register(meta, component) {
        registeredSlots.push({ meta, component })
        return () => { disposedCount += 1 }
      },
    },
  }

  plugin.apply(fakeCtx)
  assert.equal(appendedStyles.length, 1, 'ensureStyles should inject one stylesheet')
  assert.equal(registeredRightTabs.length, 1, 'should register sidebar right tab definition')
  assert.equal(registeredRightTabs[0].title(), '创作台')
  assert.equal(registeredSlots.length, 10, 'should register all 10 DSH UI slots')

  // Render every registered slot component (including Panel inside PanelSafe) to catch mount-time ReferenceErrors
  const mainSlot = registeredSlots.find((s) => s.meta.name === 'main')
  assert.ok(mainSlot, 'main slot must be registered')
  const panelSafeTree = mainSlot.component({})
  const panelEl = panelSafeTree.children[0]
  assert.equal(typeof panelEl.type, 'function', 'PanelSafe must wrap Panel component')
  const panelRendered = panelEl.type({})
  assert.ok(panelRendered, 'Panel() initial render must succeed without throwing')

  const sidebarIconSlot = registeredSlots.find((s) => s.meta.name === 'sidebar.panellist')
  assert.ok(sidebarIconSlot && sidebarIconSlot.component({ size: 16, active: false }), 'TelaSidebarIcon must render')
  const sidebarTrailingSlot = registeredSlots.find((s) => s.meta.name === 'sidebar.panellist.trailing')
  assert.ok(sidebarTrailingSlot, 'TelaSidebarTrailing slot must be registered')
  assert.equal(sidebarTrailingSlot.component({ wide: true, active: false }), null, 'idle trailing renders nothing')
  const rightTitleSlot = registeredSlots.find((s) => s.meta.name === 'sidebar.right.pane.tab.title')
  assert.ok(rightTitleSlot && rightTitleSlot.component({}), 'TelaRightTabTitle must render')
  const toastSlot = registeredSlots.find((s) => s.meta.name === 'shell.overlay')
  assert.ok(toastSlot, 'TelaGlobalToast slot must be registered')
  assert.equal(toastSlot.component({}), null, 'idle global toast renders nothing')

  const openBtnSlot = registeredSlots.find((s) => s.meta.name === 'conversation.session.header.utilities')
  assert.ok(openBtnSlot && openBtnSlot.component({}), 'OpenInSidebar must render')
  const bundleCfgSlot = registeredSlots.find((s) => s.meta.name === 'plugins.bundle.config')
  assert.ok(bundleCfgSlot && bundleCfgSlot.component({}), 'PluginBundleConfig must render')
  const toolViewSlot = registeredSlots.find((s) => s.meta.name === 'tool.call.toolview')
  assert.ok(toolViewSlot && toolViewSlot.component({ call: { name: 'studio_generate_image', status: 'completed', result: '{}' } }), 'TelaImageToolView must render')

  // Run all effect disposers cleanly
  for (const cleanup of effectCleanups) cleanup()
  assert.equal(disposedCount, 11, 'all 11 registered disposers (1 right tab + 10 slots) should run')
})

test('client.js respects saved English language preference via live i18n binding', async () => {
  const code = await fsp.readFile(OUT_FILE, 'utf8')
  const { sandbox, fakeReact, getRegistered } = createClientSandbox({ initialLang: 'en' })
  vm.runInNewContext(code, sandbox, { filename: 'client.js' })
  const plugin = getRegistered().factory(() => fakeReact)
  let tabDef = null
  plugin.apply({
    sidebarRightTabs: { register(def) { tabDef = def; return () => {} } },
    get(key) { return this[key] },
    effect(fn) { fn() },
    slots: { inject: (_n, f) => f(), register: () => () => {} },
  })
  assert.ok(tabDef)
  assert.equal(tabDef.title(), 'Creative Studio')
  assert.match(tabDef.guide[0].description(), /Install and configure the engine/)
})
