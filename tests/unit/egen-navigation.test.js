import { describe, expect, it } from "vitest"

import { ViewMode } from "../../src/context/ViewContext"
import { DEEP_LINKABLE, hashToPath, isKnownPath, pathToViewMode, viewModeToPath } from "../../src/egen/navigation"

describe("viewModeToPath : vue → chemin annoncé au Core", () => {
  it("chaque vue de l'app a un chemin distinct et stable", () => {
    const paths = Object.values(ViewMode).map(viewModeToPath)
    expect(new Set(paths).size).toBe(paths.length)
    expect(viewModeToPath(ViewMode.LANDING)).toBe("/")
    expect(viewModeToPath(ViewMode.CREATE)).toBe("/create")
    expect(viewModeToPath(ViewMode.BATCHDOWNLOAD)).toBe("/batch-download")
  })

  it("vue inconnue : racine", () => {
    for (const v of ["INCONNUE", undefined, null, 3]) expect(viewModeToPath(v)).toBe("/")
  })
})

describe("pathToViewMode : chemin → vue ouvrable par lien", () => {
  it("aller-retour pour toutes les vues ouvrables par lien", () => {
    for (const mode of DEEP_LINKABLE) expect(pathToViewMode(viewModeToPath(mode))).toBe(mode)
  })

  it("ignore requête, hash et barre finale", () => {
    expect(pathToViewMode("/create?x=1")).toBe(ViewMode.CREATE)
    expect(pathToViewMode("/create/")).toBe(ViewMode.CREATE)
    expect(pathToViewMode("/wallet#a")).toBe(ViewMode.WALLET)
  })

  it("les vues qui dépendent d'un personnage chargé ne s'ouvrent jamais par lien", () => {
    for (const path of ["/appearance", "/save", "/mint", "/optimizer", "/batch-download", "/batch-manifest"]) {
      expect(pathToViewMode(path)).toBeNull()
    }
    for (const mode of [ViewMode.APPEARANCE, ViewMode.SAVE, ViewMode.MINT, ViewMode.OPTIMIZER, ViewMode.BATCHDOWNLOAD, ViewMode.BATCHMANIFEST]) {
      expect(DEEP_LINKABLE).not.toContain(mode)
    }
  })

  it.each(["https://evil.example", "//evil.example", "javascript:alert(1)", "/a\\b", "/inconnu", "", "create", 1, null, undefined])(
    "refuse %j",
    (value) => {
      expect(pathToViewMode(value)).toBeNull()
    },
  )
})

describe("hashToPath", () => {
  it("retire le # ; vide → racine ; barre initiale ajoutée", () => {
    expect(hashToPath("#/create")).toBe("/create")
    expect(hashToPath("#create")).toBe("/create")
    for (const v of ["", "#", undefined, null, 5]) expect(hashToPath(v)).toBe("/")
  })
})

describe("isKnownPath : une page introuvable n'est ni une vue ouvrable ni une vue connue", () => {
  it("toute vue de l'app est un chemin connu, ouvrable par lien ou non", () => {
    for (const mode of Object.values(ViewMode)) expect(isKnownPath(viewModeToPath(mode))).toBe(true)
    expect(isKnownPath("/appearance")).toBe(true) // connue, mais exige un personnage : ce n'est pas une 404
    expect(isKnownPath("/create?x=1#a")).toBe(true)
    expect(isKnownPath("/create/")).toBe(true)
  })

  it("un chemin interne qui ne désigne aucune vue est introuvable ; un chemin non interne l'est aussi", () => {
    for (const path of ["/inconnu", "/create/extra", "/CREATE", "/appearance/1"]) expect(isKnownPath(path)).toBe(false)
    for (const path of ["https://evil.example", "//evil.example", "/a\\b", "", "create", 1, null, undefined]) expect(isKnownPath(path)).toBe(false)
  })

  it("pathToViewMode reste cohérent : une vue ouvrable est toujours connue", () => {
    for (const mode of DEEP_LINKABLE) expect(isKnownPath(viewModeToPath(mode))).toBe(true)
  })
})

