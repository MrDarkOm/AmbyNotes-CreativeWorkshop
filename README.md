# Amby Notes — Creative Workshop (`amby.creative`)

Official Creative Workshop plugin for [Amby Notes](https://github.com/MrDarkOm/amby-notes): novel and story writing workspace with manuscript hierarchy, character/location/universe dossiers, plot anchors and arcs, and a customizable story desk.

This repository holds the plugin UI, styles (`src/styles.css`, packaged as `styles.css`), translations (`ru`, `en`), tests, and `.amby-pkg` package build. The build compiles Workshop Tailwind utilities using the shared Amby preset, then appends the custom stylesheet. Durable vault format logic (`amby-workshop.json`, SQLite index, journaled creation/recovery, CLI/MCP tools) lives in `amby-notes` (`crates/amby-core/src/project/`).

## Host dependency (`@amby/plugin-api`)

Instead of publishing `@amby/plugin-api` to npm, this repository builds and tests against a pinned checkout of `MrDarkOm/amby-notes` recorded in [`amby-host.json`](amby-host.json). Types, the `@amby/plugin-api` test runtime, Vite/Vitest/ESLint/TypeScript tooling, and `node_modules` all come from that host checkout (no `npm install` is required inside this repo).

## Local development

1. Check out `MrDarkOm/amby-notes` next to this repo (`../amby-notes`) and run `npm ci` there.
   To point at a different checkout or worktree, set `AMBY_HOST_DIR`:

   ```bash
   export AMBY_HOST_DIR=/path/to/amby-notes
   ```

2. Run checks in this repository:

   ```bash
   npm run typecheck      # TypeScript strict check
   npm run lint           # ESLint (--max-warnings 0)
   npm run format:check   # Prettier check
   npm run test           # Vitest unit, component, isolation, and package-build tests
   npm run build:unsigned # Production Vite bundle + unsigned check artifact
   npm run verify         # All of the above
   ```

3. Run the plugin live inside Amby Notes dev mode (`npm run dev` / `npm run tauri dev` in `amby-notes`):
   Amby Notes automatically loads `../AmbyNotes-CreativeWorkshop` in dev mode (or set `AMBY_CREATIVE_DIR=/path/to/AmbyNotes-CreativeWorkshop`).

4. Build a locally signed official package (macOS, requires the official key in macOS Keychain under service `amby-module-signing`, account `amby-official-2026-11`):

   ```bash
   npm run build
   node scripts/build-package.mjs --verify dist/amby.creative-<version>.amby-pkg
   ```

## Releases

Plugin versions are independent of the Amby Notes app version and follow strict SemVer (`X.Y.Z`, no `v` prefix on Git tags).

### One-time repository setup (owner)

Add the repository Actions secret **`AMBY_MODULE_SIGNING_KEY`** in GitHub (`Settings → Secrets and variables → Actions`) containing the official Ed25519 PKCS8 hex private key (`amby-official-2026-11`, matching `OFFICIAL_ED25519_PUBLIC_KEY_HEX` in `amby-notes`). Never commit or print this key; the release workflow refuses to publish an unsigned package.

### Publishing a new release

1. Update `version` (and `minAppVersion` if required) in `manifest.json` and `package.json`, and add `"<version>": "<minAppVersion>"` to `versions.json`.
2. Ensure `amby-host.json` points to a released tag or branch of `MrDarkOm/amby-notes` that matches `minAppVersion`.
3. Run `npm run verify` and commit on `main`.
4. Tag the commit with the exact SemVer version (no `v` prefix) and push:

   ```bash
   git tag 0.1.10
   git push origin main 0.1.10
   ```

The `Release` workflow verifies the tag against `manifest.json` / `versions.json`, runs `npm run verify`, builds and signs `dist/amby.creative-<version>.amby-pkg` using `AMBY_MODULE_SIGNING_KEY`, verifies the Ed25519 signature against the host's trusted public key, and creates the GitHub Release with the signed asset.

## License

GNU Affero General Public License v3.0 only (`AGPL-3.0-only`). See [LICENSE](LICENSE).
