// Cálculos: diferenciales semanales y tablas equivalentes a la planilla.
// Convención de la planilla:
//   winrate ataque  = (W + D/2) / (W + D + L + no hechos)
//   winrate defensa = (W + D/2) / (W + D + L)
//   participación   = ataques hechos / ataques posibles

export const KEYS = ['ow', 'od', 'ol', 'dw', 'dd', 'dl'];

export function sortSnapshots(snaps) {
  return [...snaps].sort((a, b) => a.date.localeCompare(b.date));
}

/** Snapshot anterior de la misma temporada, o null. */
export function previousSnapshot(snaps, snap) {
  const s = sortSnapshots(snaps).filter(x => x.season === snap.season && x.date < snap.date);
  return s.length ? s[s.length - 1] : null;
}

/**
 * Diferencial entre dos snapshots acumulados.
 * Devuelve { [playerId]: {ow..dl, rank, name, flags:[]} }
 */
export function diffSnapshot(snap, prev) {
  const out = {};
  for (const [pid, e] of Object.entries(snap.entries || {})) {
    const p = prev?.entries?.[pid];
    const d = { name: e.name, rank: e.rank, flags: [] };
    for (const k of KEYS) {
      const v = (e[k] ?? 0) - (p ? (p[k] ?? 0) : 0);
      d[k] = v;
      if (v < 0) d.flags.push('baja');
    }
    if (!p && prev) d.flags.push('nuevo');
    out[pid] = d;
  }
  return out;
}

/** Ataques posibles de cada jugador en una temporada, sumando los periodos en que aparece. */
export function possibleBySeason(snaps, season) {
  const res = {};
  for (const s of sortSnapshots(snaps).filter(x => x.season === season))
    for (const pid of Object.keys(s.entries || {}))
      res[pid] = (res[pid] || 0) + (s.possibleAttacks || 0);
  return res;
}

export function computeRow(v, possible) {
  const atk = v.ow + v.od + v.ol;
  const def = v.dw + v.dd + v.dl;
  const poss = Math.max(possible || 0, atk);
  const undone = poss - atk;
  return {
    ...v,
    atk, undone, possible: poss,
    atkWr: poss ? (v.ow + v.od / 2) / poss : null,
    defWr: def ? (v.dw + v.dd / 2) / def : null,
    participation: poss ? atk / poss : null,
  };
}

/** Tabla acumulada de la temporada (último snapshot de esa temporada). */
export function seasonTable(snaps, season, players) {
  const s = sortSnapshots(snaps).filter(x => x.season === season);
  if (!s.length) return [];
  const last = s[s.length - 1];
  const poss = possibleBySeason(snaps, season);
  return Object.entries(last.entries).map(([pid, e]) => computeRow({ pid, name: players?.[pid]?.name || e.name, rank: e.rank, ...pick(e) }, poss[pid]));
}

/** Tabla de la semana de un snapshot (diferencial vs el anterior). */
export function weekTable(snaps, snap, players) {
  const prev = previousSnapshot(snaps, snap);
  const d = diffSnapshot(snap, prev);
  return Object.entries(d).map(([pid, v]) => ({ ...computeRow({ pid, ...v, name: players?.[pid]?.name || v.name }, snap.possibleAttacks), flags: v.flags }));
}

/** "El más malo": menor winrate de ataque; desempata más no hechos y luego más derrotas. */
export function worstPlayer(rows) {
  const r = rows.filter(x => x.atkWr != null);
  r.sort((a, b) => a.atkWr - b.atkWr || b.undone - a.undone || b.ol - a.ol);
  return r[0] || null;
}

function pick(e) { const o = {}; for (const k of KEYS) o[k] = e[k] ?? 0; return o; }

/** Sábado más reciente (o hoy si es sábado), en formato YYYY-MM-DD local. */
export function lastSaturday(d = new Date()) {
  const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 1) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function toCsv(rows) {
  const head = ['Player', 'Rank', 'Wins', 'Draw', 'Loses', 'Undone', 'D#Wins', 'D#Draw', 'D#Loses', 'Attack Winrate', 'Defense Winrate', 'Total Attacks', 'Participacion'];
  const pct = v => v == null ? '' : (v * 100).toFixed(1) + '%';
  const lines = rows.map(r => [r.name, 'S.Rank.' + (r.rank ?? ''), r.ow, r.od, r.ol, r.undone, r.dw, r.dd, r.dl, pct(r.atkWr), pct(r.defWr), r.atk, pct(r.participation)]);
  return [head, ...lines].map(l => l.map(c => /[",;\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n');
}
