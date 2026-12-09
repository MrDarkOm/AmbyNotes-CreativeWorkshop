import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import ts from "typescript"
import { afterEach, describe, expect, it } from "vitest"

import type { ModuleDefinition } from "@amby/plugin-api"
import i18n from "@/lib/i18n"
import { SHARED_MODULES, installSharedModulesRegistry } from "@/lib/modules/host/shared-modules"
import { ModuleHost } from "@/lib/modules/host/module-host"
import { QuarantineManager, SafeModeState } from "@/lib/modules/host/safe-mode"
import { DATABASES_MODULE_DEFINITION } from "@/components/workspace/database/database-module"
import {
  OFFICIAL_TRUST_ANCHOR,
  validateApiCompatibility,
  validateChecksums,
  validateManifest,
  validateSignature,
} from "@/lib/modules/package-manager/validator"
import repoManifest from "../manifest.json"
import versionsMap from "../versions.json"

const PLUGIN_ROOT = path.resolve(import.meta.dirname, "..")
const SCRIPTS_DIR = path.join(PLUGIN_ROOT, "scripts")

interface BuiltPackage {
  filename: string
  packagePath: string
  downloadSize: number
  installedSize: number
  sha256: string
  unsigned: boolean
}

async function loadBuildHelpers() {
  const builder = (await import(
    /* @vite-ignore */ pathToFileURL(path.join(SCRIPTS_DIR, "build-package.mjs")).href
  )) as {
    buildCreativePackage: (opts?: Record<string, unknown>) => Promise<BuiltPackage>
    verifyBuiltPackage: (
      pkgPath: string,
      opts?: Record<string, unknown>,
    ) => Promise<{ id: string; version: string }>
    loadHostSigningModule: () => Promise<{
      generateKeyPair: () => { privateKeyHex: string; publicKeyHex: string }
    }>
    validateRepoMetadata: (opts?: Record<string, unknown>) => unknown
  }
  const signing = await builder.loadHostSigningModule()
  return { ...builder, generateKeyPair: signing.generateKeyPair }
}

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe("Creative Workshop package build", () => {
  it("keeps manifest.json, versions.json, and package.json metadata synchronized", async () => {
    const { validateRepoMetadata } = await loadBuildHelpers()
    expect(() => validateRepoMetadata({ expectedTag: repoManifest.version })).not.toThrow()
    expect((versionsMap as Record<string, string>)[repoManifest.version]).toBe(
      repoManifest.minAppVersion,
    )
  })

  it("builds a test-key-signed package with valid manifest, checksums, signature, and host activation", async () => {
    const { buildCreativePackage, verifyBuiltPackage, generateKeyPair } = await loadBuildHelpers()
    const outDir = mkdtempSync(path.join(tmpdir(), "amby-creative-pkg-"))
    tempDirs.push(outDir)

    // Ephemeral test key only — never reads or touches the official signing key.
    const { privateKeyHex, publicKeyHex } = generateKeyPair()
    const keyId = "amby-test-ephemeral-build"

    const built = await buildCreativePackage({
      outDir,
      signingKeyHex: privateKeyHex,
      keyId,
      expectedPublicKeyHex: publicKeyHex,
    })

    expect(built.unsigned).toBe(false)
    expect(built.filename).toBe(`amby.creative-${repoManifest.version}.amby-pkg`)
    expect(built.downloadSize).toBeGreaterThan(0)
    expect(built.installedSize).toBeGreaterThan(0)

    const raw = JSON.parse(readFileSync(built.packagePath, "utf8")) as {
      formatVersion: number
      manifest: unknown
      files: Record<string, string>
    }
    expect(raw.formatVersion).toBe(1)

    const manifestResult = validateManifest(raw.manifest)
    expect(manifestResult.valid).toBe(true)
    const manifest = manifestResult.manifest!
    expect(manifest.id).toBe("amby.creative")
    expect(manifest.kind).toBe("official")
    expect(manifest.publisher).toBe("Amby")
    expect(manifest.apiVersion).toBe(1)
    expect(manifest.version).toBe(repoManifest.version)
    expect(manifest.minAppVersion).toBe(repoManifest.minAppVersion)
    expect(manifest.maxAppVersion).toBeUndefined()
    expect(manifest.entry).toBe("index.js")
    expect(manifest.style).toBe("styles.css")
    expect(typeof raw.files["styles.css"]).toBe("string")
    expect(raw.files["styles.css"]).toContain("@layer plugins.amby-creative")
    expect(raw.files["styles.css"]).toContain(
      '.sm\\:grid-cols-4:where([data-amby-plugin="amby.creative"], [data-amby-plugin="amby.creative"] *)',
    )
    expect(raw.files["styles.css"].replace(/\s+/gu, "")).toContain(
      "repeat(auto-fill,minmax(min(100%,260px),1fr))",
    )
    expect(raw.files["styles.css"]).toContain(".amby-creative-gallery-card")
    expect(raw.files["styles.css"]).toContain(".amby-desk-packed")
    expect(raw.files["styles.css"]).toContain(".amby-entity-name")
    expect(raw.files["styles.css"]).toContain("[data-dossier-frame]")
    expect(manifest.checksums["styles.css"]).toBeTruthy()

    expect(validateApiCompatibility(manifest, repoManifest.minAppVersion).compatible).toBe(true)
    expect(validateApiCompatibility(manifest, "0.0.1").compatible).toBe(false)
    expect(validateApiCompatibility(manifest, "99.0.0").compatible).toBe(true)

    expect(await validateChecksums(raw.files, manifest.checksums)).toEqual({ valid: true })
    expect(await validateSignature(manifest, { keyId, publicKeyHex })).toBe(true)
    expect(
      await validateSignature({ ...manifest, style: "tampered.css" }, { keyId, publicKeyHex }),
    ).toBe(false)
    expect(await validateSignature(manifest, OFFICIAL_TRUST_ANCHOR)).toBe(false)

    await expect(
      verifyBuiltPackage(built.packagePath, {
        trustedKeyId: keyId,
        trustedPublicKeyHex: publicKeyHex,
      }),
    ).resolves.toMatchObject({ id: "amby.creative", version: repoManifest.version })

    // Emitted index.js has zero remaining ESM import declarations and references only SHARED_MODULES.
    const indexJs = raw.files["index.js"]
    expect(typeof indexJs).toBe("string")
    const sf = ts.createSourceFile(
      "index.js",
      indexJs,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    )
    const remainingImports: string[] = []
    const sharedCalls: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isImportDeclaration(node)) {
        remainingImports.push(node.getText(sf))
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "__ambyShared" &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        sharedCalls.push(node.arguments[0].text)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    expect(remainingImports).toEqual([])
    expect(new Set(sharedCalls)).toEqual(
      new Set(["@amby/plugin-api", "react", "react-dom", "react/jsx-runtime"]),
    )
    for (const id of sharedCalls) {
      expect(id in SHARED_MODULES, `missing shared module in host registry: ${id}`).toBe(true)
    }

    // Import the built ESM bundle against the host shared-module registry and activate it
    // through a real ModuleHost, verifying activation registers contributions and deactivation removes them.
    installSharedModulesRegistry()
    const dataUrl = `data:text/javascript;base64,${Buffer.from(indexJs, "utf8").toString("base64")}`
    const loaded = (await import(/* @vite-ignore */ dataUrl)) as {
      CREATIVE_MODULE_DEFINITION?: ModuleDefinition
      default?: ModuleDefinition
    }
    const def = loaded.CREATIVE_MODULE_DEFINITION ?? loaded.default
    expect(def).toBeDefined()
    expect(def?.manifest.id).toBe("amby.creative")
    expect(def?.manifest.version).toBe(repoManifest.version)
    expect(typeof def?.activate).toBe("function")
    expect(typeof def?.settings).toBe("function")

    const host = new ModuleHost({
      quarantine: new QuarantineManager(),
      safeMode: new SafeModeState(),
    })
    host.registerModule(DATABASES_MODULE_DEFINITION)
    host.registerModule(def!)

    expect(await host.activateModule("amby.databases", "/vault")).toBe(true)
    expect(await host.activateModule("amby.creative", "/vault")).toBe(true)

    expect(i18n.hasResourceBundle("ru", "amby.creative")).toBe(true)
    expect(i18n.hasResourceBundle("en", "amby.creative")).toBe(true)
    expect(i18n.t("amby.creative:panels.creative")).not.toBe("panels.creative")

    expect(host.commands.getCommand("creative")).toBeDefined()
    expect(host.panels.getPanel("creativeTree")).toBeDefined()
    expect(host.panels.getFilesViews().map((v) => v.id)).toContain("workshop")
    expect(host.panels.getCreateSections().length).toBeGreaterThan(0)
    expect(host.panels.getEmptyTabSections().length).toBeGreaterThan(0)
    expect(host.treeDecorations.getProviders().length).toBeGreaterThan(0)
    expect(host.tabKinds.get("creative")).toBeDefined()
    expect(host.editorExtensions.getTiptapPluginBridges().length).toBeGreaterThan(0)
    expect(host.editorExtensions.getEditorFrames().length).toBeGreaterThan(0)
    expect(host.editorExtensions.getNoteProviders().length).toBeGreaterThan(0)
    expect(host.editorExtensions.getNoteTrails().length).toBeGreaterThan(0)
    expect(host.tasks.getActiveTasks().some((t) => t.moduleId === "amby.creative")).toBe(true)

    await host.deactivateModule("amby.creative")

    expect(i18n.hasResourceBundle("ru", "amby.creative")).toBe(false)
    expect(i18n.hasResourceBundle("en", "amby.creative")).toBe(false)

    expect(host.commands.getCommand("creative")).toBeUndefined()
    expect(host.panels.getPanel("creativeTree")).toBeUndefined()
    expect(host.panels.getFilesViews()).toEqual([])
    expect(host.panels.getCreateSections()).toEqual([])
    expect(host.panels.getEmptyTabSections()).toEqual([])
    expect(host.treeDecorations.getProviders()).toEqual([])
    expect(host.tabKinds.get("creative")).toBeUndefined()
    expect(host.editorExtensions.getTiptapPluginBridges()).toEqual([])
    expect(host.editorExtensions.getEditorFrames()).toEqual([])
    expect(host.editorExtensions.getNoteProviders()).toEqual([])
    expect(host.editorExtensions.getNoteTrails()).toEqual([])
    expect(host.tasks.getActiveTasks().some((t) => t.moduleId === "amby.creative")).toBe(false)
  }, 60_000)

  it("refuses to verify an unsigned build artifact", async () => {
    const { buildCreativePackage, verifyBuiltPackage } = await loadBuildHelpers()
    const outDir = mkdtempSync(path.join(tmpdir(), "amby-creative-unsigned-"))
    tempDirs.push(outDir)

    const built = await buildCreativePackage({ outDir, unsigned: true })
    expect(built.unsigned).toBe(true)
    expect(built.filename).toBe(`amby.creative-${repoManifest.version}.unsigned.amby-pkg`)
    await expect(verifyBuiltPackage(built.packagePath)).rejects.toThrow(/signature/i)
  }, 60_000)
})
