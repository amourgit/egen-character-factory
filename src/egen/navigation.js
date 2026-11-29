import { ViewMode } from "../context/ViewContext"

/**
 * Navigation partagée Core ↔ Character Factory (mode `hash`) : chaque vue de l'app a un chemin stable, que le Core
 * reflète dans son URL (actualisation, retour/avance, lien partageable).
 */
const PATH_BY_MODE = {
  [ViewMode.LANDING]: "/",
  [ViewMode.CREATE]: "/create",
  [ViewMode.CLAIM]: "/claim",
  [ViewMode.LOAD]: "/load",
  [ViewMode.WALLET]: "/wallet",
  [ViewMode.APPEARANCE]: "/appearance",
  [ViewMode.SAVE]: "/save",
  [ViewMode.MINT]: "/mint",
  [ViewMode.OPTIMIZER]: "/optimizer",
  [ViewMode.BATCHDOWNLOAD]: "/batch-download",
  [ViewMode.BATCHMANIFEST]: "/batch-manifest",
}

/**
 * Vues que l'on peut ouvrir directement depuis un lien (sans personnage chargé). Les autres (apparence, sauvegarde,
 * optimisation, lots…) dépendent d'un personnage en mémoire : un lien vers elles ne les ouvre pas.
 */
export const DEEP_LINKABLE = [ViewMode.LANDING, ViewMode.CREATE, ViewMode.CLAIM, ViewMode.LOAD, ViewMode.WALLET]

const MODE_BY_PATH = Object.fromEntries(Object.entries(PATH_BY_MODE).map(([mode, path]) => [path, mode]))

/** Vue → chemin annoncé au Core (`/` si la vue est inconnue). */
export function viewModeToPath(mode) {
  return PATH_BY_MODE[mode] ?? "/"
}

/** Chemin normalisé (sans requête, hash ni barre finale) ou `null` si ce n'est pas un chemin interne. */
function cleanPath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null
  return path.split(/[?#]/)[0].replace(/(.)\/+$/, "$1")
}

/**
 * Le chemin correspond-il à une vue de l'app (ouvrable par lien ou non) ? Un chemin interne qui n'en désigne aucune
 * est une page INTROUVABLE : l'app ne montre pas sa propre 404, elle la délègue au Core (`navigation.notFound`).
 */
export function isKnownPath(path) {
  const clean = cleanPath(path)
  return clean !== null && clean in MODE_BY_PATH
}

/** Chemin (avec requête ou hash éventuels) → vue ouvrable par lien, sinon `null`. */
export function pathToViewMode(path) {
  const clean = cleanPath(path)
  const mode = clean === null ? undefined : MODE_BY_PATH[clean]
  return mode && DEEP_LINKABLE.includes(mode) ? mode : null
}

/** `#/create` → `/create` (`/` si vide). */
export function hashToPath(hash) {
  const raw = typeof hash === "string" ? hash.replace(/^#/, "") : ""
  if (!raw) return "/"
  return raw.startsWith("/") ? raw : `/${raw}`
}
