import { bindNavigation } from "@egen-civitas/esm-embed-client"
import { act, render } from "@testing-library/react"
import React, { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ViewContext, ViewMode } from "../../src/context/ViewContext"
import EgenIntegration, { EGEN_MODULE_NAME, loadHostOrigins } from "../../src/egen/EgenIntegration"
import i18n from "../../src/lib/localization/i18n"

const SHELL = ["https://egen.exemple.org"]
const origins = (hostOrigins) => async () => ({ ok: true, json: async () => ({ hostOrigins }) })
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

function fakeClient({ connected = true, granted = ["locale", "navigation"] } = {}) {
  let goto
  let localeChange
  const client = {
    connected,
    has: (cap) => granted.includes(cap),
    close: vi.fn(),
    locale: { get: vi.fn(async () => "fr"), onChange: vi.fn(async (cb) => ((localeChange = cb), () => undefined)) },
    navigation: {
      report: vi.fn(async () => undefined),
      onGoto: vi.fn(async (cb) => ((goto = cb), () => undefined)),
      notFound: vi.fn(async () => undefined),
      // Le vrai `navigation.bind` du SDK, sur un hôte factice : on teste l'adaptateur de l'app ET la logique du SDK.
      bind: (adapter) => bindNavigation(client, adapter),
    },
    goto: (path) => goto({ path, seq: 1 }),
    changeLocale: (l) => localeChange(l),
  }
  return client
}

let currentMode
let setModeFromOutside
function Harness({ connect, fetchFn = origins(SHELL), initial = ViewMode.LANDING }) {
  const [viewMode, setViewMode] = useState(initial)
  currentMode = viewMode
  setModeFromOutside = setViewMode
  return (
    <ViewContext.Provider value={{ viewMode, setViewMode }}>
      <EgenIntegration connect={connect} fetchFn={fetchFn} />
    </ViewContext.Provider>
  )
}

function embed(inIframe = true) {
  const top = inIframe ? {} : window
  Object.defineProperty(window, "top", { value: top, configurable: true })
}

beforeEach(() => {
  embed(true)
  window.location.hash = ""
})
afterEach(() => {
  Object.defineProperty(window, "top", { value: window, configurable: true })
  vi.restoreAllMocks()
})

describe("loadHostOrigins", () => {
  it("origines publiées ; 404, réseau ou forme invalide : liste vide", async () => {
    expect(await loadHostOrigins(origins(SHELL))).toEqual(SHELL)
    expect(await loadHostOrigins(origins(["https://a.org", 3]))).toEqual(["https://a.org"])
    expect(await loadHostOrigins(async () => ({ ok: false, json: async () => ({}) }))).toEqual([])
    expect(await loadHostOrigins(async () => { throw new Error("réseau") })).toEqual([])
    expect(await loadHostOrigins(async () => ({ ok: true, json: async () => ({ hostOrigins: "x" }) }))).toEqual([])
  })
})

describe("EgenIntegration", () => {
  it("hors iframe ou sans origine publiée : aucune connexion", async () => {
    const connect = vi.fn()
    embed(false)
    render(<Harness connect={connect} />)
    await flush()
    embed(true)
    render(<Harness connect={connect} fetchFn={origins([])} />)
    await flush()
    expect(connect).not.toHaveBeenCalled()
  })

  it("se connecte avec le nom déclaré et les seules capacités locale + navigation", async () => {
    const connect = vi.fn(async () => fakeClient())
    render(<Harness connect={connect} />)
    await flush()
    expect(EGEN_MODULE_NAME).toBe("character-factory")
    expect(connect).toHaveBeenCalledWith({ moduleName: "character-factory", hostOrigins: SHELL, capabilities: ["locale", "navigation"] })
  })

  it("annonce la vue courante (remplacement), puis chaque changement de vue", async () => {
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(client.navigation.report).toHaveBeenNthCalledWith(1, "/", { replace: true })
    act(() => setModeFromOutside(ViewMode.CREATE))
    await flush()
    expect(client.navigation.report).toHaveBeenNthCalledWith(2, "/create", undefined)
  })

  it("entrée par lien (#/wallet) : la vue s'ouvre et le Core en est informé", async () => {
    window.location.hash = "#/wallet"
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(currentMode).toBe(ViewMode.WALLET)
    expect(client.navigation.report).toHaveBeenCalledWith("/wallet", { replace: true })
  })

  it("lien vers une vue qui exige un personnage (#/appearance) : on reste sur l'accueil et le Core est corrigé", async () => {
    window.location.hash = "#/appearance"
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(currentMode).toBe(ViewMode.LANDING)
    expect(client.navigation.report).toHaveBeenCalledWith("/", { replace: true })
  })

  it("goto du Core : ouvre la vue ouvrable, ignore le reste, sans écho vers le Core", async () => {
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    act(() => client.goto("/claim"))
    await flush()
    expect(currentMode).toBe(ViewMode.CLAIM)
    expect(client.navigation.report).toHaveBeenCalledTimes(1) // seulement l'annonce initiale
    act(() => client.goto("/appearance"))
    act(() => client.goto("https://evil.example"))
    await flush()
    expect(currentMode).toBe(ViewMode.CLAIM)
  })

  it("page introuvable à l'entrée (#/inconnu) : pas de 404 locale, le Core est sollicité, la vue reste l'accueil", async () => {
    window.location.hash = "#/inconnu"
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(client.navigation.notFound).toHaveBeenCalledWith("/inconnu")
    expect(currentMode).toBe(ViewMode.LANDING)
  })

  it("goto vers un chemin inconnu : délégué au Core ; vers une vue connue sans personnage : ignoré en silence", async () => {
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    act(() => client.goto("/n-existe-pas"))
    await flush()
    expect(client.navigation.notFound).toHaveBeenCalledWith("/n-existe-pas")
    act(() => client.goto("/appearance"))
    await flush()
    expect(client.navigation.notFound).toHaveBeenCalledTimes(1) // /appearance existe : ce n'est pas une 404
    expect(currentMode).toBe(ViewMode.LANDING)
  })

  it("lien valide : aucune sollicitation du Core pour une 404", async () => {
    window.location.hash = "#/wallet"
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(client.navigation.notFound).not.toHaveBeenCalled()
  })

  it("suit la langue du Core (en/ru/zh), sinon garde celle de l'app", async () => {
    const change = vi.spyOn(i18n, "changeLanguage").mockResolvedValue(undefined)
    const client = fakeClient()
    render(<Harness connect={async () => client} />)
    await flush()
    expect(change).not.toHaveBeenCalled() // « fr » n'est pas traduit
    act(() => client.changeLocale("zh-CN"))
    expect(change).toHaveBeenCalledWith("zh")
  })

  it("capacité de navigation refusée : la langue fonctionne, aucune navigation", async () => {
    const client = fakeClient({ granted: ["locale"] })
    render(<Harness connect={async () => client} />)
    await flush()
    expect(client.navigation.report).not.toHaveBeenCalled()
    expect(client.navigation.onGoto).not.toHaveBeenCalled()
    expect(client.locale.get).toHaveBeenCalled()
  })

  it("hôte absent : rien n'est branché ; au démontage, le client est fermé", async () => {
    const none = fakeClient({ connected: false })
    render(<Harness connect={async () => none} />)
    await flush()
    expect(none.navigation.report).not.toHaveBeenCalled()
    const client = fakeClient()
    const { unmount } = render(<Harness connect={async () => client} />)
    await flush()
    unmount()
    expect(client.close).toHaveBeenCalled()
  })
})
