// Parser puro (sin DOM): convierte las líneas del OCR de una captura de
// "Logs of all the wars you participated in this season" en filas de jugador.
// Se usa igual en el navegador y en Node (tests).

const STAT_RE = /(wins?|w[il1]ns|draw|drav|dravv|loss|lose|losses)/i;

/** Normaliza confusiones típicas del OCR en números (O->0, l/I/|->1, etc). */
export function toInt(s) {
  if (s == null) return null;
  const t = String(s).replace(/[Oo]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss](?=\d|$)/g, '5').replace(/[^0-9]/g, '');
  return t === '' ? null : parseInt(t, 10);
}

/**
 * Extrae el número que precede a la palabra clave de una línea de estadística.
 * Ej: "W 17 Wins" -> 17, "© 1Draw(s)" -> 1, "3 1 Losses" -> 1 (el "3" es el ícono).
 */
export function parseStatLine(text) {
  const m = text.match(/([0-9OoIl|]{1,3})\s*(wins?|w[il1]ns|dra[wv]+|draw\(s\)|loss\w*|lose\w*)/i);
  if (!m) return null;
  const kw = m[2].toLowerCase();
  const kind = kw.startsWith('w') ? 'w' : kw.startsWith('d') ? 'd' : 'l';
  // Si el token numérico viene pegado a basura de ícono (ej "31"), no podemos saberlo;
  // lo marca la pantalla de revisión. Tomamos el token tal cual.
  return { kind, value: toInt(m[1]) };
}

const RANK_RE = /S\s*[.,]?\s*R\s*a\s*n\s*k\s*[.,:]?\s*([0-9OoIl|]{1,2})/i;

function box(x, y, w, h) { return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }; }
function cx(b) { return (b.x0 + b.x1) / 2; }
function cy(b) { return (b.y0 + b.y1) / 2; }

/**
 * @param {{text:string,bbox:{x0,y0,x1,y1},confidence?:number}[]} lines
 * @param {number} width  ancho de la imagen (en las mismas unidades que bbox)
 * @param {number} height alto de la imagen
 * @returns {{rows: Row[], warnings: string[]}}
 */
export function parseScreenshot(lines, width, height) {
  const warnings = [];
  const L = lines
    .map(l => ({ ...l, text: (l.text || '').trim() }))
    .filter(l => l.text.length);

  // 1. Columnas a partir de los encabezados.
  const find = re => L.find(l => re.test(l.text));
  const hOff = find(/^\W*offen[sc]e\W*$/i);
  const hDef = find(/^\W*defen[sc]e\W*$/i);
  const hPar = find(/participants?/i);
  let splitOD, splitNameStats, headerBottom;
  if (hOff && hDef) {
    splitOD = (cx(hOff.bbox) + cx(hDef.bbox)) / 2;
    splitNameStats = hOff.bbox.x0 - (hDef.bbox.x0 - hOff.bbox.x0) * 0.25;
    headerBottom = Math.max(hOff.bbox.y1, hDef.bbox.y1);
  } else {
    warnings.push('No encontré los encabezados Offense/Defense; uso posiciones aproximadas.');
    splitOD = width * 0.66;
    splitNameStats = width * 0.45;
    headerBottom = height * 0.25;
  }
  if (hPar) headerBottom = Math.max(headerBottom, hPar.bbox.y1);

  const body = L.filter(l => l.bbox.y0 > headerBottom);

  // 2. Filas: cada línea "S.Rank.N" en la columna izquierda ancla un jugador.
  const rankLines = body.filter(l => cx(l.bbox) < splitNameStats && RANK_RE.test(l.text));
  const anchors = rankLines.map(r => {
    const rank = toInt(r.text.match(RANK_RE)[1]);
    // nombre: línea inmediatamente encima, alineada a la izquierda con el rango
    const tolX = width * 0.04;
    const above = body
      .filter(l => l !== r && !RANK_RE.test(l.text) && cx(l.bbox) < splitNameStats
        && Math.abs(l.bbox.x0 - r.bbox.x0) < tolX
        && l.bbox.y1 <= r.bbox.y0 + (r.bbox.y1 - r.bbox.y0) * 0.5
        && r.bbox.y0 - l.bbox.y1 < (r.bbox.y1 - r.bbox.y0) * 2.5)
      .sort((a, b) => b.bbox.y1 - a.bbox.y1)[0];
    const name = above ? cleanName(above.text) : '';
    const top = above ? above.bbox.y0 : r.bbox.y0 - (r.bbox.y1 - r.bbox.y0) * 1.5;
    const h = r.bbox.y1 - r.bbox.y0;
    return {
      name, rank,
      nameConf: above ? Math.round(above.confidence ?? 0) : 0,
      center: (top + r.bbox.y1) / 2,
      // regiones para una segunda pasada de OCR más precisa (coords de imagen)
      regions: {
        name: box(r.bbox.x0 - h * 0.4, r.bbox.y0 - h * 1.75, splitNameStats - r.bbox.x0 + h * 0.4, h * 1.75),
        off: box(splitNameStats, r.bbox.y1 - h * 3.9, splitOD - splitNameStats, h * 5.7),
        def: box(splitOD, r.bbox.y1 - h * 3.9, Math.min(width, splitOD + (splitOD - splitNameStats)) - splitOD, h * 5.7),
      },
      textHeight: h,
    };
  }).sort((a, b) => a.center - b.center);

  // separación típica entre filas
  let spacing = height * 0.16;
  if (anchors.length > 1) {
    const d = anchors.slice(1).map((a, i) => a.center - anchors[i].center).sort((a, b) => a - b);
    spacing = d[Math.floor(d.length / 2)];
  }

  // 3. Líneas de estadísticas -> fila más cercana por Y, columna por X.
  const rows = anchors.map(a => ({
    name: a.name, rank: a.rank, nameConf: a.nameConf, regions: a.regions, textHeight: a.textHeight,
    off: { w: null, d: null, l: null }, def: { w: null, d: null, l: null },
    _dist: { off: {}, def: {} }, issues: [],
  }));
  for (const l of body) {
    if (cx(l.bbox) < splitNameStats) continue;
    const s = parseStatLine(l.text);
    if (!s) continue;
    const y = cy(l.bbox);
    let best = -1, bestD = Infinity;
    anchors.forEach((a, i) => { const d = Math.abs(a.center - y); if (d < bestD) { bestD = d; best = i; } });
    if (best < 0 || bestD > spacing * 0.5) continue; // fila cortada sin nombre visible
    const side = cx(l.bbox) < splitOD ? 'off' : 'def';
    const row = rows[best];
    const prev = row._dist[side][s.kind];
    if (prev == null || bestD < prev) { row[side][s.kind] = s.value; row._dist[side][s.kind] = bestD; }
  }

  for (const r of rows) { delete r._dist; r.issues = basicIssues(r); }
  return { rows, warnings };
}

export function basicIssues(r) {
  const issues = [];
  for (const side of ['off', 'def']) for (const k of ['w', 'd', 'l'])
    if (r[side][k] == null) issues.push(`Falta ${side === 'off' ? 'ataque' : 'defensa'} ${k.toUpperCase()}`);
  if (!r.name) issues.push('Nombre no leído');
  if (r.rank == null) issues.push('Rango no leído');
  return issues;
}

/** Limpia basura del OCR alrededor del nombre (íconos, guiones, etc). Los nombres del juego no llevan espacios. */
export function cleanName(s) {
  const toks = (s || '').split(/\s+/).map(t => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{So}]+$/gu, ''))
    .filter(t => /[\p{L}\p{N}]/u.test(t));
  if (!toks.length) return '';
  // si hay un token claramente principal, usarlo; si no, unir
  const main = toks.reduce((a, b) => (b.length > a.length ? b : a));
  return main.length >= 3 && toks.length > 1 && toks.every(t => t === main || t.length <= 1) ? main : toks.join('');
}

/**
 * Une filas de varias capturas que se solapan (mismo jugador visible en dos fotos).
 * Si los números difieren, conserva la lectura sin problemas o la de mayor confianza.
 */
export function mergeRows(rowLists, sameKey = r => normalizeName(r.name)) {
  const out = new Map();
  for (const list of rowLists) for (const r of list) {
    const k = sameKey(r);
    if (!k) { out.set(Symbol(), r); continue; }
    const prev = out.get(k);
    if (!prev) { out.set(k, { ...r, seen: 1 }); continue; }
    prev.seen++;
    const better = (r.issues.length < prev.issues.length) || (r.issues.length === prev.issues.length && r.nameConf > prev.nameConf);
    const disagree = ['off', 'def'].some(s => ['w', 'd', 'l'].some(x => r[s][x] != null && prev[s][x] != null && r[s][x] !== prev[s][x]));
    const merged = better ? { ...r, off: { ...r.off }, def: { ...r.def }, seen: prev.seen } : prev;
    // completar huecos con la otra lectura
    const other = better ? prev : r;
    for (const s of ['off', 'def']) for (const x of ['w', 'd', 'l']) if (merged[s][x] == null) merged[s][x] = other[s][x];
    if (merged.rank == null) merged.rank = other.rank;
    merged.issues = basicIssues(merged);
    if (disagree && !merged.issues.includes('Lecturas distintas entre capturas')) merged.issues.push('Lecturas distintas entre capturas');
    out.set(k, merged);
  }
  return [...out.values()];
}

/** Clave de comparación de nombres: minúsculas, sin espacios ni símbolos, con confusiones OCR comunes. */
export function normalizeName(s) {
  return (s || '').normalize('NFKD').toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/0/g, 'o').replace(/[1l|i]/g, 'i').replace(/5/g, 's').replace(/8/g, 'b');
}

/** Lee el texto de una celda (varias líneas) y devuelve {w,d,l}. */
export function parseStatCell(text) {
  const out = { w: null, d: null, l: null };
  for (const line of text.split(/\n+/)) {
    const s = parseStatLine(line);
    if (s && out[s.kind] == null) out[s.kind] = s.value;
  }
  return out;
}

/**
 * Combina la lectura global (pasada 1) con la lectura por celda (pasada 2).
 * La pasada 2 gana cuando existe; si ambas leen y difieren, se marca.
 */
export function refineRow(row, { nameText, nameConf, offText, defText }) {
  const r = { ...row, off: { ...row.off }, def: { ...row.def } };
  const nm = cleanName(nameText || '');
  if (nm && (nameConf ?? 0) >= (row.nameConf ?? 0) - 5) { r.name = nm; r.nameConf = Math.round(nameConf ?? 0); }
  const conflicts = [];
  for (const [side, txt] of [['off', offText], ['def', defText]]) {
    if (txt == null) continue;
    const c = parseStatCell(txt);
    for (const k of ['w', 'd', 'l']) {
      if (c[k] == null) continue;
      if (r[side][k] != null && r[side][k] !== c[k]) conflicts.push(`${side === 'off' ? 'Ataque' : 'Defensa'} ${k.toUpperCase()}: ${r[side][k]} vs ${c[k]}`);
      r[side][k] = c[k];
    }
  }
  r.issues = basicIssues(r);
  if (conflicts.length) r.issues.push('OCR dudoso: ' + conflicts.join(', '));
  return r;
}
