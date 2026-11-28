// KPIs estilo liga deportiva a partir de las filas de seasonTable / weekTable. Funciones puras.
// Criterio: el VOLUMEN cuenta. Se usan ataques y defensas GANADOS relativos al mejor del clan,
// winrates suavizados por tamaño de muestra y un mínimo de volumen para competir.

/** Pesos del puntaje MVP (suman 1). Se muestran en la UI. */
export const MVP_WEIGHTS = { atkWins: 0.35, atkWr: 0.25, defWins: 0.2, defWr: 0.1, part: 0.1 };
export const MIN_VOLUME = 0.5;      // para competir: al menos 50% de los ataques del que más atacó
export const MIN_DEF_VOLUME = 0.25; // mejor defensa: al menos 25% de las defensas del que más recibió
export const SMOOTH_K = 10;         // el WR se suaviza sumando K intentos con el promedio del clan
export const BEST_VOL = 0.6;        // mejor ataque / defensa: 60% puntos (volumen) + 40% WR

const atkPts = r => r.ow + r.od / 2;
const defPts = r => r.dw + r.dd / 2;
const defTotal = r => r.dw + r.dd + r.dl;
const by = (key, ...tie) => (a, b) => { for (const k of [key, ...tie]) { const d = (typeof k === 'function' ? k(b) - k(a) : (b[k] ?? -1) - (a[k] ?? -1)); if (d) return d; } return 0; };
const top = (arr, cmp, n = 5) => [...arr].sort(cmp).slice(0, n);

/**
 * @param rows     filas de la temporada (seasonTable)
 * @param weekRows filas del último registro (weekTable) o null si no hay diferencial
 */
export function computeKpis(rows, weekRows = null) {
  const active = rows.filter(r => !r.retired);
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
  const maxOw = Math.max(1, ...active.map(r => r.ow)), maxDw = Math.max(1, ...active.map(r => r.dw));
  const maxAtk = Math.max(1, ...active.map(r => r.atk)), maxDef = Math.max(1, ...active.map(defTotal));
  const priorA = clan.atkWr ?? 0.5, priorD = clan.defWr ?? 0.3;
  const W = MVP_WEIGHTS;
  const scored = active.map(r => {
    const aWr = (atkPts(r) + SMOOTH_K * priorA) / ((r.possible || 0) + SMOOTH_K);
    const dWr = (defPts(r) + SMOOTH_K * priorD) / (defTotal(r) + SMOOTH_K);
    const aVol = r.ow / maxOw, dVol = r.dw / maxDw;
    return {
      ...r, aWr, dWr,
      mvp: 100 * (W.atkWins * aVol + W.atkWr * aWr + W.defWins * dVol + W.defWr * dWr + W.part * (r.participation ?? 0)),
      atkScore: 100 * (BEST_VOL * aVol + (1 - BEST_VOL) * aWr),
      defScore: 100 * (BEST_VOL * dVol + (1 - BEST_VOL) * dWr),
    };
  });
  const qualified = scored.filter(r => r.atk >= MIN_VOLUME * maxAtk);
  const mvpList = top(qualified, by('mvp', 'atk'));
  const atkList = top(qualified, by('atkScore', 'atk'));
  const defList = top(scored.filter(r => defTotal(r) >= MIN_DEF_VOLUME * maxDef && defTotal(r) > 0), by('defScore', defTotal));
  const winsList = top(active, by('ow', 'atkWr'));
  const wallList = top(active, by(r => r.dw + r.dd, 'defWr'));
  const perfect = active.filter(r => r.participation != null && r.participation >= 0.9999 && r.possible > 0);
  const week = weekRows ? top(weekRows.filter(r => !r.retired && r.atk >= 3), by('atkWr', 'ow', 'atk'), 3) : [];
  return { allScored: qualified, mvp: mvpList[0] || null, mvpList, bestAtk: atkList[0] || null, atkList, bestDef: defList[0] || null, defList,
    mostWins: winsList[0] || null, wall: wallList[0] || null, perfect, weekStars: week, clan, maxAtk, maxDef };
}
