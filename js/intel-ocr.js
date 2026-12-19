// OCR en el navegador para la sección "Info enemiga" (mapa de zonas y pantallas de duelo).
// Usa su propio worker de Tesseract con chino simplificado además de inglés y coreano,
// porque los nombres de los rivales suelen venir en esos alfabetos. Se carga solo al leer una captura.
import { readMapCore, readDuelCore, findTowerRings, detectZone } from './intel-core.js';
import { cropWindow } from './crop.js';
import { getPaddle } from './paddle.js';

let workerPromise = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = ok; s.onerror = () => fail(new Error('No se pudo cargar el motor de OCR (¿sin conexión?)'));
    document.head.appendChild(s);
  });
}
function getWorker(onStatus) {
  if (!workerPromise) {
    onStatus('Descargando el motor de OCR…');
    workerPromise = loadTesseract().then(() => Tesseract.createWorker(['eng', 'kor', 'chi_sim'], 1, {
      logger: m => { if (m.status === 'loading language traineddata') onStatus(`Descargando modelos de idioma… ${Math.round((m.progress || 0) * 100)}%`); },
    })).catch(e => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

const altWorkers = {};
/** Workers de un solo idioma (coreano, japonés, chino): solo se crean si un nombre sale dudoso. */
function getAltWorker(lang) {
  if (!altWorkers[lang]) altWorkers[lang] = Tesseract.createWorker([lang], 1).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '7' }); return w; })
    .catch(e => { delete altWorkers[lang]; throw e; });
  return altWorkers[lang];
}

async function loadImage(file) {
  let img;
  try { img = await createImageBitmap(file); }
  catch { throw new Error('No pude abrir la imagen (formato no compatible, por ejemplo HEIC). Usa una captura PNG o JPG.'); }
  return cropWindow(img);
}


function makeEnv(img, worker, paddle) {
  const canvas = document.createElement('canvas');
  return {
    ...(paddle ? { recognizeRec: im => paddle.rec({ ...im, channels: 4 }) } : {}),
    width: img.width, height: img.height,
    pixels(sx, sy, sw, sh, scale) {
      sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy));
      sw = Math.max(1, Math.min(img.width - sx, Math.round(sw))); sh = Math.max(1, Math.min(img.height - sy, Math.round(sh)));
      canvas.width = Math.max(1, Math.round(sw * scale)); canvas.height = Math.max(1, Math.round(sh * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      return { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height, channels: 4 };
    },
    async recognize(im, mode) {
      const c = document.createElement('canvas');
      c.width = im.width; c.height = im.height;
      c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
      await worker.setParameters({ tessedit_pageseg_mode: mode === 'sparse' ? '11' : '7' });
      const { data } = await worker.recognize(c, {}, { blocks: mode === 'sparse' });
      return { text: data.text, confidence: data.confidence, lines: (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)) };
    },
    async recognizeLang(im, lang) {
      const c = document.createElement('canvas');
      c.width = im.width; c.height = im.height;
      c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
      try { const { data } = await (await getAltWorker(lang)).recognize(c); return { text: data.text, confidence: data.confidence }; }
      catch (e) { console.warn('OCR', lang, e); return { text: '', confidence: 0 }; }
    },
  };
}

/**
 * Comprime la captura a JPEG para guardarla en Firestore (cada documento admite ~1 MB).
 * Devuelve un data URL de menos de `maxChars` caracteres.
 */
export async function compressImage(fileOrBitmap, { maxWidth = 1600, maxChars = 700000 } = {}) {
  const img = fileOrBitmap instanceof Blob ? await loadImage(fileOrBitmap) : fileOrBitmap;
  let w = Math.min(maxWidth, img.width), q = 0.8, url = '';
  for (let i = 0; i < 8; i++) {
    const c = document.createElement('canvas');
    c.width = Math.round(w); c.height = Math.round(img.height * w / img.width);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    url = c.toDataURL('image/jpeg', q);
    if (url.length <= maxChars) return url;
    if (q > 0.55) q -= 0.1; else w *= 0.8;
  }
  return url;
}

/** Lee el mapa de una zona: {towers:[{x,y,name,conf}], image (data URL comprimido)}. */
export async function readMap(file, onStatus = () => {}) {
  const img = await loadImage(file);
  const [worker, paddle] = await Promise.all([getWorker(onStatus), getPaddle(onStatus)]);
  const r = await readMapCore(makeEnv(img, worker, paddle), onStatus);
  return { ...r, image: await compressImage(img, { maxWidth: 1400, maxChars: 600000 }) };
}

/** Lee una pantalla de duelo: {defender, defenderAlts, attacker, image}. */
export async function readDuel(file, onStatus = () => {}) {
  const img = await loadImage(file);
  const [worker, paddle] = await Promise.all([getWorker(onStatus), getPaddle(onStatus)]);
  const r = await readDuelCore(makeEnv(img, worker, paddle), onStatus);
  return { ...r, image: await compressImage(img) };
}

/**
 * Lee cualquier captura de la sección: si tiene la barra de zonas y varias torres es un mapa; si no, un duelo.
 * Devuelve {kind:'map', zone, towers, image} o {kind:'duel', defender, defenderAlts, attacker, image}.
 */
export async function readAny(file, onStatus = () => {}) {
  const img = await loadImage(file);
  const k = Math.min(1, 1400 / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const isMap = detectZone(px, c.width, c.height, 4) && findTowerRings(px, c.width, c.height, 4).length >= 3;
  const [worker, paddle] = await Promise.all([getWorker(onStatus), getPaddle(onStatus)]);
  const env = makeEnv(img, worker, paddle);
  if (isMap) return { kind: 'map', ...(await readMapCore(env, onStatus)), image: await compressImage(img, { maxWidth: 1400, maxChars: 600000 }) };
  return { kind: 'duel', ...(await readDuelCore(env, onStatus)), image: await compressImage(img) };
}
