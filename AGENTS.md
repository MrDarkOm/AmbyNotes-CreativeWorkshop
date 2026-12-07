# AmbyNotes-CreativeWorkshop — agent guide

Official Creative Workshop plugin (`amby.creative`) for Amby Notes (`PLUGIN_API_VERSION = 1`).

## Architecture & boundaries

- **Public API only:** Code under `src/` may import only `@amby/plugin-api` (plus `@amby/plugin-api/testing` in tests), React (`react`, `react-dom`, `react/jsx-runtime`), third-party packages installed in the host checkout, and files inside this repo. Never import `@/...` or host singletons (`react-i18next`, `i18next`, `@tauri-apps/api/event`, `@tiptap/pm/*`) directly — enforced by ESLint and `tests/isolation-guard.test.ts`.
- **Host checkout:** Tooling, types, `node_modules`, and the `@amby/plugin-api` test runtime come from the `amby-notes` checkout named in `amby-host.json` (override locally with `AMBY_HOST_DIR=/path/to/amby-notes`, default `../amby-notes`). Do not install a separate `node_modules/` here.
- **Rust backend:** Durable workshop files (`amby-workshop.json`), SQLite index, journaled creation/recovery, and CLI/MCP tools live in `MrDarkOm/amby-notes` (`crates/amby-core/src/project/`). Keep `src/interface-label-keys.json` and `src/workshop/real-workshop.fixture.json` in sync with backend contract fixtures in `amby-notes/tests/fixtures/`.
- **Localization:** Plugin UI strings (`ru` and `en`) live in `src/locales/resources.ts` and are registered via `api.i18n.addResources` on activate.
- **IME rule:** Never compare `event.key` or `event.code` with `"Enter"` directly in `src/`; use `isEnterKey(event)` from `@amby/plugin-api`.
- **Signing key:** Never read, print, commit, or generate the official private signing key. Tests use ephemeral key pairs from the host's `scripts/module-signing-key.mjs`.

## Navigation

- Entry point and host contributions: `src/creative-module.tsx`
- Code maps: `src/MAP.md`, `src/workshop/MAP.md`, `src/pages/MAP.md`, `src/desk/MAP.md`
- Package builder & verifier: `scripts/build-package.mjs`
- Plugin metadata: `manifest.json`, `versions.json`, `amby-host.json`

## Verification

Run before finishing any change:

```bash
AMBY_HOST_DIR=../amby-notes npm run verify
```
