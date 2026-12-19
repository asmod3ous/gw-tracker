// Parser puro (sin DOM): convierte las líneas del OCR de una captura de
// "Logs of all the wars you participated in this season" en filas de jugador.
// Se usa igual en el navegador y en Node (tests).

/** Normaliza confusiones típicas del OCR en números (O->0, l/I/|->1, etc). */
export function toInt(s) {
  if (s == null) return null;
  const t = String(s).replace(/[Oo]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss](?=\d|$)/g, '5').replace(/[^0-9]/g, '');
  return t === '' ? null : parseInt(t, 10);
}

const KIND_RES = [ // palabras de cada estadística en varios idiomas del cliente del juego
  ['w', /^(w[il1]ns?|victor|vitor|vit[oó]r|gagn|sieg|승)/i],
  ['d', /^(dra[wv]|empat|[eé]gal|unentschieden|remis|무)/i],
  ['l', /^(loss|lose|derrot|perd|d[eé]fait|niederl|패)/i],
];
const NUMWORD_RE = /([0-9OoIl|]{1,3})\s*([A-Za-zÀ-ÿ가-힣][A-Za-zÀ-ÿ가-힣()]{1,})/;

/**
 * Lee una línea de estadística: devuelve el número y, si se reconoce la palabra (en cualquier idioma), su tipo.
 * Ej: "W 17 Wins" -> {value:17, kind:'w'}, "© 1Draw(s)" -> 1/d, "3 1 Losses" -> 1/l (el "3" es el ícono),
 * "5 Empate(s)" -> 5/d, y con una palabra desconocida -> kind null (se asigna por orden).
 */
/**
 * Repara número y palabra pegados cuando el OCR convierte la primera letra en dígito
 * (pasa con capturas reenviadas por WhatsApp, que llegan reducidas a ~1280 px):
 * "2 0raw(s)"/"20raw(s)" -> "2 Draw(s)" (la D leída como 0), "0105565"/"0losses" -> "0 Losses"
 * ("Losses" leído como dígitos 1-0-5-5-6-5). El número es siempre el más corto que deja la palabra completa.
 */
export function fixGluedWord(text) {
  return (text || '')
    .replace(/([0-9OoIl|]{1,3}?)\s*[0O](raw)/, '$1 D$2')
    .replace(/([0-9OoIl|]{1,3}?)\s*[1lIL|][o0O][s5S$][s5S$][eE6][s5S$](?![A-Za-z0-9]).*$/, '$1 Losses');
}

export function parseNumWord(text) {
  const m = fixGluedWord(text).match(NUMWORD_RE);
  if (!m) return null;
  const kind = (KIND_RES.find(([, re]) => re.test(m[2])) || [null])[0];
  return { kind, value: toInt(m[1]) };
}
export function parseStatLine(text) {
  const s = parseNumWord(text);
  return s && s.kind ? s : null;
}

const RANK_RE = /S\s*[.,]?\s*R\s*a\s*n\s*k\s*[.,:]?\s*([0-9OoIl|]{1,2})/i;
const HDR_OFF = /^\W*(offen[sc]e|ataques?|ofens\w*|attaque|angriff|공격|攻撃)\W*$/i;
const HDR_DEF = /^\W*(defen[sc]e|defesa|d[eé]fense|verteidigung|방어|防御)\W*$/i;
const HDR_PAR = /(participants?|participantes?|participants|teilnehmer|참가)/i;

function box(x, y, w, h) { return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }; }
function cx(b) { return (b.x0 + b.x1) / 2; }
function cy(b) { return (b.y0 + b.y1) / 2; }
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Deduce las columnas a partir del diseño cuando la captura no trae los encabezados (p. ej. solo la lista recortada). */
function inferColumns(L, width) {
  const ranks = L.filter(l => RANK_RE.test(l.text));
  if (!ranks.length) return null;
  const h = median(ranks.map(r => r.bbox.y1 - r.bbox.y0));
  const rankX1 = median(ranks.map(r => r.bbox.x1));
  const stat = L.filter(l => !RANK_RE.test(l.text) && l.bbox.x0 > rankX1 + h * 0.5 && NUMWORD_RE.test(l.text));
  let splitNameStats = rankX1 + h * 3, splitOD = splitNameStats + (width - splitNameStats) / 2, ok = false;
  if (stat.length >= 2) {
    splitNameStats = Math.min(...stat.map(l => l.bbox.x0)) - h * 0.8;
    const xs = stat.map(cx).sort((a, b) => a - b);
    let bestGap = 0, at = null;
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > bestGap) { bestGap = xs[i] - xs[i - 1]; at = (xs[i] + xs[i - 1]) / 2; }
    if (at != null && bestGap > h * 2.5) { splitOD = at; ok = true; }
  }
  return { splitNameStats: Math.max(splitNameStats, rankX1 + h * 0.5), splitOD, ok };
}

/**
 * @param {{text:string,bbox:{x0,y0,x1,y1},confidence?:number}[]} lines
 * @param {number} width  ancho de la imagen (en las mismas unidades que bbox)
 * @param {number} height alto de la imagen
 * @returns {{rows: Row[], warnings: string[], info: object}}
 */
export function parseScreenshot(lines, width, height) {
  const warnings = [];
  const L = lines
    .map(l => ({ ...l, text: (l.text || '').trim() }))
    .filter(l => l.text.length);

  // 1. Columnas: por los encabezados (Offense/Defense y equivalentes) o, si no están, deducidas del diseño.
  const find = re => L.find(l => re.test(l.text));
  const hOff = find(HDR_OFF);
  const hDef = find(HDR_DEF);
  const hPar = find(HDR_PAR);
  let splitOD, splitNameStats, headerBottom = -Infinity, columns = 'encabezados';
  if (hOff && hDef) {
    splitOD = (cx(hOff.bbox) + cx(hDef.bbox)) / 2;
    splitNameStats = hOff.bbox.x0 - (hDef.bbox.x0 - hOff.bbox.x0) * 0.25;
    headerBottom = Math.max(hOff.bbox.y1, hDef.bbox.y1);
  } else {
    const inf = inferColumns(L, width);
    if (inf) { ({ splitNameStats, splitOD } = inf); columns = inf.ok ? 'deducidas' : 'aproximadas'; }
    else { splitOD = width * 0.66; splitNameStats = width * 0.45; columns = 'fijas'; }
    if (columns === 'fijas') warnings.push('No encontré los encabezados ni pude deducir las columnas; las posiciones son aproximadas. Revisa los números.');
    // solo se descarta lo que esté por encima de un encabezado realmente detectado
    for (const h of [hOff, hDef].filter(Boolean)) headerBottom = Math.max(headerBottom, h.bbox.y1);
  }
  if (hPar) headerBottom = Math.max(headerBottom, hPar.bbox.y1);

  const body = L.filter(l => l.bbox.y0 > headerBottom);

  // 2. Filas: cada línea "S.Rank.N" en la columna izquierda ancla un jugador.
  const rankLines0 = body.filter(l => cx(l.bbox) < splitNameStats && RANK_RE.test(l.text));
  // A veces el OCR pega un trozo del avatar al rango ("J S.Rank.20"): la caja sale más alta y más a la izquierda,
  // y los recortes de esa fila se agrandan hasta tomar los números de la fila de arriba. Se ajusta a la mediana.
  const medH = median(rankLines0.map(l => l.bbox.y1 - l.bbox.y0));
  const medX0 = median(rankLines0.map(l => l.bbox.x0));
  const rankLines = rankLines0.map(l => {
    const b = { ...l.bbox };
    if (b.y1 - b.y0 > medH * 1.3) b.y0 = b.y1 - medH;
    if (medX0 - b.x0 > medH * 1.2) b.x0 = medX0;
    return { ...l, bbox: b };
  });
  const tolX = width * 0.04;
  const nameAbove = r => body
      .filter(l => l !== r && !RANK_RE.test(l.text) && cx(l.bbox) < splitNameStats
        && Math.abs(l.bbox.x0 - r.bbox.x0) < tolX
        // un trozo del avatar leído como texto ("4" sobre el engranaje del marco) no es el nombre: muy alto o de 1 carácter
        && l.bbox.y1 - l.bbox.y0 <= medH * 1.6 && [...cleanName(l.text)].length >= 2
        && l.bbox.y1 <= r.bbox.y0 + (r.bbox.y1 - r.bbox.y0) * 0.5
        && r.bbox.y0 - l.bbox.y1 < (r.bbox.y1 - r.bbox.y0) * 2.5)
      .sort((a, b) => b.bbox.y1 - a.bbox.y1)[0];
  // Fila sin "S.Rank" leído (el OCR lo pegó al avatar o no lo vio): si hay un nombre alineado con los demás,
  // sin rango debajo y con números a su altura, se crea el ancla igual (rango sin leer, se escribe en la revisión).
  if (rankLines.length >= 2) {
    const used = new Set(rankLines.map(nameAbove).filter(Boolean));
    const gap = median(rankLines.map(r => { const a = nameAbove(r); return a ? r.bbox.y0 - a.bbox.y1 : null; }).filter(v => v != null));
    const medX1 = median(rankLines.map(l => l.bbox.x1));
    for (const l of body) {
      if (used.has(l) || RANK_RE.test(l.text) || cx(l.bbox) >= splitNameStats || Math.abs(l.bbox.x0 - medX0) > medH * 0.6) continue;
      if (!cleanName(l.text) || l.bbox.y1 - l.bbox.y0 > medH * 1.5) continue;
      const y0 = l.bbox.y1 + (gap || medH * 0.3), y1 = y0 + medH;
      if (y1 > height || rankLines.some(r => Math.abs(cy(r.bbox) - (y0 + y1) / 2) < medH * 2)) continue;
      const stats = body.filter(s => cx(s.bbox) > splitNameStats && Math.abs(cy(s.bbox) - l.bbox.y1) < medH * 2.5 && parseNumWord(s.text)?.value != null);
      if (stats.length < 2) continue;
      rankLines.push({ text: '', synthetic: true, bbox: { x0: medX0, x1: medX1, y0, y1 } });
    }
  }
  const anchors = rankLines.map(r => {
    const rank = r.synthetic ? null : toInt(r.text.match(RANK_RE)[1]);
    // nombre: línea inmediatamente encima, alineada a la izquierda con el rango
    const above = nameAbove(r);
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
  } else if (anchors.length === 1) spacing = anchors[0].textHeight * 6.5;

  // 3. Líneas de estadísticas -> fila más cercana por Y, columna por X.
  //    Se lee por palabra clave (en varios idiomas); si la palabra no se reconoce, por orden: Victorias, Empates, Derrotas.
  const rows = anchors.map(a => ({
    name: a.name, rank: a.rank, nameConf: a.nameConf, regions: a.regions, textHeight: a.textHeight,
    off: { w: null, d: null, l: null }, def: { w: null, d: null, l: null },
    _dist: { off: {}, def: {} }, _cands: { off: [], def: [] }, issues: [],
  }));
  for (const l of body) {
    if (cx(l.bbox) < splitNameStats) continue;
    const s = parseNumWord(l.text);
    if (!s || s.value == null) continue;
    const y = cy(l.bbox);
    let best = -1, bestD = Infinity;
    anchors.forEach((a, i) => { const d = Math.abs(a.center - y); if (d < bestD) { bestD = d; best = i; } });
    if (best < 0 || bestD > spacing * 0.5) continue; // fila cortada sin nombre visible
    const side = cx(l.bbox) < splitOD ? 'off' : 'def';
    const row = rows[best];
    row._cands[side].push({ y, value: s.value });
    if (!s.kind) continue;
    const prev = row._dist[side][s.kind];
    if (prev == null || bestD < prev) { row[side][s.kind] = s.value; row._dist[side][s.kind] = bestD; }
  }
  for (const r of rows) {
    for (const side of ['off', 'def']) {
      const c = r._cands[side].sort((a, b) => a.y - b.y);
      if (c.length === 3) ['w', 'd', 'l'].forEach((k, i) => { if (r[side][k] == null) r[side][k] = c[i].value; });
    }
    delete r._dist; delete r._cands; r.issues = basicIssues(r);
  }
  const info = { columns, headers: !!(hOff && hDef), rankLines: rankLines.length, lines: L.length, splitOD: Math.round(splitOD), splitNameStats: Math.round(splitNameStats), textHeight: Math.round(median(anchors.map(a => a.textHeight))) };
  return { rows, warnings, info };
}

/** Escala que lleva el texto detectado a ~46 px de alto (el rango óptimo del OCR); null si ya está bien. */
export function correctedScale(info, S, target = 46) {
  const h = info?.textHeight;
  if (!h) return null;
  const f = target / h;
  return f > 0.75 && f < 1.35 ? null : S * f;
}

export function basicIssues(r) {
  const issues = [];
  const missing = [];
  for (const side of ['off', 'def']) for (const k of ['w', 'd', 'l'])
    if (r[side][k] == null) missing.push(`${side === 'off' ? 'ataque' : 'defensa'} ${k.toUpperCase()}`);
  if (missing.length === 6) issues.push('No se pudieron leer los números: escríbelos mirando la miniatura');
  else if (missing.length) issues.push('Faltan por leer: ' + missing.join(', '));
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
    .replace(/rn/g, 'm') // "rn" y "m" se confunden a menudo (3rn1n3n -> 3m1n3n)
    .replace(/0/g, 'o').replace(/[1l|i]/g, 'i').replace(/5/g, 's').replace(/8/g, 'b');
}

/** Lee el texto de una celda (varias líneas) y devuelve {w,d,l}. */
export function parseStatCell(text) {
  const out = { w: null, d: null, l: null };
  const lines = (text || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
  const parsed = lines.map(parseStatLine);
  // Si el recorte alcanzó una línea de la fila vecina (p. ej. "0 Losses" de la fila de arriba),
  // se prefieren tres líneas seguidas Victorias, Empates, Derrotas.
  const at = parsed.findIndex((s, i) => s?.kind === 'w' && parsed[i + 1]?.kind === 'd' && parsed[i + 2]?.kind === 'l');
  if (at >= 0) return { w: parsed[at].value, d: parsed[at + 1].value, l: parsed[at + 2].value };
  for (const s of parsed) if (s && out[s.kind] == null) out[s.kind] = s.value;
  // Respaldo: si el OCR no reconoció las palabras (Wins/Draw/Losses) pero hay 3 líneas con número,
  // el orden en el juego es siempre Victorias, Empates, Derrotas (de arriba abajo).
  if (Object.values(out).some(v => v == null)) {
    // (?<![A-Za-z]): que la "o" de un "Losses" sin número no cuente como 0
    const nums = lines.map(l => { const m = fixGluedWord(l).match(/(?<![A-Za-z])([0-9OoIl|]{1,3})\s*[A-Za-z(][^0-9]*$/); return m ? toInt(m[1]) : null; }).filter(v => v != null);
    if (nums.length === 3) ['w', 'd', 'l'].forEach((k, i) => { if (out[k] == null) out[k] = nums[i]; });
  }
  return out;
}

/**
 * Combina la lectura global (pasada 1) con la lectura por celda (pasada 2).
 * La pasada 2 gana cuando existe; si ambas leen y difieren, se marca (salvo que la celda venga `trusted`:
 * leída línea por línea por PaddleOCR con buena confianza).
 */
export function refineRow(row, { nameText, nameConf, offText, defText, trusted = {} }) {
  const r = { ...row, off: { ...row.off }, def: { ...row.def } };
  const nm = cleanName(nameText || '');
  // la lectura del recorte gana si es al menos tan segura, o si la de la pasada 1 es un fragmento (1-2 caracteres)
  const frag = [...(row.name || '')].length < 3 && [...nm].length >= 3;
  if (nm && (frag || (nameConf ?? 0) >= (row.nameConf ?? 0) - 5)) { r.name = nm; r.nameConf = Math.round(nameConf ?? 0); }
  const conflicts = [];
  for (const [side, txt] of [['off', offText], ['def', defText]]) {
    if (txt == null) continue;
    const c = parseStatCell(txt);
    for (const k of ['w', 'd', 'l']) {
      if (c[k] == null) continue;
      if (r[side][k] != null && r[side][k] !== c[k] && !trusted[side]) conflicts.push(`${side === 'off' ? 'Ataque' : 'Defensa'} ${k.toUpperCase()}: ${r[side][k]} vs ${c[k]}`);
      r[side][k] = c[k];
    }
  }
  r.issues = basicIssues(r);
  if (conflicts.length) r.issues.push('OCR dudoso: ' + conflicts.join(', '));
  r.debug = { name: (nameText || '').trim(), off: (offText || '').trim(), def: (defText || '').trim() }; // texto crudo, para diagnóstico
  return r;
}
