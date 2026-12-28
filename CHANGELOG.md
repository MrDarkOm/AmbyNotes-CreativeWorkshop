# Changelog

## 0.0.2

- Requires Amby 0.1.11, its beta and Dev builds included. Amby 0.1.10 keeps 0.0.1.
- A story that lost `amby-story.json` can be checked and restored from the warnings of the Workshop panel.
- In the compact density the rows of the Workshop panel that fold or choose a story are no longer taller than in the comfortable one.
- A universe appears in the list as soon as it is made.

## 0.0.1

- Plugin versions restart at 0.0.1 so they are not confused with Amby app versions. Remove 0.1.10 and install this version.
- Requires Amby 0.1.10-beta.4 or newer (host `PanelHeader` and `PanelSearch`).
- One dock button opens the Workshop panel; it carries the Feather icon. The separate Feather action button, the placement setting and the file-panel view are removed.
- The Workshop panel has the standard header: title, search across Workshop lists, and the create, open and settings buttons.

## 0.1.10 (withdrawn)

- Requires Amby 0.1.10-beta.2 or newer, so the 0.1.10 betas can install it.
- Build and ship layered Tailwind utilities with the shared Amby theme in package and development builds.

- Initial standalone repository and signed `.amby-pkg` release on `@amby/plugin-api` (`apiVersion: 1`).
- Moved all Workshop-only CSS rules (`.amby-creative-gallery-*`, `.amby-desk-packed`, `.ProseMirror .amby-entity-name`, and `[data-dossier-frame]`/`[data-dossier-sections]` layout rules) out of the Amby host stylesheet into `src/styles.css`.
- Included `styles.css` in the signed `.amby-pkg` package (checksummed and signed via `manifest.style = "styles.css"`), injected by the host on activation and removed on deactivation/removal.
