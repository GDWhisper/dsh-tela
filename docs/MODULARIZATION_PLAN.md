# Modularization Plan (`index.js` & `client.js`)

**Status: Phases 0–4 Completed.** This plan broke down the two monoliths in `dsh-creative-studio` ([index.js](../index.js), reduced from 10,528 to 270 lines; and [client.js](../client.js), now built from 26 cohesive ES modules under `src/client/`) into responsibility-scoped modules **without changing runtime contracts or breaking DSH plugin loading**.

> **Principle**: Split by domain boundary and ownership, never to chase an arbitrary line-count number. Do not delete useful comments, compress formatting, or wrap trivial helpers just to make a file look shorter.

---

## Current Structural Map

### Backend (`index.js`, 10,528 lines, Node ESM)
Already extracted pure modules (healthy, 320–686 lines each): `llm-config.js`, `remake-harness.js`, `longfilm-harness.js`, `engine-settings.js`, `model-recipes.js`.

Remaining responsibilities packed inside `index.js`:
1. **Runtime paths, config store, migration & locking** (`L80–L275`, `L3110–L3180`, `L4871–L5487`)
2. **System telemetry, SSE live state & idle lifecycle** (`L277–L451`)
3. **Engine process supervisor, preset writer, latent/DWD spec & job queue** (`L452–L1402`)
4. **Image generation/edit execution & media output indexing** (`L1403–L1911`)
5. **Super-resolution (RelayVSR / SeedVR2) queue & orphan recovery** (`L1912–L2541`)
6. **Long-film runner, media probing (ffprobe/ffmpeg) & reference-tag mapping** (`L2542–L3109`, `L4339–L4614`)
7. **LLM host bridge & prompt profile / system-prompt builders** (`L3384–L4338`)
8. **Model config validation, safetensors inspection, candidate scan & CRUD** (`L5488–L6570`) + legacy preset helpers (`L4623–L4860`)
9. **Installers (tela GitHub release / chunked curl / ffmpeg) & Windows folder picker** (`L6571–L7336`)
10. **HTTP router (`handle()`, 72 routes + range streaming)** (`L7337–L9706`)
11. **DSH chat image tools (`studio_generate_image` / `studio_edit_image`) & plugin `apply()`** (`L9707–L10528`)

### Frontend (`client.js`, 18,149 lines, `window.__ModuleLoader__.load`)
DSH loads `./client` directly as a single browser script calling `window.__ModuleLoader__.load({ id: 'dsh-creative-studio', factory(require) { ... } })`.

Remaining responsibilities packed inside `client.js`:
1. **i18n (`EN_DICT`, `DYNAMIC_RULES`, `h()` translation wrapper)** (`L1–L1375`)
2. **Constants, API client & formatting helpers** (`L1376–L1901`)
3. **Inline stylesheet (`STYLE_ID`)** (`L1902–L2597`)
4. **Shared media primitives & `MaskEditorModal`** (`L2598–L4184`)
5. **Prompt profile & image template modals** (`L4185–L5117`)
6. **In-app docs (`GuideDoc`, `ModelDownloadDoc`, `ThanksDoc`) & `Lightbox`** (`L5118–L5698`)
7. **Engine & model configuration UI** (`L5699–L9295`, including ~465 lines of dead `ModelEditorModal`)
8. **`JobRow` & DSH slot entry wrappers** (`L9296–L9475`)
9. **`Panel()` shared state/handlers (`L9476–L13193`) + 8 workflow tabs (`L13194–L17862`)**
10. **Chat tool views (`TelaImageToolView`) & `apply(ctx)` slot registration** (`L17863–L18149`)

---

## Target Directory Layout

Package exports remain completely unchanged (`"./" -> ./index.js`, `"./client" -> ./client.js`). Server modules live under `src/server/` (shipped via `"src/server"` in `package.json` `files`), while frontend source modules live under `src/client/` and compile into root `./client.js` via `npm run build:client` (keeping raw `src/client/` out of the published tarball).

```text
src/
  server/
    context.js          # Shared mutable runtime state container & dependency wiring (no circular imports)
    config-store.js     # Config file I/O, mutation lock, schema v2 migration
    telemetry.js        # sampleSystem (nvidia-smi), SSE clients, idle timer
    media-ffmpeg.js     # ffprobe/ffmpeg frame extraction, concat, range streaming, reference map
    installer.js        # tela/ffmpeg chunked downloader, release check, Windows folder picker
    model-config.js     # safetensors inspection, candidate scanning, validateVersion, version CRUD
    prompt-profiles.js  # Prompt profile store + official H3 / image / redraw / edit system prompts
    llm-bridge.js       # DSH host LLM adapter, pi-ai inspection, long-video LLM calls
    engine.js           # tela serve supervisor, runtime preset writer, video/image job execution
    upscale.js          # RelayVSR / SeedVR2 queue, state persistence, orphan recovery
    longfilm.js         # Long-film execution runner
    image-tools.js      # DSH chat tools (studio_generate_image, studio_edit_image) registration
    routes/             # Feature-scoped HTTP route handlers dispatched from index.js
      engine-routes.js
      model-routes.js
      media-routes.js
      llm-routes.js
      installer-routes.js
      workflow-routes.js
  client/               # Built into root ./client.js (single DSH ModuleLoader file)
    entry.js            # window.__ModuleLoader__.load wrapper & ctx.slots registration
    i18n/               # en-dict.js, dynamic-rules.js, runtime.js (h, useUiLang)
    styles/             # Split CSS fragments injected under STYLE_ID
    api.js              # API client & shared constants/formatters
    components/         # Media slots, MaskEditorModal, Lightbox, ConfirmDialog, Docs
    modals/             # ModelConfigHomeModal, ModelConfigModal, PromptManagerModal, LLM modal
    tabs/               # One file per workflow tab (fl, ref, longfilm, image, remake, scene, upscale, library)
    tool-views/         # TelaImageToolView
scripts/
  build-client.mjs      # Thin bundler emitting ./client.js in exact DSH ModuleLoader format
```

---

## Phased Execution Plan (Low-Risk, One PR/Commit per Phase)

Every phase must keep `npm test`, `node --check`, and an isolated `dsh web` smoke check green before moving to the next phase.

### Phase 0 — Zero-Risk Dead Code Cleanup (Immediate Quick Win)
- Audit and remove confirmed dead code only (e.g., unused `ModelEditorModal` in `client.js`, verify whether legacy `/preset-config` and `/preset-save` still have any callers in `client.js` or external scripts before touching them).
- **Risk**: Minimal. **Payoff**: Removes ~460+ lines of confusing duplicate modal code that future agents might mistakenly edit instead of `ModelConfigModal`.

### Phase 1 — Backend Leaf Modules in `src/server/` (No Build Step Needed)
Extract self-contained leaf domains from `index.js` first (fewest shared globals, highest testability):
1. `src/server/installer.js` (Windows folder picker, chunked curl downloader, `installFfmpeg`, `installTela`, semver helpers) — ~760 lines.
2. `src/server/media-ffmpeg.js` (`probeClip`, `extractFrames`, `extractLastFrameFile`, `concatVideos`, `buildReferenceMap`, `validatePromptReferenceTags`, `streamFileWithRange`) — ~850 lines.
3. `src/server/prompt-profiles.js` (prompt profile CRUD + all H3 / H3-Image system prompt builders) — ~550 lines.
4. `src/server/llm-bridge.js` (DSH LLM selection/streaming, pi-ai host inspection, long-video LLM calls) — ~700 lines.
- Add `"src"` to `package.json` `files`.
- Add focused `node:test` suites for pure helpers exposed by these modules.

### Phase 2 — Backend Stateful Domains & Thin Router
Introduce a single explicit runtime context object (`createServerContext()`) passed via dependency injection instead of module-level singletons, eliminating circular imports:
1. `src/server/config-store.js` + `src/server/model-config.js` (~1,700 lines): config I/O, lock, v2 migration, safetensors inspection, candidate scanning, `validateVersion`, CRUD.
2. `src/server/engine.js` + `src/server/upscale.js` + `src/server/longfilm.js` (~2,200 lines): `tela serve` lifecycle, job queue, image execution, upscale queue & recovery, long-film runner.
3. `src/server/image-tools.js` (~680 lines): DSH `studio_generate_image` / `studio_edit_image` tools.
4. `src/server/routes/*.js` (~2,300 lines): split the 72-route `if/else` chain in `handle()` by feature area.
- End state: `index.js` becomes a ~150–300 line entry point wiring context, routes, and `export function apply(ctx)`.

### Phase 3 — Frontend Build Pipeline (`src/client/` -> `client.js`)
Because `client.js` is loaded directly by DSH's `window.__ModuleLoader__` (zero runtime module resolution in browser), splitting it cleanly requires a deterministic build step:
- **Choice to align before starting Phase 3**:
  - **Option A (Recommended)**: Add `esbuild` as a `devDependency` + `scripts/build-client.mjs` (`npm run build:client`) that bundles `src/client/entry.js` into root `./client.js` wrapped in `window.__ModuleLoader__.load({ id: 'dsh-creative-studio', factory(require) { ... } })`, preserving `require('react')` as external. Commit built `./client.js` (or generate on `prepack`) so `link:` / npm install in DSH works with zero runtime dependencies.
  - **Option B (Zero-dependency fallback)**: A ~60-line Node concat/IIFE assembler script in `scripts/build-client.mjs` if adding `devDependencies` is undesirable. (Trades away ESM import/export checking and IDE go-to-definition, so Option A is strongly preferred.)
- Add a CI/test check (`test/client-bundle.test.mjs`) that verifies `client.js` is up-to-date with `src/client/` and passes `node --check`.

### Phase 4 — Incremental Frontend Extraction
Once the build pipeline emits a byte-compatible `client.js`, extract in this order (visual verification via isolated `dsh web` + `playwright-cli` after each PR):
1. `src/client/i18n/` (`EN_DICT`, `DYNAMIC_RULES`, `h()` wrapper) & `src/client/styles/` (CSS rules) — immediately removes ~2,100 lines of static tables from UI code.
2. Standalone modals (`MaskEditorModal`, `PromptManagerModal`, `ImagePromptTemplateModal`, `ModelConfigModal`, `ModelConfigHomeModal`, `Docs`) — removes ~6,000 lines.
3. Workflow tabs out of `Panel()` (`UpscaleTab`, `ImageTab`, `RemakeTab`, `SceneTab`, `VideoTabs`, `LongFilmTab`, `LibraryTab`) — shrinks `Panel()` from ~8,400 lines to a clean shell + shared state hooks.

---

## Guardrails During Refactoring
- **Pure move first, behavior change second**: Never mix structural file splits with functional/UX changes in the same commit; diffs become unreviewable.
- **Keep comments and rationale intact**: Move existing explanatory comments with the code they explain. Never strip comments, shorten identifiers, or cram statements onto one line to hit a smaller line count.
- **Mandatory verification per phase**: `npm test`, `node --check`, independent diff review (`acp_delegate`), and isolated `dsh web` + `playwright-cli` check whenever UI or HTTP response shapes are touched.
