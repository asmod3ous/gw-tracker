// Núcleo del OCR, sin DOM: recibe un "entorno" (imagen + cómo recortarla) y un worker de Tesseract.
// Lo usan el navegador (ocr.js) y las pruebas en Node.
import { parseScreenshot, refineRow, correctedScale, parseStatCell } from './parser.js';

const completeRow = r => r.name && ['off', 'def'].every(s => ['w', 'd', 'l'].every(k => r[s][k] != null));
const completeness = rows => (rows.length ? rows.filter(completeRow).length / rows.length : 0);

/** Escala base: texto grande para el OCR sin pasar de ~20 megapíxeles (móviles con poca memoria). */
export function baseScale(w, h) {
  return Math.max(0.5, Math.min(Math.max(2, 3500 / w), Math.sqrt(20e6 / (w * h))));
}

async function pass1(env, worker, S, mode) {
  await worker.setParameters({ tessedit_pageseg_mode: '11' });
  const full = env.prepare(0, 0, env.width, env.height, S, mode);
  const { data } = await worker.recognize(full.input, {}, { blocks: true });
  const lines = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
  const parsed = parseScreenshot(lines, full.width, full.height);
  return { ...parsed, S, lines: lines.length };
}

const HANGUL = /\p{Script=Hangul}/u;
const mostlyHangul = s => { const c = [...String(s || '').replace(/\s+/g, '')]; return c.length > 0 && c.filter(x => HANGUL.test(x)).length >= c.length / 2; };
const nameArgs = (reg, S, k) => [reg.x / S, reg.y / S, reg.w / S, reg.h / S, k];
/**
 * Elige entre la lectura del nombre de Tesseract y la de PaddleOCR (paddle-rec.js). Paddle lee mucho mejor latino,
 * chino, japonés y símbolos (Ivich/lvich, 3rn1n3n/3m1n3n, letras finales perdidas), pero no trae hangul:
 * si Tesseract ve coreano, se queda Tesseract.
 */
export function pickName(tess, pad) {
  if (!pad?.text) return tess;
  if (mostlyHangul(tess.text) && (tess.confidence ?? 0) >= 50) return tess;
  if (pad.confidence >= 80 || pad.confidence >= (tess.confidence ?? 0)) return { text: pad.text, confidence: pad.confidence };
  return tess;
}

/**
 * Celda de estadísticas: Tesseract confunde "2 Draw(s)" con "20raw(s)" o "2 Losses" con "2105565";
 * la lectura línea por línea de Paddle se usa si saca al menos tantos números como la de Tesseract.
 */
export function pickCell(tess, pad) {
  if (!pad?.text) return { text: tess, trusted: false };
  const p = parseStatCell(pad.text), t = parseStatCell(tess);
  const n = c => Object.values(c).filter(v => v != null).length;
  if (n(p) === 0) return { text: tess, trusted: false };
  // por línea: lo que leyó Paddle y, si le faltó alguna, lo de Tesseract
  const v = k => p[k] ?? t[k];
  const text = ['w', 'd', 'l'].every(k => v(k) != null) ? `${v('w')} Wins\n${v('d')} Draw(s)\n${v('l')} Losses` : pad.text;
  // las 3 líneas leídas con seguridad: si la pasada 1 dice otra cosa, la equivocada es la pasada 1
  return { text, trusted: n(p) === 3 && pad.confidence >= 90 };
}

/** Una lectura completa con un modo de preprocesado; ajusta la escala si el texto sale muy grande o muy pequeño. */
async function readOnce(env, worker, onStatus, mode) {
  const cap = Math.sqrt(20e6 / (env.width * env.height));
  const S0 = baseScale(env.width, env.height);
  onStatus('Leyendo diseño…');
  let best = await pass1(env, worker, S0, mode);
  const tries = [{ S: S0, rows: best.rows.length, info: best.info }];
  const better = (a, b) => a.rows.length > b.rows.length || (a.rows.length === b.rows.length && completeness(a.rows) > completeness(b.rows));
  let candidates = [];
  const fixed = correctedScale(best.info, S0);
  if (best.rows.length === 0) candidates = [S0 * 0.5, S0 * 1.6];
  else if (fixed) candidates = [fixed];
  for (const c of candidates) {
    const S = Math.max(0.4, Math.min(cap * 1.2, c));
    if (Math.abs(S - best.S) / best.S < 0.1) continue;
    onStatus('Ajustando tamaño…');
    const r = await pass1(env, worker, S, mode);
    tries.push({ S, rows: r.rows.length, info: r.info });
    if (better(r, best)) best = r;
  }
  const { rows, warnings, info, S } = best;
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    onStatus(`Fila ${i + 1}/${rows.length}…`);
    const k = (48 / row.textHeight) * S; // escala para que el texto mida ~48px
    const crop = reg => env.prepare(reg.x / S, reg.y / S, reg.w / S, reg.h / S, k, mode).input;
    await worker.setParameters({ tessedit_pageseg_mode: '7' });
    let n = (await worker.recognize(crop(row.regions.name))).data;
    if (env.recognizeName) n = pickName(n, await env.recognizeName(...nameArgs(row.regions.name, S, k)));
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
    let o = (await worker.recognize(crop(row.regions.off))).data.text;
    let d = (await worker.recognize(crop(row.regions.def))).data.text;
    const trusted = {};
    if (env.recognizeCell) {
      for (const side of ['off', 'def']) {
        const c = pickCell(side === 'off' ? o : d, await env.recognizeCell(...nameArgs(row.regions[side], S, k)));
        if (side === 'off') o = c.text; else d = c.text;
        trusted[side] = c.trusted;
      }
    }
    const r = refineRow(row, { nameText: n.text, nameConf: n.confidence, offText: o, defText: d, trusted });
    r.thumb = env.thumb?.(row.regions, S);
    delete r.regions;
    out.push(r);
  }
  if (!rows.length) warnings.push('No encontré jugadores en esta imagen.');
  const comp = completeness(out);
  if (rows.length && comp < 0.9) warnings.push(`Solo ${Math.round(comp * 100)}% de las filas se leyó completa: revisa los números marcados.`);
  if (env.width < 900) warnings.push(`La imagen es pequeña (${env.width} px de ancho): sube la captura original, sin reducirla, para leer mejor.`);
  return { rows: out, warnings, diag: { mode, scale: +S.toFixed(2), tries: tries.map(t => ({ ...t, S: +t.S.toFixed(2) })), info, complete: +completeness(out).toFixed(2) } };
}

/**
 * Lee una captura. Prueba los modos de preprocesado en orden y se queda con el mejor:
 * si el primero lee bien (>=90% de filas completas) no gasta tiempo en los demás.
 */
export async function readCore(env, worker, onStatus = () => {}, modes = ['default']) {
  const attempts = [];
  let best = null;
  for (const mode of modes) {
    const r = await readOnce(env, worker, onStatus, mode);
    attempts.push(r.diag);
    const better = !best || r.rows.length > best.rows.length || (r.rows.length === best.rows.length && r.diag.complete > best.diag.complete);
    if (better) best = r;
    if (r.rows.length && r.diag.complete >= 0.9) break;
  }
  best.diag = { ...best.diag, width: env.width, height: env.height, attempts };
  return best;
}
