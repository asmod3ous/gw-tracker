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
    // rebase: el registro anterior de este jugador estaba mal leído; esta carga es su nueva base (acumulado desde la semana 1)
    const p = e.rebase ? null : prev?.entries?.[pid];
    // también sin registro anterior: su acumulado es de toda la temporada (p. ej. antes se leyó con otro nombre)
    const d = { name: e.name, rank: e.rank, flags: e.rebase && prev ? ['rebase'] : [] };
    for (const k of KEYS) {
      const v = (e[k] ?? 0) - (p ? (p[k] ?? 0) : 0);
      d[k] = v;
      if (v < 0) d.flags.push('baja');
    }
    if (!p && prev && !e.rebase) d.flags.push('nuevo');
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
  const delta = atkOf(e) - (e?.rebase ? 0 : atkOf(prev?.entries?.[pid]));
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
      if (e.rebase) { a.weeks = 0; a.undone = 0; } // su acumulado se rehízo en este registro: lo anterior no cuenta
      a.weeks += entryWeeks(e, snap, perWeek);
      a.undone += entryUndone(pid, snap, prev, perWeek);
      if (a.joinWeek == null || e.rebase) a.joinWeek = joinWeekOf(e, snap, perWeek);
      a.entry = e; a.lastDate = snap.date;
    }
  });
  return Object.entries(acc).map(([pid, a]) => {
    const v = { pid, name: players?.[pid]?.name || a.entry.name, rank: a.entry.rank, ...pick(a.entry), weeks: a.weeks,
      retired: !last.entries?.[pid], joined: a.first !== s[0].date ? a.first : null, joinWeek: a.joinWeek, lastDate: a.lastDate };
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

/** Semanas completas entre dos fechas YYYY-MM-DD (redondeado, mínimo 0). */
export function weeksBetween(a, b) {
  const t = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a || '') || !/^\d{4}-\d{2}-\d{2}$/.test(b || '')) return null;
  return Math.max(0, Math.round((t(b) - t(a)) / 864e5 / 7));
}

/**
 * Semana sugerida para una carga nueva: la anterior + las semanas que pasaron según las fechas
 * (si falta una semana de capturas, no se asume +1: el periodo cubre las dos y las fichas cuadran).
 */
export function nextWeekNo(prev, date) {
  if (!prev) return null;
  const gap = weeksBetween(prev.date, date);
  return (prev.weekNo ?? 0) + Math.max(1, gap ?? 1);
}

/**
 * Cambia la semana (weekNo) de un registro guardado y recalcula lo que depende del intervalo:
 * fichas posibles, semanas de cada jugador y "no hechos" automáticos (los editados a mano se respetan).
 * También hay que pasar el registro siguiente por aquí (con su propio weekNo) porque su intervalo cambia.
 */
export function reweekSnapshot(snap, prev, weekNo, perWeek = PER_WEEK, oldPrevWeekNo = prev?.weekNo) {
  const oldInt = Math.max(1, (snap.weekNo ?? 1) - (oldPrevWeekNo ?? 0));
  const newInt = Math.max(1, weekNo - (prev?.weekNo ?? 0));
  const entries = {};
  for (const [pid, e] of Object.entries(snap.entries || {})) {
    if (e.rebase) { // base rehecha: cuenta desde la semana 1
      const n = { ...e, weeks: weekNo };
      if (e.undone == null || e.undone === Math.max(0, perWeek * entryWeeks(e, snap, perWeek) - atkOf(e))) n.undone = Math.max(0, perWeek * weekNo - atkOf(e));
      entries[pid] = n; continue;
    }
    const p = prev?.entries?.[pid];
    const delta = atkOf(e) - atkOf(p);
    const oldWeeks = entryWeeks(e, snap, perWeek);
    // quien ya estaba cuenta el intervalo completo; quien entró conserva sus semanas (como máximo el intervalo)
    const weeks = !prev || p ? (oldWeeks >= oldInt ? newInt : Math.min(oldWeeks, newInt)) : Math.min(oldWeeks, newInt);
    const autoOld = p || !prev ? Math.max(0, perWeek * oldWeeks - delta) : 0;
    const n = { ...e, weeks };
    if (e.undone == null || e.undone === autoOld) n.undone = p || !prev ? Math.max(0, perWeek * weeks - delta) : (e.undone ?? 0);
    entries[pid] = n;
  }
  return { date: snap.date, season: snap.season, weekNo, possibleAttacks: perWeek * newInt, entries };
}

/** Jugadores con exactamente los mismos 6 números (y no todo en cero): típico de una fila leída dos veces. */
export function sameStatsGroups(items, get = (it, k) => it[k]) {
  const groups = new Map();
  for (const it of items) {
    const v = KEYS.map(k => get(it, k));
    if (v.some(x => x == null) || v.every(x => !x) || v.reduce((a, b) => a + b, 0) < 10) continue;
    const key = v.join('/');
    groups.set(key, [...(groups.get(key) || []), it]);
  }
  return [...groups.values()].filter(g => g.length > 1);
}

/**
 * Une dos jugadores (uno creado por un nombre mal leído): las entradas de `srcId` pasan a `dstId` en todos los
 * registros. Si los dos aparecen en el mismo registro no se puede (serían dos personas): devuelve conflicts.
 * Recalcula semanas y no hechos de las entradas de `dstId` cuyo registro anterior cambió de "nuevo" a "conocido",
 * así quien quedó como nuevo por el nombre mal leído vuelve a contar el intervalo completo.
 * @returns {{changed: object[], conflicts: string[]}} changed = registros modificados (copias) listos para guardar.
 */
export function mergePlayerSnapshots(snaps, srcId, dstId, dstName, perWeek = PER_WEEK) {
  const all = sortSnapshots(snaps);
  const conflicts = all.filter(s => s.entries?.[srcId] && s.entries?.[dstId]).map(s => s.date);
  if (conflicts.length || srcId === dstId) return { changed: [], conflicts };
  const before = new Map(all.map(s => [s.date, s]));
  const after = all.map(s => {
    if (!s.entries?.[srcId]) return s;
    const entries = { ...s.entries };
    entries[dstId] = { ...entries[srcId], name: dstName ?? entries[srcId].name };
    delete entries[srcId];
    return { ...s, entries };
  });
  const changed = new Set(after.filter((s, i) => s !== all[i]).map(s => s.date));
  for (let i = 0; i < after.length; i++) {
    const s = after[i], e = s.entries?.[dstId];
    if (!e) continue;
    const prevA = previousSnapshot(after, s), prevB = previousSnapshot(all, before.get(s.date));
    const wasSrc = !!before.get(s.date).entries?.[srcId];
    const knownNow = !!prevA?.entries?.[dstId], knownBefore = !!prevB?.entries?.[wasSrc ? srcId : dstId];
    if (!prevA || !knownNow || knownBefore) continue;
    // antes contaba como nuevo (semanas sugeridas, no hechos = 0) o como base desde la semana 1 por no tener
    // registro anterior; ahora lo tiene: intervalo completo y diferencial contra ese registro
    const { rebase, joinWeek, ...rest } = e;
    const weeks = defaultWeeks(s.weekNo, prevA);
    const delta = atkOf(e) - atkOf(prevA.entries[dstId]);
    after[i] = { ...s, entries: { ...s.entries, [dstId]: { ...rest, weeks, ...(e.undoneManual ? {} : { undone: Math.max(0, perWeek * weeks - delta) }) } } };
    changed.add(s.date);
  }
  return { changed: after.filter(s => changed.has(s.date)), conflicts: [] };
}

/** Semana de la temporada según los datos: quien hizo todos sus ataques marca la semana (63 ataques ÷ 9 = semana 7). */
export function dataWeekNo(entries, perWeek = PER_WEEK) {
  const max = topAttacks(Object.values(entries || {}).map(atkOf));
  return perWeek && max ? Math.ceil(max / perWeek) : null;
}

/**
 * Ataques del que más hizo, sin fiarse de una sola fila: el segundo valor más alto (con 2+ filas), porque un
 * ícono leído como dígito ("57" en vez de "7") en una fila no debe inflar la semana.
 */
export function topAttacks(values) {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => b - a);
  return v.length > 1 ? v[1] : v[0] ?? 0;
}

/**
 * Semana sugerida para una carga con registro anterior: la que dicen los ataques si es mayor que la anterior
 * (así no importa cuántas semanas se saltaron entre cargas), si no la que dice la fecha.
 */
export function suggestWeekNo(prev, date, byData) {
  return byData && byData > (prev?.weekNo ?? 0) ? byData : nextWeekNo(prev, date);
}

/** Semana en que el jugador entró (o desde la que cuenta, si su base se rehízo), según su entrada en un registro. */
export function joinWeekOf(e, snap, perWeek = PER_WEEK) {
  if (e?.joinWeek != null) return e.joinWeek;
  return Math.max(1, (snap.weekNo ?? 1) - entryWeeks(e, snap, perWeek) + 1);
}

/**
 * Semana de entrada por defecto de alguien que no estaba en el registro anterior: el inicio del periodo (lo que le
 * falte cuenta como no hecho). Si sus ataques no caben, la más tardía posible según ellos (como mínimo estuvo ahí).
 * @returns {{week:number, forced:boolean, byAttacks:number}} byAttacks = sugerencia "entró cuando sus ataques lo dicen".
 */
export function defaultJoinWeek(atk, weekNo, prevWeekNo, perWeek = PER_WEEK) {
  const start = (prevWeekNo ?? 0) + 1;
  const byAttacks = Math.max(1, weekNo - Math.max(1, Math.ceil(atk / perWeek)) + 1);
  return byAttacks < start ? { week: byAttacks, forced: true, byAttacks } : { week: Math.min(start, weekNo), forced: false, byAttacks };
}

/**
 * Rehace los registros de una temporada con el acumulado del juego como verdad: N° de semana según los ataques
 * (como mínimo el anterior + 1), semanas de cada jugador y no hechos automáticos. No borra nada. Respeta los no
 * hechos editados a mano (undoneManual) y la semana de entrada marcada (joinWeek); a quien no la tiene se le deja
 * la que tenía, como mínimo la que exigen sus ataques. Devuelve los registros que cambian, en orden.
 */
export function recalcSeason(snaps, season, perWeek = PER_WEEK) {
  const s = sortSnapshots(snaps).filter(x => x.season === season);
  const out = [];
  let prev = null;
  for (const snap of s) {
    const dw = dataWeekNo(snap.entries, perWeek);
    const weekNo = Math.min(60, Math.max((prev?.weekNo ?? 0) + 1, dw ?? snap.weekNo ?? 1));
    const interval = weekNo - (prev?.weekNo ?? 0);
    const entries = {};
    for (const [pid, e] of Object.entries(snap.entries || {})) {
      const p = e.rebase ? null : prev?.entries?.[pid];
      const delta = atkOf(e) - atkOf(p);
      let weeks, joinWeek = e.joinWeek;
      if (p) weeks = interval;
      else if (e.rebase) weeks = weekNo; // base rehecha: toda la temporada
      else {
        // sin registro anterior (base, base rehecha o nuevo): desde su semana de entrada
        const need = perWeek ? Math.ceil(atkOf(e) / perWeek) : 1;
        const had = e.joinWeek != null ? weekNo - e.joinWeek + 1 : entryWeeks(e, snap, perWeek);
        weeks = Math.min(weekNo, Math.max(1, need, had));
        if (joinWeek != null) joinWeek = weekNo - weeks + 1;
      }
      const n = { ...e, weeks };
      if (joinWeek != null) n.joinWeek = joinWeek;
      if (!e.undoneManual) n.undone = Math.max(0, perWeek * weeks - delta);
      entries[pid] = n;
    }
    const upd = { date: snap.date, season: snap.season, weekNo, possibleAttacks: perWeek * interval, entries };
    const same = JSON.stringify(upd) === JSON.stringify({ date: snap.date, season: snap.season, weekNo: snap.weekNo, possibleAttacks: snap.possibleAttacks, entries: snap.entries });
    if (!same) out.push(upd);
    prev = upd;
  }
  return out;
}
