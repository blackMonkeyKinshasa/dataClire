/**
 * File d'attente du téléphone pour les envois faits hors réseau (signalements, dépenses
 * de mission…). Une file par usage et par personne (localStorage) ; `clientId`, créé sur
 * le téléphone, rend le renvoi sans effet côté base.
 */

export type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface Outbox<T extends { clientId: string }> {
  list(agentId: string, storage?: KeyValue): T[];
  add(agentId: string, item: T, storage?: KeyValue): void;
  /**
   * Envoie la file dans l'ordre. Réseau absent : arrêt, tout reste. Refus de la base
   * (enquête ou mission retirée, valeur invalide) : l'élément est retiré et rapporté.
   */
  flush(agentId: string, send: (item: T) => Promise<unknown>, storage?: KeyValue): Promise<{ sent: number; rejected: T[]; offline: boolean }>;
}

const local = () => (typeof globalThis.localStorage === "undefined" ? undefined : globalThis.localStorage);

export function createOutbox<T extends { clientId: string }>(prefix: string): Outbox<T> {
  const key = (agentId: string) => `${prefix}:${agentId}`;
  function list(agentId: string, storage: KeyValue | undefined = local()): T[] {
    try {
      const value = JSON.parse(storage?.getItem(key(agentId)) ?? "[]");
      return Array.isArray(value) ? (value as T[]) : [];
    } catch {
      return [];
    }
  }
  function save(agentId: string, items: T[], storage: KeyValue | undefined) {
    if (!storage) return;
    if (items.length) storage.setItem(key(agentId), JSON.stringify(items));
    else storage.removeItem(key(agentId));
  }
  return {
    list,
    add(agentId, item, storage = local()) {
      save(agentId, [...list(agentId, storage).filter((other) => other.clientId !== item.clientId), item], storage);
    },
    async flush(agentId, send, storage = local()) {
      const items = list(agentId, storage);
      const rejected: T[] = [];
      const left: T[] = [];
      let sent = 0;
      let offline = false;
      for (const [index, item] of items.entries()) {
        try {
          await send(item);
          sent += 1;
        } catch (error) {
          const code = error instanceof Error ? error.message : "";
          if (code === "network" || code === "too_many_attempts") {
            offline = code === "network";
            left.push(...items.slice(index));
            break;
          }
          rejected.push(item);
        }
      }
      save(agentId, left, storage);
      return { sent, rejected, offline };
    },
  };
}
