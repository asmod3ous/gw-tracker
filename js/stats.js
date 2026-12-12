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

export const PER_WEEK = 9;

/** Semanas que cuenta un jugador en un snapshot: valor explícito, o derivado de possibleAttacks (datos antiguos). */
export function entryWeeks(e, snap, perWeek = PER_WEEK) {
  if (e?.weeks != null) return e.weeks;
  return perWeek ? Math.max(1, Math.round((snap.possibleAttacks || perWeek) / perWeek)) : 1;
}

/** Semanas por defecto de un snapshot: desde el snapshot anterior (o desde la semana 1 si es la línea base). */
export function defaultWeeks(weekNo, prev) {
  return Math.max(0, (weekNo ?? 1) - (prev?.weekNo ?? 0));
}

/**
 * Semanas activas sugeridas para un jugador que no estaba en el registro anterior (o en la línea base).
 * Si hizo muy pocos ataques frente al intervalo (<= la mitad de las fichas), se asume que entró hace poco:
 * semanas = ceil(ataques / fichas por semana), como mínimo 1. Si no, cuenta el intervalo completo.
 */
export function suggestWeeks(totalAttacks, intervalWeeks, perWeek = PER_WEEK) {
  const interval = Math.max(1, intervalWeeks);
  if (totalAttacks <= perWeek * Math.floor(interval / 2)) return Math.min(interval, Math.max(1, Math.ceil(totalAttacks / perWeek)));
  return interval;
}

/** Estimación de la semana de la temporada al cargar el primer snapshot: ataques máximos / fichas por semana. */
export function guessWeekNo(maxAttacks, perWeek = PER_WEEK) {
  return Math.max(1, Math.ceil((maxAttacks || 0) / perWeek));
}

export function computeRow(v, possible) {
  const atk = v.ow + v.od + v.ol;
  const def = v.dw + v.dd + v.dl;
  const poss = Math.max(possible || 0, atk);
  const undone = poss - atk; // fichas no usadas: cuentan como ataque no realizado = derrota
  return {
    ...v,
    atk, undone, possible: poss,
    atkWr: poss ? (v.ow + v.od / 2) / poss : null,
    defWr: def ? (v.dw + v.dd / 2) / def : null,
    participation: poss ? atk / poss : null,
  };
}

const atkOf = e => (e?.ow ?? 0) + (e?.od ?? 0) + (e?.ol ?? 0);

/**
 * "No hechos" de un jugador en un snapshot: el valor guardado (editable a mano) o, si no hay,
 * fichas del periodo (9 x semanas activas) menos los ataques hechos en ese periodo.
 */
export function entryUndone(pid, snap, prev, perWeek = PER_WEEK) {
  const e = snap.entries?.[pid];
  if (e?.undone != null) return Math.max(0, e.undone);
  const delta = atkOf(e) - atkOf(prev?.entries?.[pid]);
  return Math.max(0, perWeek * entryWeeks(e, snap, perWeek) - delta);
}

/**
 * Tabla acumulada de la temporada. Incluye retirados (los que estuvieron y ya no están en el último snapshot).
 * Posibles = ataques hechos + "no hechos" acumulados de cada periodo, así los jugadores nuevos no salen castigados.
 */
export function seasonTable(snaps, season, players, perWeek = PER_WEEK) {
  const s = sortSnapshots(snaps).filter(x => x.season === season);
  if (!s.length) return [];
  const last = s[s.length - 1];
  const acc = {};
  s.forEach((snap, idx) => {
    const prev = idx ? s[idx - 1] : null;
    for (const [pid, e] of Object.entries(snap.entries || {})) {
      const a = acc[pid] || (acc[pid] = { weeks: 0, undone: 0, first: snap.date });
      a.weeks += entryWeeks(e, snap, perWeek);
      a.undone += entryUndone(pid, snap, prev, perWeek);
      a.entry = e; a.lastDate = snap.date;
    }
  });
  return Object.entries(acc).map(([pid, a]) => {
    const v = { pid, name: players?.[pid]?.name || a.entry.name, rank: a.entry.rank, ...pick(a.entry), weeks: a.weeks,
      retired: !last.entries?.[pid], joined: a.first !== s[0].date ? a.first : null, lastDate: a.lastDate };
    return computeRow(v, atkOf(v) + a.undone);
  });
}

/** Tabla de la semana de un snapshot (diferencial vs el anterior de la misma temporada). */
export function weekTable(snaps, snap, players, perWeek = PER_WEEK) {
  const prev = previousSnapshot(snaps, snap);
  const d = diffSnapshot(snap, prev);
  return Object.entries(d).map(([pid, v]) => {
    const weeks = entryWeeks(snap.entries[pid], snap, perWeek);
    const undone = entryUndone(pid, snap, prev, perWeek);
    return { ...computeRow({ pid, ...v, name: players?.[pid]?.name || v.name, weeks }, atkOf(v) + undone), flags: v.flags };
  });
}

/** Jugadores que estaban en el snapshot anterior y ya no están en este. */
export function retiredIn(snap, prev) {
  if (!prev) return [];
  return Object.keys(prev.entries || {}).filter(pid => !snap.entries?.[pid]);
}

/** "El más malo": menor winrate de ataque; desempata más no hechos y luego más derrotas. */
export function worstPlayer(rows) {
  const r = rows.filter(x => x.atkWr != null && !x.retired);
  r.sort((a, b) => a.atkWr - b.atkWr || b.undone - a.undone || b.ol - a.ol);
  return r[0] || null;
}

/**
 * El OCR a veces lee el ícono de la estadística como dígitos pegados al número ("806 Losses" cuando era "6").
 * Si el valor es imposible (fuera de [min, max]), prueba quitando dígitos de la izquierda y devuelve el
 * primer valor que cabe (el más largo), o null si ninguno sirve.
 */
export function trimIconDigits(v, min, max) {
  const s = String(v ?? '');
  for (let i = 1; i < s.length; i++) { const c = parseInt(s.slice(i), 10); if (c >= min && c <= max) return c; }
  return null;
}

function pick(e) { const o = {}; for (const k of KEYS) o[k] = e[k] ?? 0; return o; }

/** Sábado más reciente (o hoy si es sábado), en formato YYYY-MM-DD local. */
export function lastSaturday(d = new Date()) {
  const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 1) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function toCsv(rows) {
  const head = ['Player', 'Estado', 'Rank', 'Semanas', 'Wins', 'Draw', 'Loses', 'Undone', 'D#Wins', 'D#Draw', 'D#Loses', 'Attack Winrate', 'Defense Winrate', 'Total Attacks', 'Participacion'];
  const pct = v => v == null ? '' : (v * 100).toFixed(1) + '%';
  const lines = rows.map(r => [r.name, r.retired ? 'Retirado' : 'Activo', 'S.Rank.' + (r.rank ?? ''), r.weeks ?? '', r.ow, r.od, r.ol, r.undone, r.dw, r.dd, r.dl, pct(r.atkWr), pct(r.defWr), r.atk, pct(r.participation)]);
  return [head, ...lines].map(l => l.map(c => /[",;\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n');
}
