// KPIs estilo liga deportiva a partir de las filas de seasonTable / weekTable. Funciones puras.

/** Pesos del puntaje MVP (suman 1). Se muestran en la UI. */
export const MVP_WEIGHTS = { atk: 0.55, part: 0.25, def: 0.2 };
export const MIN_PARTICIPATION = 0.5; // mínimo de participación para ser MVP / mejor ataque
export const MIN_DEFENSES = 5;        // mínimo de defensas recibidas para ser mejor defensa

export const mvpScore = r => 100 * (MVP_WEIGHTS.atk * (r.atkWr ?? 0) + MVP_WEIGHTS.part * (r.participation ?? 0) + MVP_WEIGHTS.def * (r.defWr ?? 0));
const defTotal = r => r.dw + r.dd + r.dl;
const by = (key, ...tie) => (a, b) => { for (const k of [key, ...tie]) { const d = (typeof k === 'function' ? k(b) - k(a) : (b[k] ?? -1) - (a[k] ?? -1)); if (d) return d; } return 0; };
const top = (arr, cmp, n = 5) => [...arr].sort(cmp).slice(0, n);

/**
 * @param rows     filas de la temporada (seasonTable)
 * @param weekRows filas del último registro (weekTable) o null si no hay diferencial
 */
export function computeKpis(rows, weekRows = null) {
  const active = rows.filter(r => !r.retired);
  const qualified = active.filter(r => (r.participation ?? 0) >= MIN_PARTICIPATION);
  const sc = r => mvpScore(r);
  const mvpList = top(qualified.map(r => ({ ...r, mvp: sc(r) })), by('mvp', 'atk'));
  const atkList = top(qualified, by('atkWr', 'ow', 'atk'));
  const defList = top(active.filter(r => defTotal(r) >= MIN_DEFENSES), by('defWr', defTotal));
  const winsList = top(active, by('ow', 'atkWr'));
  const wallList = top(active, by(r => r.dw + r.dd, 'defWr'));
  const perfect = active.filter(r => r.participation != null && r.participation >= 0.9999 && r.possible > 0);
  const week = weekRows
    ? top(weekRows.filter(r => !r.retired && r.atk >= 3), by('atkWr', 'ow', 'atk'), 3)
    : [];
  const sum = k => active.reduce((s, r) => s + (r[k] || 0), 0);
  const possible = active.reduce((s, r) => s + (r.possible || 0), 0);
  const defs = sum('dw') + sum('dd') + sum('dl');
  const clan = {
    players: active.length, retired: rows.length - active.length,
    attacks: sum('atk'), wins: sum('ow'), draws: sum('od'), losses: sum('ol'), undone: sum('undone'),
    atkWr: possible ? (sum('ow') + sum('od') / 2) / possible : null,
    defWr: defs ? (sum('dw') + sum('dd') / 2) / defs : null,
    participation: possible ? sum('atk') / possible : null,
  };
  return { mvp: mvpList[0] || null, mvpList, bestAtk: atkList[0] || null, atkList, bestDef: defList[0] || null, defList,
    mostWins: winsList[0] || null, wall: wallList[0] || null, perfect, weekStars: week, clan };
}
