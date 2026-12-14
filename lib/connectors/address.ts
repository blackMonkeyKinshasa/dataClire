/**
 * Adresses refusées par le relais Kobo / ODK : réseau interne, boucle locale,
 * plages réservées. Utilisé à la saisie de l'adresse (checkServer) ET à chaque
 * connexion (guarded-fetch.ts), pour que le DNS ne puisse pas changer de réponse
 * entre les deux.
 */
import { isIP } from "node:net";

function privateIPv4(ip: string) {
  const [a, b, c] = ip.split(".").map(Number);
  return (
    a === 0 || // « ce réseau »
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // lien local, métadonnées cloud
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF, documentation
    (a === 198 && (b === 18 || b === 19)) || // tests de performance
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, réservé, diffusion
  );
}

/** « ::ffff:7f00:1 » → [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]. `null` si illisible. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().split("%")[0];
  // Fin en notation IPv4 (« ::ffff:127.0.0.1 ») → deux groupes hexadécimaux.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [w, x, y, z] = dotted.slice(1).map(Number);
    text = `${text.slice(0, dotted.index)}${((w << 8) | x).toString(16)}:${((y << 8) | z).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...tail].map((part) => parseInt(part, 16));
  return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
}

function embeddedIPv4(groups: number[]) {
  const [hi, lo] = [groups[6], groups[7]];
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

function privateIPv6(ip: string) {
  const g = ipv6Groups(ip);
  if (!g) return true; // illisible : refusé par prudence
  const zeros = (from: number, to: number) => g.slice(from, to).every((group) => group === 0);
  if (zeros(0, 8)) return true; // ::
  if (zeros(0, 7) && g[7] === 1) return true; // ::1
  if (zeros(0, 5) && g[5] === 0xffff) return privateIPv4(embeddedIPv4(g)); // IPv4 mappée
  if (zeros(0, 6)) return privateIPv4(embeddedIPv4(g)); // IPv4 compatible (obsolète)
  if (g[0] === 0x64 && g[1] === 0xff9b) return privateIPv4(embeddedIPv4(g)); // NAT64
  if (g[0] === 0x2002) return privateIPv4(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`); // 6to4
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if ((g[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // lien local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

export function isPrivateAddress(ip: string) {
  const version = isIP(ip);
  if (version === 4) return privateIPv4(ip);
  if (version === 6) return privateIPv6(ip);
  return false;
}
