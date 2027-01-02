import vm from 'node:vm'
import path from 'node:path'
import { build } from 'esbuild'

let cachedCode = null

/**
 * Evaluate the real src/client/i18n/runtime.js in a fresh isolated VM sandbox
 * (React stubbed; localStorage seeded with a language) so tests assert the exact
 * production translateString / dynamic rules / phrase fallback behavior.
 */
export async function loadRuntimeInLang(initialLang = 'en') {
  if (!cachedCode) {
    const root = path.resolve(import.meta.dirname, '..', '..')
    const result = await build({
      stdin: {
        contents: "export * from './src/client/i18n/runtime.js'",
        resolveDir: root,
        loader: 'js',
      },
      bundle: true,
      format: 'cjs',
      platform: 'node',
      write: false,
      plugins: [{
        name: 'react-test-stub',
        setup(b) {
          b.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'react-stub' }))
          b.onLoad({ filter: /.*/, namespace: 'react-stub' }, () => ({
            loader: 'js',
            contents: 'const React = { createElement: (...args) => ({ args }) }; module.exports = React; module.exports.default = React;',
          }))
        },
      }],
    })
    cachedCode = result.outputFiles[0].text
  }
  const storage = new Map()
  if (initialLang) storage.set('studio-workbench.lang.v1', initialLang)
  const moduleObj = { exports: {} }
  const sandbox = {
    module: moduleObj,
    exports: moduleObj.exports,
    require: (id) => {
      throw new Error('unexpected external require in i18n bundle: ' + id)
    },
    window: {
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => { storage.set(k, String(v)) },
        removeItem: (k) => { storage.delete(k) },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1400,
    },
    document: {
      documentElement: { dataset: {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)) },
      removeItem: (k) => { storage.delete(k) },
    },
    navigator: { language: initialLang === 'en' ? 'en-US' : 'zh-CN' },
    console, URL, Map, Set, WeakMap, RegExp, Date, Math, JSON, Object, Array, String, Number, Boolean, Promise, Error,
    setTimeout, clearTimeout, setInterval, clearInterval,
  }
  vm.runInNewContext(cachedCode, sandbox, { filename: 'i18n-runtime-bundle.cjs' })
  const api = moduleObj.exports
  if (initialLang && typeof api.setUiLang === 'function') api.setUiLang(initialLang)
  return api
}
