# Workspace Rules

## Git Commit Policy

- For tasks requested by the user, once the implementation is complete, checks pass, and independent review findings have been fixed, you may create the local `git commit` directly without waiting for separate user confirmation.
- Keep commits scoped to the task changes only. Do not `git push`, amend/rewrite pushed history, or run destructive git commands unless explicitly requested.

## Visual Verification (DSH Web)

- Do **not** connect to `http://localhost:1808/` for visual verification — that port is the `dsh-mobile-plugin` remote entry (401 login gate), not the local plugin UI.
- Instead, spin up an isolated `dsh web` instance using a temporary `DSH_HOME` (never touch the user's `desktop` or `web` profiles) and link this repo into it:
  1. Create `<temp>/profiles/tela-verify/package.json` (UTF-8 **without BOM**; in PowerShell 5.1 use `[System.IO.File]::WriteAllText` with `UTF8Encoding($false)`) containing `"bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-tela"]` and `"dependencies": { "dsh-tela": "link:M:/Coding/dsh-tela" }`.
  2. Create a directory junction `<temp>/profiles/tela-verify/node_modules/dsh-tela` pointing to `M:\Coding\dsh-tela`.
  3. Set `$env:DSH_HOME = "<temp>"` (and optionally `$env:TELA_WORKBENCH_LOG = "<temp>/verify-tela.log"`), then run `dsh --profile tela-verify --host 127.0.0.1 --port <free-port> --no-open` as a background daemon and grab the printed `http://127.0.0.1:<port>/?token=...` URL.
- Use `playwright-cli` in a **single shell command** (each `run_command` call starts a fresh shell, so keep `open`, interactions, screenshots, `console`, and `close` together) to open the tokenized URL, dismiss the startup dialogs (`继续` / `关闭`), click `Tela`, capture affected desktop/narrow screenshots, and verify 0 console errors/warnings.
- Read the captured screenshots with `read_file` to inspect alignment, spacing, truncation, icons/arrows, sticky/fixed bars, and overlays before closing.
- After verification, kill the temporary `dsh web` daemon and remove any temporary `.playwright-cli/page-*.yml` snapshots left in the workspace.
