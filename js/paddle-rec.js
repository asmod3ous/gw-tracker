// Reconocimiento de una línea de texto con PaddleOCR (PP-OCRv6 small, ONNX), sin DOM.
// Lee chino (simplificado y tradicional), japonés, inglés y símbolos mucho mejor que Tesseract, que confunde
// los ideogramas. No trae hangul: los nombres coreanos los sigue leyendo Tesseract (`kor`).
// Lo usan el navegador (paddle.js, con onnxruntime-web) y las pruebas en Node (mismo paquete).

const HEIGHT = 48, MAX_W = 1600;

/** Lista de caracteres del modelo: índice 0 = "blank" de CTC, luego el diccionario y al final el espacio. */
export function parseDict(text) {
  return ['', ...String(text).split(/\r?\n/).filter(c => c !== ''), ' '];
}

/**
 * Recorta al texto (píxeles oscuros sobre fondo claro), lo lleva a 48 px de alto y lo normaliza como espera el
 * modelo: tensor [1, 3, 48, W] con valores en -1..1 (canales BGR, pero la imagen es gris y da igual).
 * @param {{data, width, height, channels?}} img  tinta oscura sobre fondo claro
 */
export function toTensorData(img, { margin = 0.18 } = {}) {
  const { data, width: W, height: H } = img, C = img.channels || 4;
  const gray = new Float32Array(W * H);
  for (let j = 0, i = 0; j < W * H; j++, i += C) gray[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  // contraste por línea: el texto atenuado del juego ("0 Losses" en gris) queda casi del color del fondo
  const { lo, bg, thr } = levels(gray);
  const k = bg - lo > 20 ? 255 / (bg - lo) : 1;
  for (let j = 0; j < gray.length; j++) gray[j] = Math.max(0, Math.min(255, (gray[j] - lo) * k));
  const cut = Math.max(0, Math.min(255, (thr - lo) * k));
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (gray[y * W + x] < cut) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null; // sin tinta
  const m = Math.max(2, Math.round((y1 - y0 + 1) * margin));
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const ow = Math.max(16, Math.min(MAX_W, Math.round(HEIGHT * cw / ch)));
  const out = new Float32Array(3 * HEIGHT * ow), plane = HEIGHT * ow;
  const sx = cw / ow, sy = ch / HEIGHT;
  for (let y = 0; y < HEIGHT; y++) {
    const fy = Math.min(ch - 1, Math.max(0, (y + 0.5) * sy - 0.5)), ya = Math.floor(fy), yb = Math.min(ch - 1, ya + 1), wy = fy - ya;
    for (let x = 0; x < ow; x++) {
      const fx = Math.min(cw - 1, Math.max(0, (x + 0.5) * sx - 0.5)), xa = Math.floor(fx), xb = Math.min(cw - 1, xa + 1), wx = fx - xa;
      const g = (r, c) => gray[(y0 + r) * W + x0 + c];
      const v = (g(ya, xa) * (1 - wx) + g(ya, xb) * wx) * (1 - wy) + (g(yb, xa) * (1 - wx) + g(yb, xb) * wx) * wy;
      const n = v / 127.5 - 1;
      out[y * ow + x] = out[plane + y * ow + x] = out[2 * plane + y * ow + x] = n;
    }
  }
  return { data: out, width: ow };
}

/** Niveles de una imagen gris: tinta (percentil 1), fondo (mediana) y umbral de tinta entre ambos. */
export function levels(gray) {
  const h = new Uint32Array(256);
  for (let j = 0; j < gray.length; j++) h[Math.max(0, Math.min(255, gray[j] | 0))]++;
  const at = q => { let acc = 0; for (let v = 0; v < 256; v++) { acc += h[v]; if (acc >= q * gray.length) return v; } return 255; };
  const lo = at(0.01), bg = at(0.5);
  return { lo, bg, thr: bg - lo > 20 ? lo + 0.55 * (bg - lo) : 128 };
}

/** Decodifica la salida CTC [T, clases]: texto y confianza (promedio de la probabilidad de cada letra, 0..100). */
export function ctcDecode(probs, T, K, chars) {
  let text = '', sum = 0, n = 0, last = 0;
  for (let t = 0; t < T; t++) {
    let best = 0, p = -Infinity;
    for (let k = 0, o = t * K; k < K; k++) if (probs[o + k] > p) { p = probs[o + k]; best = k; }
    if (best !== 0 && best !== last) { text += chars[best] ?? ''; sum += p; n++; }
    last = best;
  }
  return { text: text.trim(), confidence: n ? Math.round(100 * sum / n) : 0 };
}

/**
 * Crea la función de reconocimiento.
 * @param {object} ort       onnxruntime (web o node)
 * @param {object} session   ort.InferenceSession del modelo de reconocimiento
 * @param {string[]} chars   salida de parseDict
 * @returns {(img) => Promise<{text:string, confidence:number}>}
 */
export function makeRecognizer(ort, session, chars) {
  const input = session.inputNames[0], output = session.outputNames[0];
  let queue = Promise.resolve(); // una inferencia a la vez (la sesión wasm no admite llamadas en paralelo)
  return img => {
    const run = queue.then(async () => {
      const t = toTensorData(img);
      if (!t) return { text: '', confidence: 0 };
      const res = await session.run({ [input]: new ort.Tensor('float32', t.data, [1, 3, HEIGHT, t.width]) });
      const o = res[output], [, T, K] = o.dims;
      return ctcDecode(o.data, T, K, chars);
    });
    queue = run.catch(() => {});
    return run;
  };
}

/** Recorta las filas y..y1 de una imagen RGBA/RGB. */
function rowsOf(img, y0, y1) {
  const C = img.channels || 4, w = img.width;
  return { data: img.data.subarray(y0 * w * C, (y1 + 1) * w * C), width: w, height: y1 - y0 + 1, channels: C };
}

/**
 * Bandas de texto de una celda con varias líneas (tinta oscura sobre claro), por proyección horizontal.
 * Devuelve [{y0, y1}] de arriba abajo; si no encuentra `expect` bandas, divide la altura en partes iguales.
 */
export function splitLines(img, expect = 3) {
  const { data, width: W, height: H } = img, C = img.channels || 4;
  const gray = new Float32Array(W * H);
  for (let j = 0, i = 0; j < W * H; j++, i += C) gray[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const { thr } = levels(gray);
  const ink = new Float32Array(H);
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) if (gray[y * W + x] < thr) n++; ink[y] = n / W; }
  let bands = [], start = -1;
  for (let y = 0; y <= H; y++) {
    const on = y < H && ink[y] > 0.01;
    if (on && start < 0) start = y;
    if (!on && start >= 0) { bands.push({ y0: start, y1: y - 1 }); start = -1; }
  }
  const tall = Math.max(0, ...bands.map(b => b.y1 - b.y0 + 1));
  // une cortes dentro de una línea (p. ej. el punto de una i) y descarta motas
  const merged = [];
  for (const b of bands) {
    const last = merged[merged.length - 1];
    if (last && b.y0 - last.y1 < tall * 0.25) last.y1 = b.y1; else merged.push({ ...b });
  }
  bands = merged.filter(b => b.y1 - b.y0 + 1 >= tall * 0.35);
  if (bands.length !== expect) bands = Array.from({ length: expect }, (_, i) => ({ y0: Math.floor(i * H / expect), y1: Math.floor((i + 1) * H / expect) - 1 }));
  const pad = Math.round(H / expect * 0.12);
  return bands.map(b => ({ y0: Math.max(0, b.y0 - pad), y1: Math.min(H - 1, b.y1 + pad) }));
}

/** Quita el ícono de la izquierda leído como letra ("X55 Wins", "O2 Draw(s)") cuando hay dígitos después. */
export function stripIcon(t) {
  return /^[^0-9]*\d/.test(t) && /\d\s*[A-Za-z(]/.test(t) ? t.replace(/^[^0-9]*(?=\d)/, '') : t;
}

const statLike = t => /\d\s*[A-Za-z(]/.test(t) || /^[^0-9]{0,3}[Oo]\s*[A-Za-z(]{3}/.test(t);

/**
 * Lee una celda de varias líneas (p. ej. "55 Wins / 8 Draw(s) / 0 Losses") línea por línea.
 * Prueba dos cortes (por la tinta y en partes iguales) y en cada línea se queda con la lectura que parece
 * "número + palabra" y tiene más confianza.
 * Devuelve {text (con saltos de línea), confidence (la de la línea más dudosa)}.
 */
export async function readLines(rec, img, expect = 3) {
  const H = img.height, even = Array.from({ length: expect }, (_, i) => ({ y0: Math.floor(i * H / expect), y1: Math.floor((i + 1) * H / expect) - 1 }));
  const cuts = [splitLines(img, expect), even];
  const out = []; let confidence = 100;
  for (let i = 0; i < expect; i++) {
    let best = null;
    for (const cut of cuts) {
      const b = cut[i];
      if (best && best.y0 === b.y0 && best.y1 === b.y1) continue;
      const r = await rec(rowsOf(img, b.y0, b.y1));
      const text = stripIcon(r.text);
      const cand = { ...r, text, ok: statLike(text), y0: b.y0, y1: b.y1 };
      if (!best || (cand.ok && !best.ok) || (cand.ok === best.ok && cand.confidence > best.confidence)) best = cand;
    }
    out.push(best.text); confidence = Math.min(confidence, best.ok ? best.confidence : 0);
  }
  return { text: out.join('\n'), confidence };
}
