// Prueba del OCR de Info enemiga en Node: node intel-ocr-sample.mjs mapa.png [duelo.png]
// (cd test && npm i tesseract.js sharp; traineddata eng/kor/chi_sim en lang/, como ocr-sample.mjs)

import Tesseract from 'tesseract.js'; import sharp from 'sharp';
import { readMapCore, readDuelCore } from '../js/intel-core.js';
const opts = { langPath: process.cwd() + '/lang', cacheMethod: 'none' };
const w = await Tesseract.createWorker(['eng','kor','chi_sim'], 1, opts);
const alt = {}; for (const l of ['kor', 'jpn', 'chi_sim']) { alt[l] = await Tesseract.createWorker([l], 1, opts); await alt[l].setParameters({ tessedit_pageseg_mode: '7' }); }
const png = img => sharp(Buffer.from(img.data.buffer), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toBuffer();
for (const [kind, file] of [['map', process.argv[2]], ['duel', process.argv[3]]]) {
  if (!file) continue;
  const meta = await sharp(file).metadata(); const raw = await sharp(file).removeAlpha().raw().toBuffer();
  const env = { width: meta.width, height: meta.height,
    pixels: (sx, sy, sw, sh, scale) => {
      sx=Math.max(0,Math.round(sx)); sy=Math.max(0,Math.round(sy)); sw=Math.max(1,Math.min(meta.width-sx,Math.round(sw))); sh=Math.max(1,Math.min(meta.height-sy,Math.round(sh)));
      const W=Math.max(1,Math.round(sw*scale)),H=Math.max(1,Math.round(sh*scale));
      return sharp(raw,{raw:{width:meta.width,height:meta.height,channels:3}}).extract({left:sx,top:sy,width:sw,height:sh}).resize(W,H).raw().toBuffer().then(b=>({data:b,width:W,height:H,channels:3}));
    },
    recognize: async (img, mode) => {
      const buf = await sharp(Buffer.from(img.data.buffer), {raw:{width:img.width,height:img.height,channels:4}}).png().toBuffer();
      await w.setParameters({ tessedit_pageseg_mode: mode === 'sparse' ? '11' : '7' });
      const d = (await w.recognize(buf, {}, { blocks: true })).data;
      return { text: d.text, confidence: d.confidence, lines: (d.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)) };
    },
    recognizeLang: async (img, lang) => { const d = (await alt[lang].recognize(await png(img))).data; return { text: d.text, confidence: d.confidence }; } };
  console.log(kind, JSON.stringify(await (kind==='map'?readMapCore:readDuelCore)(env)));
}
await w.terminate(); for (const x of Object.values(alt)) await x.terminate();
