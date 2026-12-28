// Núcleo (sin DOM) de la sección "Info enemiga": ubica las torres en una captura del mapa de Guild War
// y aísla el texto blanco de los nombres para el OCR. Trabaja sobre píxeles RGBA/RGB crudos,
// así lo usan igual el navegador (canvas.getImageData) y las pruebas en Node (sharp.raw()).
import { similarity, minScore } from './match.js';

/**
 * Busca los íconos de torre del mapa: el anillo (verde en tu mapa, rojo en el del rival) que acompaña a cada defensor.
 * Devuelve [{x, y, d}] (centro y diámetro en píxeles de la imagen), de arriba abajo e izquierda a derecha.
 * @param {Uint8Array|Uint8ClampedArray} px  píxeles
 * @param {number} W @param {number} H @param {number} C canales (3 o 4)
 */
export function findTowerRings(px, W, H, C = 4) {
  const m = new Uint8Array(W * H);
  for (let j = 0, i = 0; j < W * H; j++, i += C) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    // verde: mapa de tu clan; rojo: mapa del clan rival durante la guerra
    m[j] = (g > 110 && g - r > 35 && g - b > 60) || (r > 130 && r - g > 60 && r - b > 50) ? 1 : 0;
  }
  const seen = new Uint8Array(W * H), out = [];
  const stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || seen[s]) continue;
    let sp = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
    stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p / W) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && m[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < W - 1 && m[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && m[p - W] && !seen[p - W]) { seen[p - W] = 1; stack[sp++] = p - W; }
      if (y < H - 1 && m[p + W] && !seen[p + W]) { seen[p + W] = 1; stack[sp++] = p + W; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, fill = n / (w * h);
    // anillo: casi cuadrado, ~3% del ancho de la captura y hueco por dentro (poco relleno)
    if (w >= W * 0.018 && w <= W * 0.06 && Math.abs(w - h) <= Math.max(w, h) * 0.2 && fill > 0.06 && fill < 0.35)
      out.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, d: (w + h) / 2 });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * Zona de la captura según la barra de 3 segmentos de abajo a la derecha (el segmento claro es la zona visible).
 * Devuelve '1', '2', '3' o null si no se ve la barra.
 */
export function detectZone(px, W, H, C = 4) {
  const x0 = Math.round(W * 0.795), x1 = Math.round(W * 0.98), y0 = Math.round(H * 0.92), y1 = Math.round(H * 0.955);
  let n = 0, sx = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * C, r = px[i], g = px[i + 1], b = px[i + 2];
    if (Math.min(r, g, b) > 195 && Math.max(r, g, b) - Math.min(r, g, b) < 30) { n++; sx += x; }
  }
  const area = (x1 - x0) * (y1 - y0);
  if (n < area * 0.08 || n > area * 0.6) return null; // sin barra (o todo blanco: nieve)
  const rel = (sx / n - x0) / (x1 - x0);
  return String(Math.min(3, Math.max(1, Math.floor(rel * 3) + 1)));
}

/**
 * Dónde suele estar el candado del bastión en capturas anchas de celular. Solo es el respaldo: con otra proporción de
 * pantalla o con zoom el bastión se corre (p. ej. y = 0.46), así que primero se busca con findStrongholdLock.
 */
export const STRONGHOLD = { x: 0.5385, y: 0.508 };

// escudo blanco con candado del bastión en gris, 16×16 (0 = negro, f = blanco); la ventana mide LOCK_SIZE anillos de lado
const LOCK = ('84223aeddb457778a988ae9afea99998deccb713aeffffe7d911104754dfffe6d80105b7a76fffe5c81108704a4eeed4c80129837b3aeed5' +
  'b8327ddcdd85bcc5acc67cb4ac9115c5abc67cb4ac8115c5abb57cb9bc8115c58bb7377777412aa53acb86751113ac66139cccd9148cb6573226acdbadc835783223259aa6433688');
const LOCK_N = 16, LOCK_SIZE = 1.12;
const LOCK_CELLS = [...LOCK].map((c, i) => ({ cx: i % LOCK_N, cy: (i / LOCK_N) | 0, v: parseInt(c, 16) }))
  .filter(c => Math.hypot(c.cx - 7.5, c.cy - 7.5) <= 8); // sin las esquinas, que son fondo
/** Parecido mínimo (correlación, -1..1): en capturas reales el candado da 0.90 o más y otras pantallas menos de 0.45. */
const LOCK_MIN = 0.75;

/**
 * Busca el candado del bastión en el centro del mapa comparando con la plantilla (correlación normalizada).
 * @param {number} d  diámetro de los anillos de esta captura (el escudo mide casi lo mismo)
 * @returns {{x:number, y:number, score:number}|null} centro del escudo en píxeles; null si no aparece
 */
export function findStrongholdLock(px, W, H, C, d) {
  const X0 = Math.round(W * 0.4), Y0 = Math.round(H * 0.25), w = Math.round(W * 0.28), h = Math.round(H * 0.42), I = w + 1;
  // imagen integral de la luminancia: el promedio de cada celda sale con 4 sumas
  const sum = new Float64Array(I * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0, i = ((Y0 + y) * W + X0) * C; x < w; x++, i += C) {
      row += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      sum[(y + 1) * I + x + 1] = sum[y * I + x + 1] + row;
    }
  }
  const n = LOCK_CELLS.length, tm = LOCK_CELLS.reduce((a, c) => a + c.v, 0) / n, ts = Math.sqrt(LOCK_CELLS.reduce((a, c) => a + (c.v - tm) ** 2, 0));
  let best = null;
  for (const k of [0.92, 1, 1.08]) {
    const s = Math.round(d * LOCK_SIZE * k), edge = Array.from({ length: LOCK_N + 1 }, (_, i) => Math.round(i * s / LOCK_N));
    const cells = LOCK_CELLS.map(c => {
      const xa = edge[c.cx], xb = edge[c.cx + 1], ya = edge[c.cy] * I, yb = edge[c.cy + 1] * I;
      return { a: ya + xa, b: ya + xb, c: yb + xa, d: yb + xb, area: (xb - xa) * (yb - ya) / I, t: c.v - tm };
    });
    if (cells.some(c => !c.area)) continue; // captura demasiado chica
    const at = (x, y) => {
      const o = y * I + x; let m = 0, q = 0, p = 0;
      for (const c of cells) { const v = (sum[o + c.d] - sum[o + c.b] - sum[o + c.c] + sum[o + c.a]) / c.area; m += v; q += v * v; p += v * c.t; }
      const sd = Math.sqrt(Math.max(0, q - m * m / n));
      const score = sd > 1 ? p / (sd * ts) : 0;
      if (!best || score > best.score) best = { x: X0 + x + s / 2, y: Y0 + y + s / 2, score, s };
    };
    const step = Math.max(1, Math.round(d / 24));
    for (let y = 0; y + s <= h; y += step) for (let x = 0; x + s <= w; x += step) at(x, y);
  }
  return best && best.score >= LOCK_MIN ? { x: best.x, y: best.y, score: best.score } : null;
}

/** Recuadro donde va el nombre del defensor: debajo y a la izquierda del anillo (centrado bajo el retrato). */
export function nameBoxForRing(r) {
  const w = r.d * 5, h = r.d * 0.9;
  return { x: r.x - 0.7 * r.d - w / 2, y: r.y + 0.8 * r.d - h / 2, w, h, th: r.d * 0.4 };
}

/**
 * Máscara de texto blanco (1 = tinta). Con `outline` exige un píxel oscuro cerca (el borde negro de las letras),
 * para separar los nombres de la nieve del mapa, que también es blanca.
 */
export function whiteMask(px, W, H, C = 4, { minLum = 195, maxSat = 45, outline = 0, darkLum = 110 } = {}) {
  const mask = new Uint8Array(W * H);
  let near = null;
  if (outline > 0) {
    const dark = new Uint8Array(W * H);
    for (let j = 0, i = 0; j < W * H; j++, i += C) dark[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < darkLum ? 1 : 0;
    near = dilate(dark, W, H, outline);
  }
  for (let j = 0, i = 0; j < W * H; j++, i += C) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b, sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum > minLum && sat < maxSat && (!near || near[j])) mask[j] = 1;
  }
  return mask;
}

function dilate(m, W, H, R) {
  const t = new Uint8Array(W * H), o = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let last = -1e9;
    for (let x = 0; x < W; x++) { if (m[y * W + x]) last = x; if (x - last <= R) t[y * W + x] = 1; }
    last = 1e9;
    for (let x = W - 1; x >= 0; x--) { if (m[y * W + x]) last = x; if (last - x <= R) t[y * W + x] = 1; }
  }
  for (let x = 0; x < W; x++) {
    let last = -1e9;
    for (let y = 0; y < H; y++) { if (t[y * W + x]) last = y; if (y - last <= R) o[y * W + x] = 1; }
    last = 1e9;
    for (let y = H - 1; y >= 0; y--) { if (t[y * W + x]) last = y; if (last - y <= R) o[y * W + x] = 1; }
  }
  return o;
}

function components(mask, W, H) {
  const lab = new Int32Array(W * H), comps = [], stack = new Int32Array(W * H);
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s]) continue;
    const c = { x0: W, y0: H, x1: 0, y1: 0, px: [] }, id = comps.length + 1;
    let sp = 0; stack[sp++] = s; lab[s] = id;
    while (sp) {
      const p = stack[--sp], x = p % W, y = (p / W) | 0; c.px.push(p);
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (x < W - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - W] && !lab[p - W]) { lab[p - W] = id; stack[sp++] = p - W; }
      if (y < H - 1 && mask[p + W] && !lab[p + W]) { lab[p + W] = id; stack[sp++] = p + W; }
    }
    comps.push(c);
  }
  return comps;
}

/**
 * Se queda con la palabra (grupo de letras de altura ~th, separadas por poco) más cercana a `cx`
 * en la franja central; borra el resto (bordes del retrato, nieve, íconos).
 * Devuelve {mask, box} o null si no hay letras.
 */
export function textCluster(mask, W, H, th, cx = W / 2) {
  const comps = components(mask, W, H);
  const letters = comps.filter(c => {
    const h = c.y1 - c.y0 + 1, w = c.x1 - c.x0 + 1;
    // también trazos planos y anchos: el ideograma 一 (o una raya) mide poco de alto
    return (h >= th * 0.3 || (w >= th * 0.6 && w <= th * 1.3 && h >= th * 0.06)) && h <= th * 1.4 && w <= th * 1.6 && Math.abs((c.y0 + c.y1) / 2 - H / 2) < th * 0.7;
  }).sort((a, b) => a.x0 - b.x0);
  if (!letters.length) return null;
  const mid = c => (c.x0 + c.x1) / 2;
  const seed = letters.reduce((b, c) => Math.abs(mid(c) - cx) < Math.abs(mid(b) - cx) ? c : b);
  const gap = th * 0.55, grp = [seed];
  let i = letters.indexOf(seed), x1 = seed.x1, x0 = seed.x0;
  for (let j = i + 1; j < letters.length && letters[j].x0 - x1 < gap; j++) { grp.push(letters[j]); x1 = Math.max(x1, letters[j].x1); }
  for (let j = i - 1; j >= 0 && x0 - letters[j].x1 < gap; j--) { grp.push(letters[j]); x0 = Math.min(x0, letters[j].x0); }
  const box = { x0, x1, y0: Math.min(...grp.map(c => c.y0)), y1: Math.max(...grp.map(c => c.y1)) };
  const out = new Uint8Array(W * H);
  // incluye acentos, puntos de la i y signos pequeños que caen dentro de la palabra
  for (const c of comps) if (c.x0 >= box.x0 - 2 && c.x1 <= box.x1 + 2 && c.y0 >= box.y0 - th * 0.4 && c.y1 <= box.y1 + th * 0.2) for (const p of c.px) out[p] = 1;
  return { mask: out, box };
}

/** Máscara -> píxeles RGBA (tinta negra sobre blanco), con margen, lista para el OCR. */
export function maskToRgba(mask, W, H, pad = 16) {
  const w = W + pad * 2, h = H + pad * 2, o = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) {
    const i = ((y + pad) * w + x + pad) * 4; o[i] = o[i + 1] = o[i + 2] = 0;
  }
  return { data: o, width: w, height: h };
}

/** Limpia el texto que devuelve el OCR para un nombre de jugador (sin espacios ni signos sueltos en los bordes). */
export function cleanName(s) {
  const parts = String(s || '').replace(/[\s\u3000]+/g, '')
    // Paddle lee a veces el ideograma 一 como raya
    .replace(/(?<=\p{Script=Han})[—―－‐-](?=\p{Script=Han})/gu, '一')
    .split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
  // el nombre es el trozo más largo; lo demás suelen ser bordes de íconos leídos como signos
  let best = parts.reduce((a, b) => b.length > a.length ? b : a, '');
  best = best.replace(/(?<=[A-Za-z0-9])[一ー二]+$/u, ''); // raya del borde leída como 一 tras un nombre latino
  return best.slice(0, 24);
}

/** Línea "S.Rank.20" de la pantalla del duelo (el nombre del jugador está justo encima). */
export const DUEL_RANK_RE = /S\s*[.,]?\s*R\s*a\s*n\s*k/i;

/**
 * Empareja los nombres leídos en un duelo con las torres de la GW.
 * Si ninguna torre pasa el umbral normal, acepta la más parecida como `weak` (probable) cuando se parece al menos
 * a la mitad y ninguna otra torre le hace competencia: con nombres CJK cortos una sola letra mal leída baja mucho
 * el puntaje (2 de 3 = 0.67), pero entre ~30 torres rara vez hay dos que compartan letras.
 * @param {string[]} names  lecturas del nombre del defensor (la elegida y las alternativas)
 * @param {{zone:string, towers:{id:string,name:string}[]}[]} zones
 * @returns {{zone:string, towerId:string, name:string, score:number, read:string, weak?:boolean}|null}
 */
export function matchTower(names, zones) {
  let best = null;
  const per = new Map(); // mejor puntaje por torre
  for (const read of names) {
    if (!read) continue;
    for (const z of zones) for (const t of z.towers || []) {
      // el nombre (corregido a mano si hizo falta) y las otras lecturas del OCR de esa torre
      for (const n of [t.name, ...(t.alts || [])]) {
        if (!n) continue;
        const s = similarity(read, n), key = z.zone + '|' + t.id;
        if (!per.has(key) || s > per.get(key).score) per.set(key, { zone: z.zone, towerId: t.id, name: t.name, score: s, read, strong: s >= minScore(n) });
      }
    }
  }
  const ranked = [...per.values()].sort((a, b) => b.score - a.score || b.strong - a.strong);
  const strong = ranked.find(r => r.strong);
  if (strong) best = strong;
  else if (ranked[0] && ranked[0].score >= 0.5 && (ranked[0].score - (ranked[1]?.score ?? 0)) >= 0.25) best = { ...ranked[0], weak: true };
  if (!best) return null;
  const { strong: _, ...out } = best;
  return out;
}

/**
 * "Entorno" que da el navegador o la prueba:
 *   pixels(sx, sy, sw, sh, scale) -> {data, width, height, channels}   recorte escalado de la captura
 *   recognize(img, mode)          -> {text, confidence, lines?}         OCR de una imagen RGBA {data,width,height}
 *   recognizeLang(img, lang)      -> {text, confidence}                 (opcional) OCR de una línea con un solo idioma
 *   recognizeRec(img)             -> {text, confidence}                 (opcional) una línea con PaddleOCR (paddle-rec.js)
 *                                     mode 'line' (una línea) o 'sparse' (texto suelto, devuelve lines con bbox)
 *   width, height                                                       tamaño de la captura
 */
const HANGUL = /\p{Script=Hangul}/u, HAN = /\p{Script=Han}/u;
const KANA = /[\u3041-\u3096\u30a1-\u30fa]/u; // hiragana y katakana (sin marcas de repetición como ヾ, que el OCR inventa)
const count = (re, s) => [...s].filter(c => re.test(c)).length;
const ASCII = /^[\x20-\x7e]+$/;

/**
 * Elige la lectura de un nombre entre la del modelo combinado (inglés+coreano+chino) y las de cada alfabeto por separado.
 * El modelo combinado lee bien nombres latinos y coreanos, pero confunde los chinos/japoneses (p. ej. 浅浅蓝 -> "ERE"),
 * y la confianza no sirve para comparar entre idiomas (el japonés da 80 a "浅浅医"). Por eso se decide por alfabeto:
 * coreano si el modelo coreano ve hangul con buena confianza; japonés si aparece kana; chino (simplificado o
 * tradicional, el de más confianza) si aparecen ideogramas.
 * @param {{text,confidence}} base  lectura del modelo combinado
 * @param {{kor?,jpn?,chi_sim?,chi_tra?}} alt  lecturas de cada idioma solo
 */
export function pickReading(base, alt = {}) {
  const k = alt.kor, j = alt.jpn;
  const minHan = base.confidence < 50 ? 20 : 35; // si la lectura combinada es basura, un chino flojo igual es mejor
  const han = [alt.chi_sim, alt.chi_tra].filter(c => c?.text && c.confidence >= minHan && count(HAN, c.text) >= Math.ceil([...c.text].length * 0.5))
    .sort((a, b) => b.confidence - a.confidence)[0];
  // el modelo coreano "ve" hangul en ideogramas chinos: gana solo si además supera al chino
  if (k?.text && k.confidence >= 60 && k.confidence >= (han ? han.confidence + 15 : 0) && count(HANGUL, k.text) >= Math.ceil([...k.text].length * 0.6)) return k;
  if (j?.text && j.confidence >= 45 && count(KANA, j.text) >= 2 && !(ASCII.test(base.text) && base.confidence >= 85)) return j;
  if (han && !(ASCII.test(base.text) && base.confidence >= 85)) return han;
  return base;
}
/** Idiomas que se prueban por separado cuando la lectura combinada no es claramente latina o coreana. */
export const ALT_LANGS = ['kor', 'jpn', 'chi_sim', 'chi_tra'];
/** La lectura combinada basta: latino con mucha confianza, o coreano con buena confianza. */
const confident = r => r.text && ((ASCII.test(r.text) && r.confidence >= 85) || (count(HANGUL, r.text) === [...r.text].length && r.confidence >= 80));

/** Recorte crudo en gris invertido (texto oscuro sobre claro) del recuadro `b` de la máscara, para el modelo Paddle. */
function rawInk(img, b, th) {
  const { data, width: W, channels: C } = img, m = Math.round(th * 0.25);
  const x0 = Math.max(0, b.x0 - m), y0 = Math.max(0, b.y0 - m), x1 = Math.min(W - 1, b.x1 + m), y1 = Math.min(img.height - 1, b.y1 + m);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, o = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y0 + y) * W + x0 + x) * C, v = 255 - (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]), j = (y * w + x) * 4;
    o[j] = o[j + 1] = o[j + 2] = v; o[j + 3] = 255;
  }
  return { data: o, width: w, height: h };
}

/**
 * Elige entre varias lecturas de Paddle del mismo nombre (dos tamaños × máscara o recorte crudo).
 * Primero descarta las cortadas (contenidas en otra más larga y segura: "杯ing" dentro de "浊酒一杯ing", que salen
 * cuando la máscara de un tamaño perdió letras); luego gana la de más confianza y, a igual confianza, la más larga.
 */
export function pickConsensus(cands) {
  if (!cands.length) return null;
  const tail = t => t.replace(/[一ー二]+$/u, ''); // raya del borde del retrato pegada al final
  const cut = (a, b) => [...b.text].length > [...a.text].length && b.confidence >= 90 && b.text.includes(a.text) && tail(b.text) !== a.text;
  const full = cands.filter(a => !cands.some(b => cut(a, b)));
  const top = (full.length ? full : cands).reduce((x, y) => y.confidence > x.confidence || (y.confidence === x.confidence && [...y.text].length > [...x.text].length) ? y : x);
  // si otra lectura es la misma sin la raya final, la raya era el borde
  return cands.find(c => c !== top && c.text === tail(top.text) && c.text) || top;
}

/** Lectura de Paddle aceptable sin más pruebas (latino, chino o japonés claro). */
export const PADDLE_OK = 85;
const mostlyHangul = s => s && count(HANGUL, s) >= Math.ceil([...s].length * 0.5);

/**
 * Lee un nombre en `box`. Devuelve {text, confidence, alts:[lecturas distintas]}.
 * `alts` junta todas las lecturas plausibles (sirven para emparejar con las torres aunque la elegida esté mal).
 * Con `env.recognizeRec` (PaddleOCR) se lee primero con ese modelo, que acierta casi siempre en chino, japonés y latino;
 * Tesseract queda para el coreano (Paddle no trae hangul) y como respaldo.
 */
async function readWord(env, box, { outline = true, th = box.th } = {}) {
  let best = { text: '', confidence: 0 }, bestImg = null;
  const alts = [], addAlt = t => { if (t && !alts.includes(t)) alts.push(t); };
  // dos tamaños de letra: el OCR de CJK falla a veces con un tamaño y acierta con el otro
  const crops = [];
  for (const size of [40, 28]) {
    const k = size / th;
    const img = await env.pixels(box.x, box.y, box.w, box.h, k);
    const W = img.width, H = img.height;
    const mask = whiteMask(img.data, W, H, img.channels, outline ? { outline: Math.max(1, Math.round(size * 0.12)) } : { minLum: 170, maxSat: 50 });
    const cl = textCluster(mask, W, H, size);
    if (cl) crops.push({ size, img, cl, rgba: maskToRgba(cl.mask, W, H) });
  }
  if (!crops.length) return { ...best, alts };

  let pad = null;
  if (env.recognizeRec) {
    const cands = [];
    for (const c of crops) for (const im of [c.rgba, rawInk(c.img, c.cl.box, c.size)]) {
      const r = await env.recognizeRec(im);
      const text = cleanName(r.text), confidence = Math.round(r.confidence || 0);
      if (text) cands.push({ text, confidence });
    }
    pad = pickConsensus(cands);
  }

  for (const c of crops) {
    const r = await env.recognize(c.rgba, 'line');
    const text = cleanName(r.text), confidence = Math.round(r.confidence || 0);
    if (!bestImg || (text && confidence > best.confidence)) { best = { text, confidence }; bestImg = c.rgba; }
    if (confident(best) || (pad && pad.confidence >= PADDLE_OK)) break; // con Paddle seguro basta una lectura de Tesseract (para ver si es coreano)
  }

  // Paddle seguro y Tesseract no ve coreano: listo (sin los workers de cada idioma, mucho más rápido)
  if (pad && pad.confidence >= PADDLE_OK && !mostlyHangul(best.text)) {
    addAlt(pad.text); addAlt(best.text);
    return { ...pad, alts };
  }
  addAlt(best.text);
  if (bestImg && !confident(best) && env.recognizeLang) {
    const alt = {};
    for (const lang of ALT_LANGS) {
      const r = await env.recognizeLang(bestImg, lang);
      alt[lang] = { text: cleanName(r.text), confidence: Math.round(r.confidence || 0) };
      addAlt(alt[lang].text);
    }
    const pick = pickReading(best, alt);
    if (pick !== best) best = pick;
  }
  // Paddle dudoso: gana si Tesseract tampoco está seguro y no es coreano
  if (pad && !mostlyHangul(best.text) && pad.confidence >= 60 && pad.confidence >= best.confidence) best = pad;
  if (pad) addAlt(pad.text);
  return { ...best, alts: [best.text, ...alts.filter(a => a !== best.text)].filter(Boolean) };
}

/**
 * Ícono dentro del anillo: ¿es de una fortaleza? Dentro del anillo hay un ícono blanco: una casita (torre normal, casi cuadrado)
 * o una torre alta (fortaleza, el doble de alta que ancha). Se mide la caja de los píxeles claros y poco saturados
 * del centro del anillo. Con capturas reales: fortalezas 1.9–2.0, torres 1.0–1.1.
 */
export function ringGlyph(px, W, H, C, r) {
  const R = r.d * 0.33; let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1, n = 0;
  for (let y = Math.max(0, Math.round(r.y - R)); y <= Math.min(H - 1, r.y + R); y++)
    for (let x = Math.max(0, Math.round(r.x - R)); x <= Math.min(W - 1, r.x + R); x++) {
      if ((x - r.x) ** 2 + (y - r.y) ** 2 > R * R) continue;
      const i = (y * W + x) * C, a = px[i], b = px[i + 1], c = px[i + 2], mx = Math.max(a, b, c);
      if (mx > 150 && mx - Math.min(a, b, c) < 40) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  if (n < 20) return { fort: false, ok: false };
  const w = x1 - x0 + 1, h = y1 - y0 + 1, wd = w / r.d;
  // ok = el centro parece un ícono de torre/fortaleza (y no, p. ej., el marco rojo del retrato de un jugador)
  return { fort: h / w >= 1.5 && wd < 0.5, ok: wd >= 0.25 && wd <= 0.5 };
}
export const isFortRing = (px, W, H, C, r) => ringGlyph(px, W, H, C, r).fort;

/**
 * Lee una captura del mapa de una zona: torres (anillo verde) y el nombre de cada defensor.
 * Devuelve {towers:[{x, y, name, conf, stronghold?, fort?}], zone:'1'|'2'|'3'|null} con x/y relativos (0..1) al tamaño de la captura.
 */
export async function readMapCore(env, onStatus = () => {}) {
  const full = await env.pixels(0, 0, env.width, env.height, 1);
  const rings = findTowerRings(full.data, full.width, full.height, full.channels);
  const zone = detectZone(full.data, full.width, full.height, full.channels);
  const d = rings.length ? rings.map(r => r.d).sort((a, b) => a - b)[rings.length >> 1] : env.width * 0.025;
  const lock = findStrongholdLock(full.data, full.width, full.height, full.channels, d);
  const sh = { x: lock?.x ?? STRONGHOLD.x * env.width, y: lock?.y ?? STRONGHOLD.y * env.height, d, stronghold: true };
  // fuera: íconos más chicos que una torre (la X roja de "sin ataques") y marcos rojos del retrato del bastión
  let kept = rings.filter(r => r.d >= d * 0.8 && Math.hypot(r.x - sh.x, r.y - sh.y) >= d * 1.5)
    .map(r => ({ ...r, ...ringGlyph(full.data, full.width, full.height, full.channels, r) }));
  // una zona tiene 9 estructuras además del bastión (2 fortalezas + 7 torres): si sobran, fuera las que no tienen ícono de torre
  if (kept.length > 9) { let extra = kept.length - 9; kept = kept.filter(r => r.ok || extra-- <= 0); }
  rings.length = 0; rings.push(sh, ...kept);
  const towers = [];
  for (let i = 0; i < rings.length; i++) {
    onStatus(`Torre ${i + 1}/${rings.length}…`);
    const r = rings[i];
    const b = nameBoxForRing(r);
    const w = await readWord(env, b);
    // el marcador va sobre el retrato (a la izquierda del anillo)
    towers.push({ x: +((r.x - 0.6 * r.d) / env.width).toFixed(4), y: +(r.y / env.height).toFixed(4), name: w.text, conf: w.confidence, alts: w.alts, ...(r.stronghold ? { stronghold: true } : {}), ...(r.fort ? { fort: true } : {}) });
  }
  return { towers, zone };
}

/**
 * Lee los dos nombres de la pantalla de un duelo (VS): están justo encima de cada "S.Rank".
 * Izquierda = defensor (el rival, dueño de la torre), derecha = atacante (nuestro jugador).
 * Devuelve {defender, defenderAlts[], attacker} (pueden venir vacíos).
 */
export async function readDuelCore(env, onStatus = () => {}) {
  onStatus('Buscando nombres…');
  const W = env.width, H = env.height, bandH = H * 0.12, S = Math.max(1, 1400 / W);
  const band = await env.pixels(0, 0, W, bandH, S);
  const r = await env.recognize({ data: grayInvert(band), width: band.width, height: band.height }, 'sparse');
  const ranks = (r.lines || []).filter(l => DUEL_RANK_RE.test(l.text)).map(l => ({ x0: l.bbox.x0 / S, x1: l.bbox.x1 / S, y0: l.bbox.y0 / S, y1: l.bbox.y1 / S }));
  const boxes = [];
  for (const side of ['L', 'R']) {
    const rk = ranks.filter(b => side === 'L' ? (b.x0 + b.x1) / 2 < W / 2 : (b.x0 + b.x1) / 2 >= W / 2)[0];
    if (rk) { const h = rk.y1 - rk.y0; boxes.push({ x: rk.x0 - h * 2, y: rk.y0 - h * 1.3, w: rk.x1 - rk.x0 + h * 4, h: h * 1.25, th: h * 0.8 }); }
    else boxes.push(side === 'L' ? { x: W * 0.28, y: H * 0.03, w: W * 0.16, h: H * 0.05, th: H * 0.025 } : { x: W * 0.56, y: H * 0.03, w: W * 0.16, h: H * 0.05, th: H * 0.025 });
  }
  // en la pantalla del duelo el DEFENSOR (la torre rival) está siempre a la izquierda y el atacante a la derecha
  const def = await readWord(env, boxes[0], { outline: false });
  const atk = await readWord(env, boxes[1], { outline: false });
  return { defender: def.text, defenderAlts: def.alts, attacker: atk.text, ranks: ranks.length };
}

function grayInvert(img) {
  const { data, width, height, channels: C } = img, o = new Uint8ClampedArray(width * height * 4);
  let mn = 255, mx = 0; const g = new Float32Array(width * height);
  for (let j = 0, i = 0; j < g.length; j++, i += C) { const v = 255 - (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]); g[j] = v; if (v < mn) mn = v; if (v > mx) mx = v; }
  const k = mx > mn ? 255 / (mx - mn) : 1;
  for (let j = 0; j < g.length; j++) { const v = (g[j] - mn) * k; o[j * 4] = o[j * 4 + 1] = o[j * 4 + 2] = v; o[j * 4 + 3] = 255; }
  return o;
}

/**
 * Reutiliza los ids de las torres anteriores (para no perder los duelos ya asociados): primero por nombre (o por
 * alguna de sus lecturas alternativas) y, si no, por posición en el mapa, porque las torres no se mueven. Así se
 * puede volver a subir un mapa leído con nombres malos y los duelos siguen en su torre.
 */
export function keepTowerIds(newTowers, oldTowers = []) {
  const used = new Set();
  // hay un solo bastión por zona: es el mismo aunque antes se haya leído mal el nombre o la posición
  const oldMain = oldTowers.find(o => o.stronghold), newMain = newTowers.find(t => t.stronghold);
  if (oldMain && newMain) used.add(oldMain.id);
  const byName = newTowers.map(tw => {
    if (oldMain && tw === newMain) return oldMain;
    let best = null, score = 0;
    for (const o of oldTowers) {
      if (used.has(o.id) || !tw.name) continue;
      for (const on of [o.name, ...(o.alts || [])]) for (const nn of [tw.name, ...(tw.alts || [])]) {
        if (!on || !nn) continue;
        const s = similarity(nn, on);
        if (s >= minScore(on) && s > score) { best = o; score = s; }
      }
    }
    if (best) used.add(best.id);
    return best;
  });
  return newTowers.map((tw, i) => {
    let best = byName[i];
    if (!best && tw.x != null) {
      let d = 0.03; // ~3% del ancho/alto de la captura
      for (const o of oldTowers) {
        if (used.has(o.id) || o.x == null || !!o.stronghold !== !!tw.stronghold) continue;
        const dd = Math.hypot(o.x - tw.x, o.y - tw.y);
        if (dd < d) { d = dd; best = o; }
      }
      if (best) used.add(best.id);
    }
    return { id: best?.id || tw.id || Math.random().toString(36).slice(2, 9), name: tw.name || '', x: tw.x, y: tw.y, ...(tw.alts?.length ? { alts: tw.alts.slice(0, 4) } : {}), ...(tw.stronghold ? { stronghold: true } : {}), ...(tw.fort ? { fort: true } : {}) };
  });
}


/**
 * Zona del juego dentro de la captura, sin el borde de la ventana del cliente de PC (barra de título de Windows arriba
 * y bordes finos a los lados/abajo). Una banda cuenta como borde si es casi toda de un color gris parejo (el de la
 * barra: claro u oscuro, con el título y los botones como única "tinta"), es más delgada que un tope y termina en un
 * corte claro con el juego. Las capturas de celular no tienen nada de eso y vuelven enteras.
 * @returns {{x:number, y:number, w:number, h:number}} rectángulo en píxeles (la captura entera si no hay borde)
 */
export function gameRect(px, W, H, C = 4) {
  const at = (x, y) => { const i = (y * W + x) * C; return [px[i], px[i + 1], px[i + 2]]; };
  // una línea (fila o columna) de n píxeles: color típico (mediana) y qué fracción se le parece
  const line = (n, get) => {
    const step = Math.max(1, Math.floor(n / 400)), cs = [];
    for (let k = 0; k < n; k += step) cs.push(get(k));
    const med = [0, 1, 2].map(c => cs.map(v => v[c]).sort((a, b) => a - b)[cs.length >> 1]);
    const near = (v, ref, tol) => Math.abs(v[0] - ref[0]) <= tol && Math.abs(v[1] - ref[1]) <= tol && Math.abs(v[2] - ref[2]) <= tol;
    return { med, cs, frac: ref => cs.filter(v => near(v, ref, 14)).length / cs.length };
  };
  const gray = c => Math.max(...c) - Math.min(...c) <= 24;
  const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  /** cuántas líneas desde el borde son "borde de ventana"; 0 si no hay */
  const band = (count, get, { min, max, minInk }) => {
    const first = line(count === H ? W : H, k => get(0, k));
    const ref = first.med;
    if (!gray(ref) || first.frac(ref) < 0.6) return 0;
    let t = 0;
    while (t < max && line(count === H ? W : H, k => get(t, k)).frac(ref) >= minInk) t++;
    if (t < min || t >= max) return 0; // muy delgada para ser barra de título, o no termina (un fondo parejo del juego)
    // corte claro: lo que sigue no es del color de la barra
    const next = line(count === H ? W : H, k => get(Math.min(count - 1, t + 2), k));
    return diff(next.med, ref) >= 25 || next.frac(ref) < 0.3 ? t : 0;
  };
  const top = band(H, (t, k) => at(k, t), { min: Math.max(8, Math.round(H * 0.012)), max: Math.round(H * 0.08), minInk: 0.6 });
  const side = { min: 1, max: Math.max(3, Math.round(W * 0.012)), minInk: 0.85 };
  const left = band(W, (t, k) => at(t, Math.min(H - 1, top + Math.floor(k * (H - top) / H))), side);
  const right = band(W, (t, k) => at(W - 1 - t, Math.min(H - 1, top + Math.floor(k * (H - top) / H))), side);
  const bottom = band(H, (t, k) => at(k, H - 1 - t), { min: 1, max: Math.max(3, Math.round(H * 0.012)), minInk: 0.85 });
  return { x: left, y: top, w: W - left - right, h: H - top - bottom };
}

/** Medidor "Defense 260/800" de la pantalla de una torre. */
export const TOWER_HP_RE = /(\d{1,4})\s*[\/|lI1]\s*(\d{3})\b/;

/**
 * Pantalla que sale al tocar una torre en el mapa de la GW: arriba a la izquierda el defensor (nombre y "S.Rank"),
 * debajo Victory / Draw / Defeat / Defense (vida de la torre, p. ej. 260/800) y los equipos de Round 1 y 2.
 * Devuelve {defender, defenderAlts[], hp:{cur,max}|null} o null si la captura no es esa pantalla.
 */
export async function readTowerInfoCore(env, onStatus = () => {}) {
  onStatus('Buscando la torre…');
  const W = env.width, H = env.height, x0 = 0, y0 = H * 0.14, S = Math.max(1, 1400 / W);
  const img = await env.pixels(x0, y0, W * 0.36, H * 0.4, S);
  const r = await env.recognize({ data: grayInvert(img), width: img.width, height: img.height }, 'sparse');
  const text = r.text || '';
  if (!/defen[sc]e/i.test(text) || !/victory|defeat|draw/i.test(text)) return null;
  const lines = r.lines || [];
  // la vida: la línea con "n/m" (la de Defense; Victory/Draw/Defeat son números sueltos)
  let hp = null;
  for (const l of lines) { const m = TOWER_HP_RE.exec(l.text.replace(/\s+/g, ' ')); if (m && +m[2] >= 100 && +m[1] <= +m[2]) { hp = { cur: +m[1], max: +m[2] }; break; } }
  if (!hp) { const m = TOWER_HP_RE.exec(text); if (m && +m[2] >= 100 && +m[1] <= +m[2]) hp = { cur: +m[1], max: +m[2] }; }
  const rk = lines.find(l => DUEL_RANK_RE.test(l.text));
  let box;
  if (rk) {
    const b = { x0: x0 + rk.bbox.x0 / S, x1: x0 + rk.bbox.x1 / S, y0: y0 + rk.bbox.y0 / S, y1: y0 + rk.bbox.y1 / S }, h = b.y1 - b.y0;
    box = { x: b.x0 - h, y: b.y0 - h * 1.8, w: W * 0.2, h: h * 1.7, th: h };
  } else box = { x: W * 0.135, y: H * 0.205, w: W * 0.2, h: H * 0.05, th: H * 0.025 };
  const def = await readWord(env, box, { outline: false });
  return { defender: def.text, defenderAlts: def.alts, hp };
}

/**
 * ¿Qué tipo de estructura tiene esa vida máxima? Torre normal 200, fortaleza ~400+ (según los miembros), bastión ~800.
 * @returns {'tower'|'fort'|'main'|null}
 */
export function structureForHp(max) {
  if (!max) return null;
  if (max <= 300) return 'tower';
  if (max < 700) return 'fort';
  return 'main';
}
