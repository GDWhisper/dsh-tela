# Workspace Rules

## Git Commit Policy

- For tasks requested by the user, once the implementation is complete, checks pass, and independent review findings have been fixed, you may create the local `git commit` directly without waiting for separate user confirmation.
- Keep commits scoped to the task changes only. Do not `git push`, amend/rewrite pushed history, or run destructive git commands unless explicitly requested.

## Product UX & Anti-Slop Engineering Rules

Follow these rules for every feature or fix in `dsh-creative-studio` so the plugin feels like a deliberate tool rather than a raw CLI wrapper:

### 1. Guided Defaults First, Freedom Second
- Never force users to assemble compatible models/encoders/VAEs/LoRAs by hand from flat, unfiltered file lists or memorized docs.
- Whenever a selector shows scanned files, **filter/rank/group** them by the active feature, model kind, and local GPU profile (recommended/matching on top with concise badges + file size; unrelated ComfyUI weights like Flux/Wan demoted to a caution group).
- Provide **one-click recommended stacks** and **non-destructive companion auto-pairing** (fill empty companion slots and align required LoRA `apply` modes like `fold` -> `branch` for INT4/NVFP4) while still allowing explicit manual overrides.
- When applying a partial stack over an existing draft, clear stale files from the previous tier/family so incompatible leftovers cannot survive silently.

### 2. Enforce Real Engine Rules in Code, Not Prose
- Upstream Tela constraints (see `sfumato-ai/tela` `docs/cli.md` and `native/presets/recipes.json`) must be enforced in backend validation AND surfaced live in the UI — never rely on a yellow warning sentence in a doc or form label alone.
- Separate **hard incompatibilities** (block save/launch: e.g., Comfy-Org NVFP4 H3-Image, NVFP4 on non-Blackwell GPUs, RelayVSR/SeedVR2 cross-family or scale mismatch, 2B/4B/8B encoder without Plato Key, `fold` LoRA on INT4/W4A8/W4A4/NVFP4) from **soft trade-offs** (allow save, show a clear warning + one-click fix when possible: e.g., mixed checkpoint/encoder tiers, missing `imgedit` Video VAE, FL2VA/Ref2VA LoRA variant mismatch).
- Never leave contradictory validation state (e.g., if a role becomes `invalid`, remove it from `confirmRequired`; don't emit noisy duplicate compatibility errors for missing/unreadable files).

### 3. Keep `index.js` and `client.js` From Growing Unmaintainable
- `index.js` and `client.js` are already large monoliths. Extract all new pure domain logic (validation, CLI arg building, GPU profiling, candidate ranking, stack recipes, prompt harnesses) into focused ES modules (like `engine-settings.js`, `llm-config.js`, `model-recipes.js`) with direct `node:test` unit tests.
- **Where new code goes** (see `docs/MODULARIZATION_PLAN.md`):
  - New backend features/domains belong in focused ES modules under `src/server/` (with HTTP handlers under `src/server/routes/`), NOT appended inline to `index.js`. Keep `index.js` limited to context wiring, route dispatch, and Cordis lifecycle.
  - Never edit root `./client.js` directly — it is generated from `src/client/` by `scripts/build-client.mjs`. Put every new modal, workflow tab, component, style, or i18n change under `src/client/` and run `npm run build:client` (verified by `test/client-bundle.test.mjs`).
  - Whenever a new runtime server JS module is added, ensure it is covered by `package.json`'s `files` array (`src/server` is already included; keep `src/client` out of the published tarball since `./client.js` is prebuilt) and wire its unit tests into `scripts.test`.
  - Keep structural refactors (moving code into modules) in separate commits from behavior changes so diffs stay auditable.
- **Split by cohesion, NEVER game line counts (Anti-Cosmetic-Shrinking Rule)**:
  - There is NO hard line-count quota that justifies degrading readability. A file should be split because it mixes distinct responsibilities or ownership boundaries — not to squeeze under an arbitrary number.
  - **Explicitly forbidden**: deleting or gutting useful comments/JSDoc, rewriting clear prose into terse cryptic fragments, collapsing multi-line formatting onto dense one-liners, abbreviating clear variable names, or shattering cohesive logic into dozens of 15-line pass-through wrapper files just to make line counts look smaller.
  - When moving code during modularization, **preserve its explanatory comments and formatting** verbatim unless the underlying behavior itself changed.
- Do not add speculative abstractions, dead modals/components, or duplicate regex rules across files without keeping them aligned and tested.

### 4. Frontend Hygiene (`client.js`)
- **Async race safety**: Every async UI fetch/suggestion must track a monotonic request sequence ref and unmount ref, and must invalidate in-flight requests whenever the user switches page, version, kind, stack, or clears the triggering field.
- **No visual noise**: Never stack two redundant banners saying essentially the same thing; prefer a compact pill, badge, or inline action button over multi-paragraph instructions.
- **Windows & responsive basics**: Match `<select>` values case-insensitively against candidate paths (returning the candidate's exact `row.path` so React displays the selection on Windows). Every new grid/card must collapse cleanly at narrow widths (`<= 680px` / `<= 540px`).
- **Bilingual parity (ZH + EN)**: Every user-visible string — including `<optgroup label>`, option badges, dynamic notices, and error messages — must render cleanly in English mode (`EN_DICT` / `DYNAMIC_RULES` or explicit `uiLang === 'en'` text) with locale-appropriate separators (`、` in ZH, `, ` in EN). Verify English mode visually when touching UI.

### 5. Host Telemetry & Process Hygiene (`index.js`)
- Deduplicate concurrent external probes (`nvidia-smi.exe`, directory scans) and never unconditionally retry a failed binary spawn on `ENOENT` or timeout.
- Prefer `nvidia-smi` `compute_cap` over GPU name regexes; when falling back to GPU name, check explicit architecture markers (`Ada`, `Ampere`, `Turing`) before Blackwell so workstation cards like `NVIDIA RTX 5000 Ada Generation` are never misclassified as RTX 50xx.

## Visual Verification (DSH Web)

- Do **not** connect to `http://localhost:1808/` for visual verification — that port is the `dsh-mobile-plugin` remote entry (401 login gate), not the local plugin UI.
- Instead, spin up an isolated `dsh web` instance using a temporary `DSH_HOME` (never touch the user's `desktop` or `web` profiles) and link this repo into it:
  1. Create `<temp>/profiles/studio-verify/package.json` (UTF-8 **without BOM**; in PowerShell 5.1 use `[System.IO.File]::WriteAllText` with `UTF8Encoding($false)`) using the current DSH profile schema: `{"name":"dsh-profile-studio-verify","private":true,"dependencies":{"dsh-creative-studio":"link:M:/Coding/dsh-creative-studio"},"dsh":{"profile":{"bundles":["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app","dsh-creative-studio"]}}}`.
  2. Create a directory junction `<temp>/profiles/studio-verify/node_modules/dsh-creative-studio` pointing to `M:\Coding\dsh-creative-studio`.
  3. Set `$env:DSH_HOME = "<temp>"` **and isolate workbench data files** because `applyProfileDirs()` prefers the detected `tela` install directory over `DSH_HOME`: set `$env:STUDIO_WORKBENCH_INSPIRATION = "<temp>/inspiration.json"`, `$env:STUDIO_WORKBENCH_INDEX = "<temp>/library.json"`, `$env:STUDIO_WORKBENCH_HISTORY = "<temp>/history.json"`, `$env:STUDIO_WORKBENCH_INPUT = "<temp>/input"` (and optionally `$env:STUDIO_WORKBENCH_LOG = "<temp>/verify-studio.log"`). Then run `dsh --profile studio-verify --host 127.0.0.1 --port <free-port> --no-open` as a background daemon and grab the printed `http://127.0.0.1:<port>/?token=...` URL. **Record the port and the real `node.exe` PID when starting** (`Start-Process ... -PassThru` gives the PID; for a background job/tool shell look it up via `Get-CimInstance Win32_Process`).
- Use `playwright-cli` in a **single shell command** (each `run_command` call starts a fresh shell, so keep `open`, interactions, screenshots, `console`, and `close` together) to open the tokenized URL, dismiss the startup dialogs (`继续` / `关闭`), click `创作台` (or `Creative Studio`), capture affected desktop/narrow screenshots, and verify 0 console errors/warnings.
- Read the captured screenshots with `read_file` to inspect alignment, spacing, truncation, icons/arrows, sticky/fixed bars, and overlays before closing.
- After verification, kill the temporary `dsh web` daemon **by PID process tree and prove the port is free**: `taskkill /PID <pid> /T /F`, then poll `Get-NetTCPConnection -State Listen -LocalPort <port>` until it has no owner, then remove the temporary `<temp>` DSH_HOME and any temporary `.playwright-cli/page-*.yml` snapshots left in the workspace. Stopping the background shell/job is NOT enough — on Windows the `node.exe` child survives as an orphan that keeps burning CPU. If the PID was lost, find the leftover by its `--profile studio-verify` command line (`Get-CimInstance Win32_Process`) and kill that tree before starting another instance.
