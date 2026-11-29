import { connectToEgen } from "@egen-civitas/esm-embed-client"
import { useContext, useEffect, useRef } from "react"
import { ViewContext } from "../context/ViewContext"
import i18n from "../lib/localization/i18n"
import { resolveLanguage } from "./locale"
import { hashToPath, isKnownPath, pathToViewMode, viewModeToPath } from "./navigation"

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
 * - navigation partagée (mode `hash`), par le SDK (`egen.navigation.bind`) : la vue courante est annoncée au Core, la vue
 *   demandée par le Core (retour/avance, actualisation, lien partagé) est ouverte. Seules les vues ouvrables sans
 *   personnage chargé le sont par lien (les autres : repli sur la vue courante, le Core est corrigé) ;
 * - page introuvable : un chemin qui ne désigne AUCUNE vue de l'app n'affiche pas de 404 locale, il est délégué au Core.
 *
 * `connect` et `fetchFn` sont injectables pour les tests.
 */
export default function EgenIntegration({ connect = connectToEgen, fetchFn = fetch }) {
  const { viewMode, setViewMode } = useContext(ViewContext)
  const viewModeRef = useRef(viewMode)
  const notifyRef = useRef(null)
  viewModeRef.current = viewMode

  useEffect(() => {
    if (window.self === window.top) return undefined // hors du Core : mode autonome
    let cancelled = false
    let client = null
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
      client = egen

      if (egen.has("locale")) {
        const apply = (locale) => {
          const language = resolveLanguage(locale)
          if (language) void i18n.changeLanguage(language)
        }
        egen.locale.get().then(apply, () => undefined)
        track(egen.locale.onChange(apply))
      }

      if (egen.has("navigation")) {
        const stop = await egen.navigation.bind({
          current: () => viewModeToPath(viewModeRef.current),
          initial: () => hashToPath(window.location.hash), // lien partagé, actualisation : le Core nous charge avec `#/chemin`
          go: (path) => {
            const mode = pathToViewMode(path)
            if (mode) setViewMode(mode)
          },
          watch: (notify) => {
            notifyRef.current = notify
            return () => {
              notifyRef.current = null
            }
          },
          isKnown: isKnownPath,
          // Une vue qui exige un personnage chargé ne s'ouvre pas par lien : on reste sur la vue courante.
          resolve: (path) => (pathToViewMode(path) ? path : viewModeToPath(viewModeRef.current)),
        })
        if (cancelled) stop()
        else offs.push(stop)
      }
    })()

    return () => {
      cancelled = true
      notifyRef.current = null
      offs.forEach((off) => off())
      client?.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connexion unique ; l'état courant passe par les refs
  }, [])

  // Changement de vue dans l'app : le SDK annonce la page courante au Core.
  useEffect(() => {
    notifyRef.current?.()
  }, [viewMode])

  return null
}
