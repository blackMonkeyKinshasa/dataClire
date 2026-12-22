/**
 * Encodage des fichiers texte importés (CSV, TSV, TXT).
 *
 * Excel sous Windows en français enregistre un « CSV (séparateur : point-virgule) » en
 * Windows-1252, pas en UTF-8 : lu comme de l'UTF-8, « é », « à » ou l'apostrophe typographique
 * « ’ » deviennent « � ». On reconnaît l'encodage avant de lire :
 * marque d'ordre (BOM) UTF-8 ou UTF-16, sinon UTF-8 s'il est valide, sinon Windows-1252
 * (le décodeur « latin1 » du navigateur est en fait Windows-1252, apostrophes comprises).
 */

export type TextEncodingName = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

/** Octets lus pour reconnaître l'encodage d'un gros fichier lu ensuite en flux. */
export const ENCODING_SNIFF_BYTES = 1024 * 1024;

export function detectEncoding(bytes: Uint8Array, complete = true): TextEncodingName {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  try {
    // stream : un extrait peut couper un caractère en deux à la fin, sans être invalide.
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: !complete });
    return "utf-8";
  } catch {
    return "windows-1252";
  }
}

/** Texte d'un fichier, quel que soit son encodage (marque d'ordre retirée). */
export function decodeText(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // TextDecoder retire lui-même la marque d'ordre UTF-8 et UTF-16.
  return new TextDecoder(detectEncoding(bytes)).decode(bytes);
}

export async function readTextFile(file: Blob): Promise<string> {
  return decodeText(await file.arrayBuffer());
}

/** Encodage d'un fichier d'après son début (pour une lecture en flux). */
export async function sniffFileEncoding(file: Blob): Promise<TextEncodingName> {
  const head = new Uint8Array(await file.slice(0, ENCODING_SNIFF_BYTES).arrayBuffer());
  return detectEncoding(head, file.size <= ENCODING_SNIFF_BYTES);
}
