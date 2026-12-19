// Carga PaddleOCR (PP-OCRv6 small) en el navegador con onnxruntime-web, solo cuando se leen capturas.
// Si algo falla (sin WebAssembly, sin conexión), devuelve null y el OCR sigue solo con Tesseract.
import { parseDict, makeRecognizer, readLines } from './paddle-rec.js';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const MODEL = new URL('../models/ppocr/rec.onnx', import.meta.url).href;
const DICT = new URL('../models/ppocr/dict.txt', import.meta.url).href;

let promise = null;

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}

/** Descarga el modelo con progreso (≈21 MB, el navegador lo guarda en caché para las próximas veces). */
async function fetchModel(onStatus) {
  const res = await fetch(MODEL);
  if (!res.ok) throw new Error('modelo ' + res.status);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const buf = new Uint8Array(total), reader = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf.set(value, got); got += value.length;
    onStatus?.(`Descargando modelo de nombres (chino/japonés)… ${Math.round(got / total * 100)}%`);
  }
  return buf.subarray(0, got);
}

/**
 * @returns {Promise<{rec:(img)=>Promise<{text,confidence}>, lines:(img, n?)=>Promise<{text,confidence}>}|null>}
 *   img = {data, width, height, channels?} con tinta oscura sobre fondo claro.
 */
export function getPaddle(onStatus) {
  if (!promise) promise = (async () => {
    if (typeof WebAssembly === 'undefined') return null;
    if (!window.ort) await loadScript(ORT + 'ort.wasm.min.js');
    const ort = window.ort;
    ort.env.wasm.wasmPaths = ORT;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    const [model, dict] = await Promise.all([fetchModel(onStatus), fetch(DICT).then(r => { if (!r.ok) throw new Error('dict ' + r.status); return r.text(); })]);
    onStatus?.('Preparando el modelo de nombres…');
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const rec = makeRecognizer(ort, session, parseDict(dict));
    return { rec, lines: (img, n = 3) => readLines(rec, img, n) };
  })().catch(e => { console.warn('PaddleOCR no disponible, sigo solo con Tesseract:', e); return null; });
  return promise;
}

/** Píxeles de un canvas, listos para `rec`. */
export function canvasPixels(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height, channels: 4 };
}
