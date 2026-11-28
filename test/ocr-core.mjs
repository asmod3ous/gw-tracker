import Tesseract from 'tesseract.js';
import sharp from 'sharp';
import { readCore } from '../js/ocr-core.js';
const w = await Tesseract.createWorker(['eng','kor'],1,{langPath: process.cwd()+'/lang', cacheMethod:'none'});
for (const file of process.argv.slice(2)) {
  const meta = await sharp(file).metadata();
  const env = { width: meta.width, height: meta.height,
    prepare: async () => null };
  const bufCache = {};
  env.prepare = (sx, sy, sw, sh, scale) => {
    sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy));
    sw = Math.max(1, Math.min(meta.width - sx, Math.round(sw))); sh = Math.max(1, Math.min(meta.height - sy, Math.round(sh)));
    const W = Math.max(1, Math.round(sw * scale)), H = Math.max(1, Math.round(sh * scale));
    return { input: { __sharp: { sx, sy, sw, sh, W, H } }, width: W, height: H };
  };
  // el worker de prueba recibe descriptores; los convertimos a buffers antes de reconocer
  const wrap = { setParameters: p => w.setParameters(p), recognize: async (inp, a, b) => {
    const d = inp.__sharp; const buf = await sharp(file).extract({ left: d.sx, top: d.sy, width: d.sw, height: d.sh }).resize(d.W, d.H).grayscale().negate({alpha:false}).normalize().png().toBuffer();
    return w.recognize(buf, a || {}, b || {}); } };
  const t = Date.now();
  const r = await readCore(env, wrap, () => {}, ['default']);
  console.log(file.split('/').pop(), meta.width + 'x' + meta.height, (Date.now()-t)+'ms', JSON.stringify(r.diag.info), 'scale', r.diag.scale, 'tries', JSON.stringify(r.diag.tries), 'warn', r.warnings.join('|'));
  for (const x of r.rows) console.log('  ', x.name, x.rank, Object.values(x.off).join(','), '/', Object.values(x.def).join(','), x.issues.join(';'));
}
await w.terminate();
