// OCR real en Node con Tesseract + PaddleOCR, igual que en el navegador:
//   node test/paddle-sample.mjs tabla.png mapa.png duelo.png ...   (tabla de temporada, mapa o duelo; se detecta solo)
// Requiere: npm i tesseract.js@5 sharp onnxruntime-web @tesseract.js-data/{eng,kor,chi_sim,chi_tra,jpn}
// y los traineddata (.traineddata.gz de 4.0.0_best_int) en test/lang/.
import Tesseract from 'tesseract.js'; import sharp from 'sharp'; import * as ort from 'onnxruntime-web'; import fs from 'fs';
import { readCore } from '../js/ocr-core.js';
import { readMapCore, readDuelCore, detectZone, findTowerRings } from '../js/intel-core.js';
import { parseDict, makeRecognizer, readLines } from '../js/paddle-rec.js';

const root = new URL('..', import.meta.url).pathname, opts = { langPath: root + 'test/lang', cacheMethod: 'none' };
const session = await ort.InferenceSession.create(fs.readFileSync(root + 'models/ppocr/rec.onnx'));
const rec = makeRecognizer(ort, session, parseDict(fs.readFileSync(root + 'models/ppocr/dict.txt', 'utf8')));
const tableW = await Tesseract.createWorker(['eng', 'kor'], 1, opts);
const intelW = await Tesseract.createWorker(['eng', 'kor', 'chi_sim'], 1, opts);
const alt = {}; for (const l of ['kor', 'jpn', 'chi_sim', 'chi_tra']) { alt[l] = await Tesseract.createWorker([l], 1, opts); await alt[l].setParameters({ tessedit_pageseg_mode: '7' }); }
const png = im => sharp(Buffer.from(im.data.buffer, im.data.byteOffset, im.data.length), { raw: { width: im.width, height: im.height, channels: im.channels || 4 } }).png().toBuffer();
const rgba = async buf => { const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height, channels: 4 }; };

for (const file of process.argv.slice(2)) {
  const meta = await sharp(file).metadata(), raw = await sharp(file).removeAlpha().raw().toBuffer();
  const base = () => sharp(raw, { raw: { width: meta.width, height: meta.height, channels: 3 } });
  const clip = (sx, sy, sw, sh) => { sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy)); return { left: sx, top: sy, width: Math.max(1, Math.min(meta.width - sx, Math.round(sw))), height: Math.max(1, Math.min(meta.height - sy, Math.round(sh))) }; };
  const isMap = detectZone(raw, meta.width, meta.height, 3) && findTowerRings(raw, meta.width, meta.height, 3).length >= 3;
  const isTable = !isMap && /participants|current season/i.test((await tableW.recognize(await base().png().toBuffer())).data.text);
  if (isTable) {
    const prep = (sx, sy, sw, sh, k) => { const c = clip(sx, sy, sw, sh); return base().extract(c).resize(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))).grayscale().negate({ alpha: false }).normalize().png().toBuffer(); };
    const env = { width: meta.width, height: meta.height, prepare: (sx, sy, sw, sh, k) => { const c = clip(sx, sy, sw, sh); return { input: prep(sx, sy, sw, sh, k), width: Math.max(1, Math.round(c.width * k)), height: Math.max(1, Math.round(c.height * k)) }; },
      recognizeName: async (...a) => rec(await rgba(await prep(...a))), recognizeCell: async (...a) => readLines(rec, await rgba(await prep(...a))) };
    const worker = { recognize: async (i, ...a) => tableW.recognize(await i, ...a), setParameters: p => tableW.setParameters(p) };
    const r = await readCore(env, worker);
    console.log('## tabla', file); for (const x of r.rows) console.log(`  ${x.name}\t${Object.values(x.off)}\t${Object.values(x.def)}\t${x.issues.join('; ')}`);
    continue;
  }
  const env = { width: meta.width, height: meta.height,
    pixels: async (sx, sy, sw, sh, k) => { const c = clip(sx, sy, sw, sh), W = Math.max(1, Math.round(c.width * k)), H = Math.max(1, Math.round(c.height * k)); return { data: await base().extract(c).resize(W, H).raw().toBuffer(), width: W, height: H, channels: 3 }; },
    recognize: async (im, mode) => { await intelW.setParameters({ tessedit_pageseg_mode: mode === 'sparse' ? '11' : '7' }); const d = (await intelW.recognize(await png(im), {}, { blocks: true })).data; return { text: d.text, confidence: d.confidence, lines: (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)) }; },
    recognizeLang: async (im, lang) => { const d = (await alt[lang].recognize(await png(im))).data; return { text: d.text, confidence: d.confidence }; },
    recognizeRec: im => rec(im) };
  if (isMap) { const r = await readMapCore(env); console.log('## mapa zona', r.zone, file); for (const t of r.towers) console.log(`  ${t.name} (${t.conf})  [${t.alts.join(' | ')}]`); }
  else { const r = await readDuelCore(env); console.log('## duelo', file, '\n  defensor:', r.defender, ' atacante:', r.attacker, ' alts:', r.defenderAlts.join(' | ')); }
}
await tableW.terminate(); await intelW.terminate(); for (const x of Object.values(alt)) await x.terminate();
