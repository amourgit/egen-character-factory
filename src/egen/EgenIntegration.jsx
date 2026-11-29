import { connectToEgen } from "@egen-civitas/esm-embed-client"
import { useContext, useEffect, useRef } from "react"
import { ViewContext } from "../context/ViewContext"
import i18n from "../lib/localization/i18n"
import { resolveLanguage } from "./locale"
import { hashToPath, pathToViewMode, viewModeToPath } from "./navigation"

/** Nom de module EGEN (= `name` de /egen-config.json). */
export const EGEN_MODULE_NAME = "character-factory"

/** Origines du Shell autorisées, publiées au démarrage du conteneur (docker/16-egen-embed.sh). */
export async function loadHostOrigins(fetchFn = fetch) {
  try {
    const response = await fetchFn("/egen-host-origins.json", { cache: "no-store" })
    if (!response.ok) return []
    const body = await response.json()
    return Array.isArray(body.hostOrigins) ? body.hostOrigins.filter((o) => typeof o === "string") : []
  } catch {
    return []
  }
}

/**
 * Intégration au Core EGEN via le SDK `esm-embed-client` (protocole v2). Ne rend rien ; sans effet hors iframe.
 * - langue : suit la langue de l'interface du Core ;
 * - navigation partagée (mode `hash`) : annonce la vue courante, ouvre la vue demandée par le Core (retour/avance,
 *   actualisation, lien partagé) ; seules les vues ouvrables sans personnage chargé sont atteignables par lien.
 *
 * `connect` et `fetchFn` sont injectables pour les tests.
 */
export default function EgenIntegration({ connect = connectToEgen, fetchFn = fetch }) {
  const { viewMode, setViewMode } = useContext(ViewContext)
  const viewModeRef = useRef(viewMode)
  const clientRef = useRef(null)
  const lastPathRef = useRef(null)
  viewModeRef.current = viewMode

  const announce = (path, replace) => {
    const egen = clientRef.current
    if (!egen || path === lastPathRef.current) return
    lastPathRef.current = path
    const options = replace ? { replace: true } : {}
    void egen.navigation.report(path, options).catch(() => undefined)
  }

  useEffect(() => {
    if (window.self === window.top) return undefined // hors du Core : mode autonome
    let cancelled = false
    const offs = []
    const track = (unsubscribe) => offs.push(() => void Promise.resolve(unsubscribe).then((off) => off(), () => undefined))

    ;(async () => {
      const hostOrigins = await loadHostOrigins(fetchFn)
      if (cancelled || hostOrigins.length === 0) return
      const egen = await connect({ moduleName: EGEN_MODULE_NAME, hostOrigins, capabilities: ["locale", "navigation"] })
      if (cancelled) {
        egen.close()
        return
      }
      if (!egen.connected) return
      clientRef.current = egen

      if (egen.has("locale")) {
        const apply = (locale) => {
          const language = resolveLanguage(locale)
          if (language) void i18n.changeLanguage(language)
        }
        egen.locale.get().then(apply, () => undefined)
        track(egen.locale.onChange(apply))
      }

      if (egen.has("navigation")) {
        // Entrée par lien ou actualisation : le Core nous a chargés avec `#/chemin`.
        const initial = pathToViewMode(hashToPath(window.location.hash))
        if (initial && initial !== viewModeRef.current) {
          lastPathRef.current = viewModeToPath(initial)
          setViewMode(initial)
          void egen.navigation.report(lastPathRef.current, { replace: true }).catch(() => undefined)
        } else {
          announce(viewModeToPath(viewModeRef.current), true)
        }
        track(
          egen.navigation.onGoto(({ path }) => {
            const mode = pathToViewMode(path)
            if (!mode) return
            lastPathRef.current = viewModeToPath(mode) // déjà connu du Core : pas d'écho en retour
            setViewMode(mode)
          }),
        )
      }
    })()

    return () => {
      cancelled = true
      offs.forEach((off) => off())
      clientRef.current?.close()
      clientRef.current = null
      lastPathRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connexion unique ; l'état courant passe par les refs
  }, [])

  // Vue courante → Core (à chaque changement de vue dans l'app).
  useEffect(() => {
    if (clientRef.current) announce(viewModeToPath(viewMode), false)
  }, [viewMode])

  return null
}
