import { Buffer } from "node:buffer"
import console from "node:console"
import crypto from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { pathToFileURL } from "node:url"

import {
  PLUGIN_ROOT,
  createHostNodeModulesPlugin,
  hostImport,
  resolveHostDir,
} from "./resolve-host.mjs"

const SRC_ROOT = path.join(PLUGIN_ROOT, "src")
const CREATIVE_ENTRY = path.join(SRC_ROOT, "creative-module.tsx")
const CREATIVE_STYLES = path.join(SRC_ROOT, "styles.css")
const MANIFEST_FILE = path.join(PLUGIN_ROOT, "manifest.json")
const VERSIONS_FILE = path.join(PLUGIN_ROOT, "versions.json")
const PACKAGE_JSON_FILE = path.join(PLUGIN_ROOT, "package.json")

const TRUSTED_PUBLIC_KEY_PLACEHOLDER = "0".repeat(64)
const STRICT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

export const PLUGIN_API_VERSION = 1

export function readRepoManifest() {
  return JSON.parse(readFileSync(MANIFEST_FILE, "utf8"))
}

export function readVersionsMap() {
  return JSON.parse(readFileSync(VERSIONS_FILE, "utf8"))
}

export function readPackageJson() {
  return JSON.parse(readFileSync(PACKAGE_JSON_FILE, "utf8"))
}

export function validateRepoMetadata({
  manifest = readRepoManifest(),
  versions = readVersionsMap(),
  pkg = readPackageJson(),
  expectedTag,
} = {}) {
  if (manifest.id !== "amby.creative") {
    throw new Error(`manifest.json id must be "amby.creative", got ${JSON.stringify(manifest.id)}`)
  }
  if (typeof manifest.version !== "string" || !STRICT_SEMVER_RE.test(manifest.version)) {
    throw new Error(
      `manifest.json version must be strict SemVer (X.Y.Z), got ${JSON.stringify(manifest.version)}`,
    )
  }
  if (
    typeof manifest.minAppVersion !== "string" ||
    !STRICT_SEMVER_RE.test(manifest.minAppVersion)
  ) {
    throw new Error(
      `manifest.json minAppVersion must be strict SemVer, got ${JSON.stringify(manifest.minAppVersion)}`,
    )
  }
  if (
    manifest.maxAppVersion !== undefined &&
    (typeof manifest.maxAppVersion !== "string" || !STRICT_SEMVER_RE.test(manifest.maxAppVersion))
  ) {
    throw new Error(
      `manifest.json maxAppVersion must be strict SemVer when set, got ${JSON.stringify(manifest.maxAppVersion)}`,
    )
  }
  if (manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(
      `manifest.json apiVersion must be ${PLUGIN_API_VERSION}, got ${JSON.stringify(manifest.apiVersion)}`,
    )
  }
  if (pkg.version !== manifest.version) {
    throw new Error(
      `package.json version (${pkg.version}) does not match manifest.json version (${manifest.version})`,
    )
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    throw new Error(
      `versions.json["${manifest.version}"] (${versions[manifest.version]}) must equal manifest.json minAppVersion (${manifest.minAppVersion})`,
    )
  }
  if (expectedTag !== undefined && expectedTag !== manifest.version) {
    throw new Error(
      `Release tag "${expectedTag}" must equal manifest.json version "${manifest.version}" (strict SemVer, no "v" prefix)`,
    )
  }
  return { manifest, versions, pkg }
}

export function rustTrustedPublicKeyHex(hostDir = resolveHostDir()) {
  const rustFile = path.join(hostDir, "src-tauri/src/package_manager/verification.rs")
  const source = readFileSync(rustFile, "utf8")
  const match = /pub const OFFICIAL_ED25519_PUBLIC_KEY_HEX: &str =\s*"([0-9a-f]{64})"/.exec(source)
  if (!match) throw new Error(`Cannot read the trusted public key from ${rustFile}`)
  return match[1]
}

export async function loadHostSigningModule(hostDir = resolveHostDir()) {
  const signingFile = path.join(hostDir, "scripts/module-signing-key.mjs")
  return import(pathToFileURL(signingFile).href)
}

export function sha256Hex(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex")
}

export function canonicalManifestBytes(manifest) {
  const sortedChecksums = {}
  for (const k of Object.keys(manifest.checksums || {}).sort()) {
    sortedChecksums[k] = manifest.checksums[k]
  }

  const payload = {}
  if (manifest.apiVersion !== undefined) {
    payload.apiVersion = manifest.apiVersion
  }
  payload.checksums = sortedChecksums
  payload.entry = manifest.entry
  payload.formatVersion = manifest.formatVersion
  payload.id = manifest.id
  payload.kind = manifest.kind
  if (manifest.maxAppVersion !== undefined) {
    payload.maxAppVersion = manifest.maxAppVersion
  }
  payload.minAppVersion = manifest.minAppVersion
  payload.name = manifest.name
  payload.permissions = manifest.permissions
  payload.publisher = manifest.publisher
  if (manifest.style !== undefined) {
    payload.style = manifest.style
  }
  payload.version = manifest.version

  return Buffer.from(JSON.stringify(payload), "utf8")
}

export async function signManifest(unsignedManifest, signingKeyHex, keyId) {
  const bytes = canonicalManifestBytes(unsignedManifest)
  const privBytes = Uint8Array.from(Buffer.from(signingKeyHex, "hex"))
  const key = await crypto.subtle.importKey("pkcs8", privBytes, { name: "Ed25519" }, false, [
    "sign",
  ])
  const sigBuffer = await crypto.subtle.sign("Ed25519", key, bytes)
  const sigHex = Buffer.from(sigBuffer).toString("hex")

  return {
    ...unsignedManifest,
    signature: {
      keyId,
      sig: `ed25519:${sigHex}`,
    },
  }
}

export async function verifyManifestSignature(signedManifest, expectedPublicKeyHex, expectedKeyId) {
  if (!signedManifest?.signature) return false
  if (expectedKeyId && signedManifest.signature.keyId !== expectedKeyId) return false
  if (
    !expectedPublicKeyHex ||
    expectedPublicKeyHex === TRUSTED_PUBLIC_KEY_PLACEHOLDER ||
    !/^[0-9a-f]{64}$/i.test(expectedPublicKeyHex)
  ) {
    return false
  }
  const sig = signedManifest.signature.sig
  if (typeof sig !== "string" || !sig.startsWith("ed25519:")) return false
  const sigHex = sig.slice("ed25519:".length)
  if (!/^[0-9a-f]{128}$/i.test(sigHex)) return false

  const bytes = canonicalManifestBytes(signedManifest)
  const pubBytes = Uint8Array.from(Buffer.from(expectedPublicKeyHex, "hex"))
  const sigBytes = Uint8Array.from(Buffer.from(sigHex, "hex"))
  const key = await crypto.subtle.importKey("raw", pubBytes, { name: "Ed25519" }, false, ["verify"])
  return crypto.subtle.verify("Ed25519", key, sigBytes, bytes)
}

/** Reads the exact list of host shared-module keys from `<host>/src/lib/modules/host/shared-modules.ts`. */
export async function loadSharedModuleIds(hostDir = resolveHostDir()) {
  const { default: ts } = await hostImport("typescript", hostDir)
  const sharedModulesFile = path.join(hostDir, "src/lib/modules/host/shared-modules.ts")
  const source = readFileSync(sharedModulesFile, "utf8")
  const sf = ts.createSourceFile(sharedModulesFile, source, ts.ScriptTarget.Latest, true)
  const ids = new Set()

  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "SHARED_MODULES" &&
      node.initializer
    ) {
      let obj = node.initializer
      if (
        ts.isCallExpression(obj) &&
        ts.isPropertyAccessExpression(obj.expression) &&
        obj.expression.name.text === "freeze" &&
        obj.arguments[0]
      ) {
        obj = obj.arguments[0]
      }
      if (ts.isObjectLiteralExpression(obj)) {
        for (const prop of obj.properties) {
          if (ts.isPropertyAssignment(prop)) {
            if (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name)) {
              ids.add(prop.name.text)
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  if (ids.size === 0) {
    throw new Error(`Could not extract SHARED_MODULES keys from ${sharedModulesFile}`)
  }
  return ids
}

function rewriteSharedImports(code, sharedModuleIds, ts) {
  const sf = ts.createSourceFile("index.js", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const replacements = []
  let modCounter = 0

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt)) continue
    if (!ts.isStringLiteral(stmt.moduleSpecifier)) {
      throw new Error(`Unexpected non-literal import in Workshop bundle: ${stmt.getText(sf)}`)
    }
    const spec = stmt.moduleSpecifier.text
    if (!sharedModuleIds.has(spec)) {
      throw new Error(
        `Workshop bundle emitted an unregistered external import "${spec}". ` +
          "Only host SHARED_MODULES (React specifiers + @amby/plugin-api) may stay external.",
      )
    }

    const call = `__ambyShared(${JSON.stringify(spec)})`
    const clause = stmt.importClause
    let replacement = ""

    if (!clause) {
      replacement = `${call};`
    } else {
      const defaultName = clause.name?.text
      const bindings = clause.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) {
        const nsName = bindings.name.text
        replacement = defaultName
          ? `const ${nsName}=${call};const ${defaultName}="default" in ${nsName}?${nsName}.default:${nsName};`
          : `const ${nsName}=${call};`
      } else if (bindings && ts.isNamedImports(bindings)) {
        const parts = bindings.elements.map((el) => {
          const local = el.name.text
          if (!el.propertyName) return local
          const prop = ts.isStringLiteral(el.propertyName)
            ? JSON.stringify(el.propertyName.text)
            : el.propertyName.text
          return `${prop}:${local}`
        })
        if (defaultName) {
          const tmp = `__ambyMod${modCounter++}`
          replacement =
            `const ${tmp}=${call};` +
            `const ${defaultName}="default" in ${tmp}?${tmp}.default:${tmp};` +
            (parts.length > 0 ? `const {${parts.join(",")}}=${tmp};` : "")
        } else {
          replacement = parts.length > 0 ? `const {${parts.join(",")}}=${call};` : `${call};`
        }
      } else if (defaultName) {
        const tmp = `__ambyMod${modCounter++}`
        replacement = `const ${tmp}=${call};const ${defaultName}="default" in ${tmp}?${tmp}.default:${tmp};`
      }
    }

    replacements.push({
      start: stmt.getStart(sf),
      end: stmt.getEnd(),
      text: replacement,
    })
  }

  let output = code
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const r = replacements[i]
    output = output.slice(0, r.start) + r.text + output.slice(r.end)
  }

  const helper =
    "const __ambyShared=(id)=>{const reg=globalThis.__AMBY_SHARED_MODULES__;" +
    "if(!reg||!Object.prototype.hasOwnProperty.call(reg,id)){" +
    'throw new Error("Missing Amby shared module: "+id);}' +
    "return reg[id];};\n"

  output = helper + output

  const verifySf = ts.createSourceFile(
    "index.js",
    output,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  )
  for (const stmt of verifySf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      throw new Error(`Unrewritten import remained in Workshop bundle: ${stmt.getText(verifySf)}`)
    }
  }
  return output
}

function createAmbySharedModulesPlugin(sharedModuleIds, ts) {
  return {
    name: "amby-shared-modules-external",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || source.startsWith("\0")) return null
      if (sharedModuleIds.has(source)) {
        return { id: source, external: true }
      }
      if (source.startsWith("@/")) {
        throw new Error(
          `Creative Workshop file ${path.relative(PLUGIN_ROOT, importer)} imports forbidden app internal "${source}". ` +
            "Use @amby/plugin-api instead.",
        )
      }
      if (source.startsWith(".")) {
        const cleanImporter = importer.split("?")[0]
        const resolved = path.resolve(path.dirname(cleanImporter), source)
        if (
          cleanImporter.startsWith(SRC_ROOT + path.sep) &&
          !resolved.startsWith(PLUGIN_ROOT + path.sep) &&
          resolved !== PLUGIN_ROOT
        ) {
          throw new Error(
            `Creative Workshop file ${path.relative(PLUGIN_ROOT, cleanImporter)} imports ` +
              `"${source}" outside the plugin repo. Use @amby/plugin-api instead.`,
          )
        }
        return null
      }
      return null
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && item.isEntry) {
          item.code = rewriteSharedImports(item.code, sharedModuleIds, ts)
        }
      }
    },
  }
}

/**
 * Compiles `src/creative-module.tsx` into a `.amby-pkg` package using the host checkout's
 * shared-module list, Vite/React toolchain, and Ed25519 signing helper.
 */
export async function buildCreativePackage({
  hostDir = resolveHostDir(),
  outDir = path.join(PLUGIN_ROOT, "dist"),
  unsigned = false,
  signingKeyHex,
  keyId,
  expectedPublicKeyHex,
  pluginVersion,
  minAppVersion,
  maxAppVersion,
} = {}) {
  const { manifest: repoManifest } = validateRepoMetadata()
  const resolvedVersion = pluginVersion ?? repoManifest.version
  const resolvedMinAppVersion = minAppVersion ?? repoManifest.minAppVersion
  const resolvedMaxAppVersion = maxAppVersion ?? repoManifest.maxAppVersion

  const signingMod = await loadHostSigningModule(hostDir)
  const resolvedKeyId = keyId ?? signingMod.OFFICIAL_KEY_ID
  const resolvedExpectedPublicKey = expectedPublicKeyHex ?? rustTrustedPublicKeyHex(hostDir)

  let resolvedSigningKey = null
  if (!unsigned) {
    resolvedSigningKey = signingKeyHex ?? signingMod.loadSigningKeyHex()
    const derivedPub = signingMod.publicKeyHexFromPrivate(resolvedSigningKey)
    if (resolvedExpectedPublicKey === TRUSTED_PUBLIC_KEY_PLACEHOLDER) {
      throw new Error("Refusing to sign Creative Workshop package against placeholder public key")
    }
    if (derivedPub !== resolvedExpectedPublicKey) {
      throw new Error(
        "Signing key does not match the expected trusted public key in amby-notes; refusing to build.",
      )
    }
  }

  const [{ build: viteBuild }, { default: react }, { default: ts }, sharedModuleIds] =
    await Promise.all([
      hostImport("vite", hostDir),
      hostImport("@vitejs/plugin-react", hostDir),
      hostImport("typescript", hostDir),
      loadSharedModuleIds(hostDir),
    ])

  const prevNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = "production"
  let buildResult
  try {
    buildResult = await viteBuild({
      configFile: false,
      root: PLUGIN_ROOT,
      logLevel: "silent",
      mode: "production",
      plugins: [
        react(),
        createAmbySharedModulesPlugin(sharedModuleIds, ts),
        createHostNodeModulesPlugin(hostDir),
      ],
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
      build: {
        write: false,
        sourcemap: false,
        cssCodeSplit: false,
        lib: {
          entry: CREATIVE_ENTRY,
          formats: ["es"],
          fileName: () => "index.js",
        },
        rollupOptions: {
          output: {
            codeSplitting: false,
          },
        },
      },
    })
  } finally {
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV
    } else {
      process.env.NODE_ENV = prevNodeEnv
    }
  }

  const outputs = Array.isArray(buildResult) ? buildResult : [buildResult]
  const files = {}
  const emittedCssParts = []
  for (const output of outputs) {
    if (!output || !("output" in output)) continue
    for (const chunkOrAsset of output.output) {
      if (chunkOrAsset.type === "chunk" && chunkOrAsset.isEntry) {
        files["index.js"] = chunkOrAsset.code
      } else if (chunkOrAsset.type === "asset" && chunkOrAsset.fileName.endsWith(".css")) {
        const css =
          typeof chunkOrAsset.source === "string"
            ? chunkOrAsset.source
            : Buffer.from(chunkOrAsset.source).toString("utf8")
        if (css.trim().length > 0) {
          emittedCssParts.push(css)
        }
      }
    }
  }

  if (!files["index.js"]) {
    throw new Error("Vite build did not emit index.js for Creative Workshop")
  }

  if (!existsSync(CREATIVE_STYLES)) {
    throw new Error(`Required plugin stylesheet is missing: ${CREATIVE_STYLES}`)
  }
  const { buildTailwindUtilities } = await import(
    pathToFileURL(path.join(hostDir, "packages/plugin-api/build-tailwind.mjs")).href
  )
  const utilities = await buildTailwindUtilities({
    pluginId: repoManifest.id,
    content: [
      path.join(SRC_ROOT, "**/*.{ts,tsx}"),
      "!" + path.join(SRC_ROOT, "**/*.test.{ts,tsx}"),
    ],
  })
  const sourceStyles = readFileSync(CREATIVE_STYLES, "utf8")
  const combinedStyles = [utilities, sourceStyles, ...emittedCssParts]
    .filter((part) => part.trim().length > 0)
    .join("\n")
  files["styles.css"] = combinedStyles

  const checksums = {}
  let installedSize = 0
  for (const [relPath, content] of Object.entries(files)) {
    checksums[relPath] = sha256Hex(content)
    installedSize += Buffer.byteLength(content, "utf8")
  }

  const unsignedManifest = {
    formatVersion: 1,
    id: repoManifest.id,
    name: repoManifest.name,
    version: resolvedVersion,
    publisher: repoManifest.author,
    kind: "official",
    apiVersion: PLUGIN_API_VERSION,
    minAppVersion: resolvedMinAppVersion,
    ...(resolvedMaxAppVersion ? { maxAppVersion: resolvedMaxAppVersion } : {}),
    entry: "index.js",
    style: "styles.css",
    permissions: [
      "ui-action",
      "ui-panel",
      "read-databases",
      "write-databases",
      "vault.read",
      "vault.write",
    ],
    contributions: {
      commands: ["creative"],
      panels: ["creativeTree"],
      settings: true,
    },
    data: {
      namespace: `.amby/modules/${repoManifest.id}`,
      uninstallPolicy: "preserve",
    },
    checksums,
  }

  let finalManifest = unsignedManifest
  if (!unsigned) {
    finalManifest = await signManifest(unsignedManifest, resolvedSigningKey, resolvedKeyId)
    const verified = await verifyManifestSignature(
      finalManifest,
      resolvedExpectedPublicKey,
      resolvedKeyId,
    )
    if (!verified) {
      throw new Error("Self-verification failed for built amby.creative package")
    }
  }

  const pkgPayload = {
    formatVersion: 1,
    manifest: finalManifest,
    files,
  }

  mkdirSync(outDir, { recursive: true })
  const filename = unsigned
    ? `${repoManifest.id}-${resolvedVersion}.unsigned.amby-pkg`
    : `${repoManifest.id}-${resolvedVersion}.amby-pkg`
  const packagePath = path.join(outDir, filename)
  const jsonStr = JSON.stringify(pkgPayload, null, 2)
  writeFileSync(packagePath, jsonStr, "utf8")

  const downloadSize = Buffer.byteLength(jsonStr, "utf8")
  const sha256 = sha256Hex(jsonStr)

  return {
    filename,
    packagePath,
    manifest: finalManifest,
    files,
    sha256,
    downloadSize,
    installedSize,
    unsigned,
  }
}

/**
 * Verifies a built signed `.amby-pkg` archive on disk: structure, manifest version bounds,
 * SHA-256 checksums, and Ed25519 signature against the host's trusted official public key.
 * Refuses unsigned packages.
 */
export async function verifyBuiltPackage(
  packagePath,
  {
    hostDir = resolveHostDir(),
    expectedId,
    expectedVersion,
    expectedMinAppVersion,
    expectedMaxAppVersion,
    trustedKeyId,
    trustedPublicKeyHex,
  } = {},
) {
  const { manifest: repoManifest } = validateRepoMetadata()
  const signingMod = await loadHostSigningModule(hostDir)
  const id = expectedId ?? repoManifest.id
  const version = expectedVersion ?? repoManifest.version
  const minAppVersion = expectedMinAppVersion ?? repoManifest.minAppVersion
  const maxAppVersion = expectedMaxAppVersion ?? repoManifest.maxAppVersion
  const keyId = trustedKeyId ?? signingMod.OFFICIAL_KEY_ID
  const publicKeyHex = trustedPublicKeyHex ?? rustTrustedPublicKeyHex(hostDir)

  if (!existsSync(packagePath)) {
    throw new Error(`Package file does not exist: ${packagePath}`)
  }
  const raw = JSON.parse(readFileSync(packagePath, "utf8"))
  if (!raw || raw.formatVersion !== 1 || !raw.manifest || !raw.files) {
    throw new Error(`Invalid .amby-pkg structure in ${packagePath}`)
  }

  const { manifest, files } = raw
  if (manifest.formatVersion !== 1) {
    throw new Error(`Unsupported manifest formatVersion: ${manifest.formatVersion}`)
  }
  if (manifest.id !== id) {
    throw new Error(`Unexpected package id: expected ${id}, got ${manifest.id}`)
  }
  if (manifest.kind !== "official" || manifest.publisher !== "Amby") {
    throw new Error(
      `Package must be an official Amby package (got kind=${manifest.kind}, publisher=${manifest.publisher})`,
    )
  }
  if (manifest.apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(
      `Unexpected package apiVersion: expected ${PLUGIN_API_VERSION}, got ${manifest.apiVersion}`,
    )
  }
  if (
    manifest.version !== version ||
    manifest.minAppVersion !== minAppVersion ||
    manifest.maxAppVersion !== maxAppVersion
  ) {
    throw new Error(
      `Package version mismatch: expected version=${version} min=${minAppVersion} max=${maxAppVersion}, ` +
        `got version=${manifest.version} min=${manifest.minAppVersion} max=${manifest.maxAppVersion}`,
    )
  }

  const declared = Object.keys(manifest.checksums ?? {}).sort()
  const actual = Object.keys(files).sort()
  if (declared.length === 0 || JSON.stringify(declared) !== JSON.stringify(actual)) {
    throw new Error("Package file list does not match manifest checksums")
  }
  if (!files[manifest.entry]) {
    throw new Error(`Package entry file missing: ${manifest.entry}`)
  }
  if (manifest.style !== undefined && typeof files[manifest.style] !== "string") {
    throw new Error(`Package style file missing: ${manifest.style}`)
  }
  for (const relPath of declared) {
    const computed = sha256Hex(files[relPath])
    if (computed.toLowerCase() !== String(manifest.checksums[relPath]).toLowerCase()) {
      throw new Error(`Checksum mismatch for ${relPath}`)
    }
  }

  const sigOk = await verifyManifestSignature(manifest, publicKeyHex, keyId)
  if (!sigOk) {
    throw new Error(`Invalid, missing, or untrusted Ed25519 signature in ${packagePath}`)
  }

  return manifest
}

async function runCli() {
  const args = process.argv.slice(2)

  const checkTagIndex = args.indexOf("--check-tag")
  if (checkTagIndex !== -1) {
    const tag = args[checkTagIndex + 1]
    if (!tag) {
      throw new Error("Usage: node scripts/build-package.mjs --check-tag <X.Y.Z>")
    }
    const { manifest } = validateRepoMetadata({ expectedTag: tag })
    console.log(
      `Metadata OK for release tag ${tag} (${manifest.id}, minAppVersion=${manifest.minAppVersion}, apiVersion=${manifest.apiVersion})`,
    )
    return
  }

  const verifyIndex = args.indexOf("--verify")
  if (verifyIndex !== -1) {
    const targetPath = args[verifyIndex + 1]
    if (!targetPath) {
      throw new Error("Usage: node scripts/build-package.mjs --verify <path-to-.amby-pkg>")
    }
    const manifest = await verifyBuiltPackage(path.resolve(targetPath))
    console.log(
      `Verified official package ${manifest.id}@${manifest.version} (key ${manifest.signature.keyId})`,
    )
    return
  }

  const unsigned = args.includes("--unsigned")
  const outDirIndex = args.indexOf("--out-dir")
  const outDir =
    outDirIndex !== -1 && args[outDirIndex + 1]
      ? path.resolve(args[outDirIndex + 1])
      : path.join(PLUGIN_ROOT, "dist")

  const built = await buildCreativePackage({ outDir, unsigned })
  console.log(`Built ${built.filename}${unsigned ? " (unsigned — not for release)" : ""}`)
  console.log(`  SHA-256:   ${built.sha256}`)
  console.log(`  Download:  ${built.downloadSize} bytes`)
  console.log(`  Installed: ${built.installedSize} bytes`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((err) => {
    console.error("Package build failed:", err.message)
    process.exit(1)
  })
}
