# Changelog

## 0.1.10

- Requires Amby 0.1.10-beta.2 or newer, so the 0.1.10 betas can install it.
- Build and ship layered Tailwind utilities with the shared Amby theme in package and development builds.

- Initial standalone repository and signed `.amby-pkg` release on `@amby/plugin-api` (`apiVersion: 1`).
- Moved all Workshop-only CSS rules (`.amby-creative-gallery-*`, `.amby-desk-packed`, `.ProseMirror .amby-entity-name`, and `[data-dossier-frame]`/`[data-dossier-sections]` layout rules) out of the Amby host stylesheet into `src/styles.css`.
- Included `styles.css` in the signed `.amby-pkg` package (checksummed and signed via `manifest.style = "styles.css"`), injected by the host on activation and removed on deactivation/removal.
