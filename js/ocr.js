// OCR en el navegador con Tesseract.js (cargado como <script> global `Tesseract`).
// Pasada 1: imagen completa para ubicar columnas y filas.
// Pasada 2: recorte de cada celda (nombre, ataque, defensa) a escala uniforme.
import { readCore } from './ocr-core.js';
import { getPaddle, canvasPixels } from './paddle.js';
import { cropWindow } from './crop.js';

let workerPromise = null;
let scriptPromise = null;
/** Carga Tesseract.js solo cuando se necesita (al leer capturas), no al abrir la app. */
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  if (!scriptPromise) scriptPromise = new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = ok; s.onerror = () => { scriptPromise = null; fail(new Error('No se pudo cargar el motor de OCR (¿sin conexión?)')); };
    document.head.appendChild(s);
  });
  return scriptPromise;
}
let statusCb = null;
const STATUS = { 'loading tesseract core': 'Descargando el motor de OCR…', 'initializing tesseract': 'Iniciando el motor de OCR…',
  'loading language traineddata': 'Descargando modelos de idioma…', 'initializing api': 'Preparando el OCR…' };
function getWorker() {
  if (!workerPromise) {
    statusCb?.('Descargando el motor de OCR…');
    workerPromise = loadTesseract().then(() => Tesseract.createWorker(['eng', 'kor'], 1, {
      logger: m => { const s = STATUS[m.status]; if (s) statusCb?.(s + (m.status.startsWith('loading') && m.progress ? ` ${Math.round(m.progress * 100)}%` : '')); },
      errorHandler: e => console.error('tesseract', e),
    })).catch(e => { workerPromise = null; throw new Error('No se pudo iniciar el OCR (descarga de Tesseract o de los modelos de idioma): ' + (e?.message || e)); });
  }
  return workerPromise;
}

async function loadImage(file) {
  try { return await cropWindow(await createImageBitmap(file)); }
  catch (e) {
    throw new Error('No pude abrir la imagen (formato no compatible, por ejemplo HEIC). Usa una captura PNG o JPG.');
  }
}

/**
 * Dibuja una región escalada para el OCR (texto claro sobre fondo oscuro -> negro sobre blanco).
 * Modos: 'default' (escala de grises + contraste, leyendo píxeles), 'filter' (filtro del canvas, sin leer píxeles:
 * útil en navegadores que alteran la lectura de píxeles por privacidad) y 'raw' (sin tratar).
 */
function prepare(img, sx, sy, sw, sh, scale, mode = 'default') {
  sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy));
  sw = Math.max(1, Math.min(img.width - sx, Math.round(sw)));
  sh = Math.max(1, Math.min(img.height - sy, Math.round(sh)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if (mode === 'filter' && 'filter' in ctx) ctx.filter = 'grayscale(1) invert(1) contrast(1.8)';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (mode === 'default') {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    const px = d.data;
    let min = 255, max = 0;
    const g = new Uint8ClampedArray(px.length / 4);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      const v = 255 - (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      g[j] = v; if (v < min) min = v; if (v > max) max = v;
    }
    const k = max > min ? 255 / (max - min) : 1;
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      const v = (g[j] - min) * k;
      px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
  }
  return { input: c, width: c.width, height: c.height };
}

/** Datos del navegador útiles para diagnosticar (sin nada personal). */
export function browserInfo() {
  return {
    userAgent: navigator.userAgent, language: navigator.language, hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory, worker: typeof Worker !== 'undefined', offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    wasm: typeof WebAssembly !== 'undefined', crossOriginIsolated: self.crossOriginIsolated, devicePixelRatio: window.devicePixelRatio,
  };
}

/**
 * Procesa una captura y devuelve filas {name, rank, off:{w,d,l}, def:{w,d,l}, issues, thumb} y un diagnóstico.
 * @param {File} file
 * @param {(msg:string)=>void} onStatus
 */
export async function readScreenshot(file, onStatus = () => {}) {
  statusCb = onStatus;
  const img = await loadImage(file);
  const [worker, paddle] = await Promise.all([getWorker(), getPaddle(onStatus)]);
  const env = {
    width: img.width, height: img.height,
    prepare: (sx, sy, sw, sh, scale, mode) => prepare(img, sx, sy, sw, sh, scale, mode),
    thumb: (regions, S) => thumbnail(img, regions, S),
  };
  if (paddle) {
    // nombres y celdas de números con PaddleOCR (lee mejor latino, CJK y símbolos; ver ocr-core.js pickName/pickCell)
    env.recognizeName = (sx, sy, sw, sh, k) => paddle.rec(canvasPixels(prepare(img, sx, sy, sw, sh, k, 'default').input));
    env.recognizeCell = (sx, sy, sw, sh, k) => paddle.lines(canvasPixels(prepare(img, sx, sy, sw, sh, k, 'default').input));
  }
  const res = await readCore(env, worker, onStatus, ['default', 'filter', 'raw']);
  res.rows.forEach(r => { r.source = file.name; });
  res.diag = { ...res.diag, file: file.name || '', type: file.type, bytes: file.size };
  return res;
}

/** Recorte pequeño de la fila completa, para comparar visualmente en la revisión. */
function thumbnail(img, regions, S) {
  const x = regions.name.x / S, y = regions.off.y / S;
  const w = (regions.def.x + regions.def.w) / S - x, h = regions.off.h / S;
  const scale = Math.min(1, 720 / w); // nítida en la tarjeta de revisión (ancho completo)
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
