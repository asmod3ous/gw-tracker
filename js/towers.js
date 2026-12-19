// Nombres de las torres de una zona, los mismos en el sitio y en el bot de Discord (siempre en inglés):
//   zonas  A = Left, B = Mid, C = Right   (internamente siguen siendo '1', '2', '3')
//   Amain  el bastión (candado, al centro)
//   AF1    la fortaleza de más a la derecha (la "fort2" del juego) · AF2 la otra (la "fort1" del juego)
//   A1…A7  las torres normales por filas, de arriba abajo, y cada fila de izquierda a derecha
// Una fila: torres cuya altura en el mapa difiere menos de ROW (8% del alto) de la anterior de la misma fila.
// El nombre NO se guarda: se calcula por posición, así que las capturas y calls (que apuntan al id de la torre)
// nunca cambian de torre. El formato viejo "z1-5" (bastión = 1, luego todas por filas) se acepta como alias.
const ROW = 0.08, LEGACY_ROW = 0.035;
export const ZONE_LETTER = { 1: 'A', 2: 'B', 3: 'C' };
export const ZONE_NAME = { 1: 'Left', 2: 'Mid', 3: 'Right' };
const LETTER_ZONE = { A: '1', B: '2', C: '3', L: '1', M: '2', R: '3' };
/** "Left (A)" */
export const zoneTitle = z => `${ZONE_NAME[z]} (${ZONE_LETTER[z]})`;
export const towerCode = (zone, label) => `${ZONE_LETTER[zone] || '?'}${label}`;

function byRows(list, tol) {
  const sorted = [...list].sort((a, b) => (a.y ?? 0) - (b.y ?? 0)), rows = [];
  let prev = null;
  for (const t of sorted) {
    if (prev != null && Math.abs((t.y ?? 0) - prev) < tol) rows[rows.length - 1].push(t); else rows.push([t]);
    prev = t.y ?? 0;
  }
  return rows.flatMap(r => r.sort((a, b) => (a.x ?? 0) - (b.x ?? 0)));
}

/**
 * Torres ordenadas (main, F1, F2, 1…7) con `label` ('main', 'F1', '3'…) y `code` ('Amain', 'AF1', 'A3'…).
 * Sin zona, `code` queda igual a `label`. No cambia el arreglo original.
 */
export function orderTowers(towers = [], zone) {
  const main = towers.filter(t => t.stronghold);
  const forts = towers.filter(t => t.fort && !t.stronghold).sort((a, b) => (b.x ?? 0) - (a.x ?? 0)); // la de la derecha es F1
  const rest = byRows(towers.filter(t => !t.stronghold && !t.fort), ROW);
  const out = [...main.map((t, i) => ({ ...t, label: i ? 'main' + (i + 1) : 'main' })), ...forts.map((t, i) => ({ ...t, label: 'F' + (i + 1) })), ...rest.map((t, i) => ({ ...t, label: String(i + 1) }))];
  return out.map(t => ({ ...t, code: zone ? towerCode(zone, t.label) : t.label }));
}

/** Orden viejo (z1-1 = bastión, luego todas por filas), solo para aceptar códigos viejos. */
export function legacyOrder(towers = []) {
  return [...towers.filter(t => t.stronghold), ...byRows(towers.filter(t => !t.stronghold), LEGACY_ROW)];
}

/**
 * "A3", "a 3", "AF1", "af-2", "Amain", "A main", "Left 3", "Mid F1" -> {zone:'1', label:'3'|'F1'|'main'}
 * Formato viejo "z1-5", "1-5" -> {zone:'1', legacy:5}. Si no se entiende, null.
 */
export function parseTowerCode(s) {
  const str = String(s || '').trim();
  let m = str.match(/^z?\s*([123])\s*[-\s.:/]\s*(\d{1,2})$/i);
  if (m) return { zone: m[1], legacy: +m[2] };
  m = str.match(/^(left|mid|middle|right|[abclmr])\s*[-\s.:/]?\s*(main|sh|stronghold|bastion|f(?:ort)?\s*[12]|\d{1,2})$/i);
  if (!m) return null;
  const zl = m[1].toUpperCase(), zone = LETTER_ZONE[zl[0]] || null;
  if (!zone) return null;
  const tail = m[2].toLowerCase().replace(/\s+/g, '');
  const label = /^(main|sh|stronghold|bastion)$/.test(tail) ? 'main' : /^f/.test(tail) ? 'F' + tail.slice(-1) : String(+tail);
  return { zone, label };
}

/** Busca la torre de un código ya interpretado en las torres de su zona. */
export function findTower(towers, parsed) {
  if (!parsed) return null;
  if (parsed.legacy) { const t = legacyOrder(towers)[parsed.legacy - 1]; return t ? orderTowers(towers, parsed.zone).find(o => o.id === t.id) : null; }
  return orderTowers(towers, parsed.zone).find(t => t.label === parsed.label) || null;
}
