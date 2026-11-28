// OCR en el navegador con Tesseract.js (cargado como <script> global `Tesseract`).
// Pasada 1: imagen completa para ubicar columnas y filas.
// Pasada 2: recorte de cada celda (nombre, ataque, defensa) a escala uniforme.
import { parseScreenshot, refineRow } from './parser.js';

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
function getWorker(onLog) {
  if (!workerPromise) {
    workerPromise = loadTesseract().then(() => Tesseract.createWorker(['eng', 'kor'], 1, {
      logger: m => onLog?.(m),
    })).catch(e => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

async function loadImage(file) {
  const bmp = await createImageBitmap(file);
  return bmp;
}

/** Dibuja una región escalada en escala de grises, invertida y con contraste estirado. */
function prepare(img, sx, sy, sw, sh, scale) {
  sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy));
  sw = Math.max(1, Math.min(img.width - sx, Math.round(sw)));
  sh = Math.max(1, Math.min(img.height - sy, Math.round(sh)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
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
  return c;
}

/**
 * Procesa una captura y devuelve filas {name, rank, off:{w,d,l}, def:{w,d,l}, issues, thumb}.
 * @param {File} file
 * @param {(msg:string)=>void} onStatus
 */
export async function readScreenshot(file, onStatus = () => {}) {
  const worker = await getWorker();
  const img = await loadImage(file);
  const S = Math.max(2, 3500 / img.width);

  onStatus('Leyendo diseño…');
  await worker.setParameters({ tessedit_pageseg_mode: '11' });
  const full = prepare(img, 0, 0, img.width, img.height, S);
  const { data } = await worker.recognize(full, {}, { blocks: true });
  const lines = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
  const { rows, warnings } = parseScreenshot(lines, full.width, full.height);

  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    onStatus(`Fila ${i + 1}/${rows.length}…`);
    const k = (48 / row.textHeight) * S; // escala para que el texto mida ~48px
    const crop = reg => prepare(img, reg.x / S, reg.y / S, reg.w / S, reg.h / S, k);
    await worker.setParameters({ tessedit_pageseg_mode: '7' });
    const n = (await worker.recognize(crop(row.regions.name))).data;
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    const o = (await worker.recognize(crop(row.regions.off))).data.text;
    const d = (await worker.recognize(crop(row.regions.def))).data.text;
    const r = refineRow(row, { nameText: n.text, nameConf: n.confidence, offText: o, defText: d });
    r.thumb = thumbnail(img, row.regions, S);
    r.source = file.name;
    delete r.regions;
    out.push(r);
  }
  if (!rows.length) warnings.push('No encontré jugadores en esta imagen.');
  return { rows: out, warnings };
}

/** Recorte pequeño de la fila completa, para comparar visualmente en la revisión. */
function thumbnail(img, regions, S) {
  const x = regions.name.x / S, y = regions.off.y / S;
  const w = (regions.def.x + regions.def.w) / S - x, h = regions.off.h / S;
  const scale = Math.min(1, 360 / w);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
