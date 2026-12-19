// Numeración de las torres de una zona, la misma en el sitio y en el bot de Discord ("z1-10" = zona 1, torre 10).
// El bastión es siempre la 1; el resto se numera por filas del mapa (de arriba abajo) y dentro de cada fila de
// izquierda a derecha. Dos torres están en la misma fila si su altura difiere menos de ROW (fracción del alto).
const ROW = 0.035;

/** Devuelve las torres ordenadas, cada una con `n` (1, 2, …). No cambia el arreglo original. */
export function orderTowers(towers = []) {
  const sh = towers.filter(t => t.stronghold), rest = towers.filter(t => !t.stronghold).sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
  const rows = [];
  for (const t of rest) {
    const row = rows[rows.length - 1];
    if (row && Math.abs((t.y ?? 0) - row[0].y) < ROW) row.push(t); else rows.push([t]);
  }
  return [...sh, ...rows.flatMap(r => r.sort((a, b) => (a.x ?? 0) - (b.x ?? 0)))].map((t, i) => ({ ...t, n: i + 1 }));
}

/** "z1-10", "Z1 10", "1-10", "z1 10" -> {zone:'1', n:10}; si no, null. */
export function parseTowerCode(s) {
  const m = String(s || '').trim().match(/^z?\s*([123])\s*[-\s.:/]\s*(\d{1,2})$/i);
  return m ? { zone: m[1], n: +m[2] } : null;
}

export const towerCode = (zone, n) => `z${zone}-${n}`;
