import Tesseract from 'tesseract.js';
import sharp from 'sharp';
import { parseScreenshot, refineRow } from '../js/parser.js';
const files = process.argv.slice(2);
const w = await Tesseract.createWorker(['eng','kor'],1,{langPath: process.cwd()+'/lang', cacheMethod:'none'});
async function crop(file, S, reg, th) {
  const k = 48 / th; // escala para que el texto mida ~48px
  const meta = await sharp(file).metadata();
  const x = Math.max(0, Math.round(reg.x / S)), y = Math.max(0, Math.round(reg.y / S));
  const ww = Math.min(meta.width - x, Math.round(reg.w / S)), hh = Math.min(meta.height - y, Math.round(reg.h / S));
  return sharp(file).extract({ left: x, top: y, width: ww, height: hh }).resize(Math.round(ww * S * k)).grayscale().negate({alpha:false}).normalize().png().toBuffer();
}
for (const file of files) {
  const meta = await sharp(file).metadata();
  const S=Math.max(2,3500/meta.width);
  const buf = await sharp(file).resize(Math.round(meta.width*S)).grayscale().negate({alpha:false}).normalize().png().toBuffer();
  const t=Date.now();
  await w.setParameters({ tessedit_pageseg_mode: '11' });
  const { data } = await w.recognize(buf, {}, {blocks:true});
  const lines = data.blocks.flatMap(b=>b.paragraphs.flatMap(p=>p.lines));
  const res = parseScreenshot(lines, meta.width*S, meta.height*S);
  const out=[];
  for (const row of res.rows) {
    await w.setParameters({ tessedit_pageseg_mode: '7' });
    const n = (await w.recognize(await crop(file,S,row.regions.name,row.textHeight))).data;
    await w.setParameters({ tessedit_pageseg_mode: '6' });
    const o = (await w.recognize(await crop(file,S,row.regions.off,row.textHeight))).data.text;
    const d = (await w.recognize(await crop(file,S,row.regions.def,row.textHeight))).data.text;
    const r = refineRow(row,{nameText:n.text,nameConf:n.confidence,offText:o,defText:d});
    out.push(`${r.name}|${r.rank}|${Object.values(r.off)}|${Object.values(r.def)}|${r.issues}`);
  }
  console.log(file, (Date.now()-t)+'ms\n  '+out.join('\n  '));
}
await w.terminate();
