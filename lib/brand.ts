export const APP_NAME = "DataClira";

/*
 * Identifiants de stockage local : FIGÉS, ne pas renommer.
 *
 * Ils portent l'ancienne graphie « dataclera » mais désignent des données déjà présentes
 * dans les navigateurs des utilisateurs (localStorage, IndexedDB). Les renommer imposerait
 * une migration base → base sans bénéfice visible et avec un risque de perte de travail.
 */
export const APP_PERSIST_KEY = "dataclera-workbench";
/** Base IndexedDB (métadonnées + tables colonnaires). */
export const PERSIST_DB_NAME = "dataclera-persist";
/** Préférence d'affichage de la barre latérale. */
export const SIDEBAR_STORAGE_KEY = "dataclera-sidebar-collapsed";
/** Ancienne clé localStorage (OmniData), relue une fois puis effacée. */
export const LEGACY_PERSIST_KEY = "omnidata-workbench";
