// Job de OCR del bot de Discord (lo corre .github/workflows/bot-ocr.yml):
//   node bot/ocr/run.mjs <jobId>          lee botJobs/{jobId} de Firestore, hace el OCR, guarda y edita la respuesta en Discord
//   node bot/ocr/run.mjs --local a.png …  solo OCR de archivos locales (pruebas): dice si es mapa o duelo y qué leyó
// Mismo OCR que el sitio (js/intel-core.js + PaddleOCR de js/paddle-rec.js), igual que test/paddle-sample.mjs.
// Entorno (job real): FIREBASE_SA, DISCORD_TOKEN, STORAGE_CHANNEL_ID, SITE_URL (la URL del Worker viene en el job)
import Tesseract from 'tesseract.js'; import sharp from 'sharp'; import * as ort from 'onnxruntime-web';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { readMapCore, readDuelCore, detectZone, findTowerRings, matchTower, keepTowerIds } from '../../js/intel-core.js';
import { parseDict, makeRecognizer } from '../../js/paddle-rec.js';
import { orderTowers, towerCode } from '../../js/towers.js';
import { Firestore } from '../lib/firestore.js';
import { GW, shareUrl, imgUrl } from '../lib/gw.js';
import { editOriginal, storeFile } from '../lib/discord.js';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const LANGS = ['eng', 'kor', 'chi_sim', 'chi_tra', 'jpn'];

// ---------- motor OCR ----------
let engine;
async function getEngine() {
  if (engine) return engine;
  // los traineddata vienen en los paquetes @tesseract.js-data/*; tesseract.js quiere todos en una carpeta
  const langDir = path.join(here, '.lang'); fs.mkdirSync(langDir, { recursive: true });
  for (const l of LANGS) {
    const dst = path.join(langDir, l + '.traineddata.gz');
    if (!fs.existsSync(dst)) fs.copyFileSync(path.join(here, 'node_modules/@tesseract.js-data', l, '4.0.0_best_int', l + '.traineddata.gz'), dst);
  }
  const opts = { langPath: langDir, cacheMethod: 'none' };
  const session = await ort.InferenceSession.create(fs.readFileSync(path.join(root, 'models/ppocr/rec.onnx')));
  const rec = makeRecognizer(ort, session, parseDict(fs.readFileSync(path.join(root, 'models/ppocr/dict.txt'), 'utf8')));
  const [intelW, ...alts] = await Promise.all([Tesseract.createWorker(['eng', 'kor', 'chi_sim'], 1, opts), ...['kor', 'jpn', 'chi_sim', 'chi_tra'].map(l => Tesseract.createWorker([l], 1, opts))]);
  const alt = {}; for (const [i, l] of ['kor', 'jpn', 'chi_sim', 'chi_tra'].entries()) { alt[l] = alts[i]; await alts[i].setParameters({ tessedit_pageseg_mode: '7' }); }
  engine = { rec, intelW, alt, close: () => Promise.all([intelW, ...alts].map(w => w.terminate())) };
  return engine;
}

const png = im => sharp(Buffer.from(im.data.buffer, im.data.byteOffset, im.data.length), { raw: { width: im.width, height: im.height, channels: im.channels || 4 } }).png().toBuffer();

/** OCR de una captura (Buffer): {kind:'map', zone, towers} | {kind:'duel', defender, defenderAlts, attacker} | {kind:'unknown'} */
export async function readImage(buf) {
  const { rec, intelW, alt } = await getEngine();
  const meta = await sharp(buf).metadata(), raw = await sharp(buf).removeAlpha().raw().toBuffer();
  const base = () => sharp(raw, { raw: { width: meta.width, height: meta.height, channels: 3 } });
  const clip = (sx, sy, sw, sh) => { sx = Math.max(0, Math.round(sx)); sy = Math.max(0, Math.round(sy)); return { left: sx, top: sy, width: Math.max(1, Math.min(meta.width - sx, Math.round(sw))), height: Math.max(1, Math.min(meta.height - sy, Math.round(sh))) }; };
  const env = { width: meta.width, height: meta.height,
    pixels: async (sx, sy, sw, sh, k) => { const c = clip(sx, sy, sw, sh), W = Math.max(1, Math.round(c.width * k)), H = Math.max(1, Math.round(c.height * k)); return { data: await base().extract(c).resize(W, H).raw().toBuffer(), width: W, height: H, channels: 3 }; },
    recognize: async (im, mode) => { await intelW.setParameters({ tessedit_pageseg_mode: mode === 'sparse' ? '11' : '7' }); const d = (await intelW.recognize(await png(im), {}, { blocks: true })).data; return { text: d.text, confidence: d.confidence, lines: (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines)) }; },
    recognizeLang: async (im, lang) => { const d = (await alt[lang].recognize(await png(im))).data; return { text: d.text, confidence: d.confidence }; },
    recognizeRec: im => rec(im) };
  const zone = detectZone(raw, meta.width, meta.height, 3);
  if (zone && findTowerRings(raw, meta.width, meta.height, 3).length >= 3) return { kind: 'map', ...(await readMapCore(env)), width: meta.width, height: meta.height };
  const d = await readDuelCore(env);
  if (d.ranks || d.defender) return { kind: 'duel', ...d };
  return { kind: 'unknown' };
}

// ---------- job ----------
const md = s => String(s ?? '').replace(/([\\*_~`|>])/g, '\\$1');
const clipS = (s, n) => (s = String(s ?? '')).length > n ? s.slice(0, n - 1) + '…' : s;

export async function runJob(jobId) {
  const E = process.env;
  const fsx = new Firestore(JSON.parse(E.FIREBASE_SA), E.FIRESTORE_EMULATOR ? { emulator: E.FIRESTORE_EMULATOR } : {});
  const job = await fsx.get(`botJobs/${jobId}`);
  if (!job) { console.log('job no encontrado (ya procesado?)'); return; }
  const gw = new GW(fsx, job.clanId), by = 'discord:' + job.user.id, site = E.SITE_URL || 'https://asmod3ous.github.io/gw-tracker/';
  const reply = (payload) => editOriginal(job.appId, job.token, payload).catch(e => console.error('editOriginal', e.message));
  try {
    const war = await fsx.get(gw.p(job.gid));
    if (!war) throw new Error('the war no longer exists');
    const title = `GW #${war.number} vs ${md(war.enemy)}`;
    const embeds = [];
    for (const [i, im] of job.images.entries()) {
      const res = await fetch(im.url); if (!res.ok) { embeds.push({ color: 0xed4245, description: `Image ${i + 1}: could not download it.` }); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      const r = await readImage(buf);
      console.log(`imagen ${i + 1}: ${r.kind}${r.zone ? ' zona ' + r.zone : ''}`);
      const file = { name: im.name || `img${i + 1}.png`, type: 'image/' + (/\.jpe?g$/i.test(im.name || '') ? 'jpeg' : 'png'), data: buf };

      if (job.kind === 'zones') {
        if (r.kind !== 'map' || !r.zone) { embeds.push({ color: 0xed4245, description: `Image ${i + 1}: this doesn't look like a zone map (I can't see the 3-part zone bar at the bottom right).` }); continue; }
        const old = await gw.zone(job.gid, r.zone);
        const towers = keepTowerIds(r.towers, old?.towers || []);
        const ref = await storeFile(E.DISCORD_TOKEN, job.storageChannelId || E.STORAGE_CHANNEL_ID, file, `${title} · zone ${r.zone} · ${job.user.name}`);
        await gw.saveZone(job.gid, r.zone, { image: imgUrl(job.botUrl || E.BOT_URL, ref), towers, by });
        const ordered = orderTowers(towers);
        const doubt = new Set(r.towers.filter(t => !t.name || (t.conf != null && t.conf < 70)).map(t => t.name));
        const list = ordered.map(t => `\`${towerCode(r.zone, t.n).padEnd(5)}\` ${md(t.name || '?')}${t.stronghold ? ' ★' : ''}${doubt.has(t.name) ? ' ❔' : ''}`).join('\n');
        embeds.push({ color: 0x3ba55d, title: `Zone ${r.zone}: ${towers.length} towers${old ? ' (map replaced, info kept)' : ''}`, description: clipS(list, 4000), thumbnail: { url: ref.url } });
      } else {
        if (r.kind !== 'duel') { embeds.push({ color: 0xed4245, description: 'This doesn\'t look like a duel (VS) screenshot.' }); continue; }
        const zones = await gw.zones(job.gid);
        const zl = Object.entries(zones).map(([zone, z]) => ({ zone, towers: z.towers }));
        const m = zl.length ? matchTower([r.defender, ...(r.defenderAlts || [])], zl) : null;
        const tower = m ? zones[m.zone].towers.find(t => t.id === m.towerId) : null;
        const ref = await storeFile(E.DISCORD_TOKEN, job.storageChannelId || E.STORAGE_CHANNEL_ID, file, `${title} · ${tower ? towerCode(m.zone, tower.n) + ' ' + tower.name : 'unassigned'} · ${job.user.name}`);
        await gw.addReport(job.gid, { zone: m?.zone || '', towerId: m?.towerId || '', name: tower?.name || '', read: [r.defender || '', r.attacker || ''], notes: job.notes || '', by, nick: job.user.name }, imgUrl(job.botUrl || E.BOT_URL, ref));
        if (tower) embeds.push({ color: m.weak ? 0xf0b232 : 0x3ba55d, thumbnail: { url: ref.url },
          description: `✅ Saved to **${towerCode(m.zone, tower.n)}** ${md(tower.name)}${tower.stronghold ? ' ★' : ''}${m.weak ? `\n⚠️ Probable match (read "${md(r.defender)}"). If it's wrong, move it on the website.` : ''}${job.notes ? `\n> ${md(job.notes)}` : ''}` });
        else embeds.push({ color: 0xf0b232, thumbnail: { url: ref.url },
          description: `⚠️ Saved, but I couldn't match the defender "${md(r.defender || '?')}" to a tower${zl.length ? '' : ' (no zone maps yet)'}.\nAssign it on the website, or send it again with \`tower:\` (e.g. \`z1-10\`).` });
      }
    }
    const link = war.share?.code && new Date(war.share.expiresAt) > new Date() ? `🔗 ${shareUrl(site, war.share.code)}` : '';
    await reply({ content: [title, link].filter(Boolean).join('\n'), embeds: embeds.slice(0, 10) });
  } catch (e) {
    console.error(e);
    await reply({ embeds: [{ color: 0xed4245, description: '⚠️ OCR failed: ' + clipS(e.message, 300) }] });
  } finally {
    await fsx.delete(`botJobs/${jobId}`).catch(() => {});
  }
}

const args = process.argv[1] === fileURLToPath(import.meta.url) ? process.argv.slice(2) : null;
if (!args) { /* importado (pruebas) */ }
else if (args[0] === '--local') {
  for (const f of args.slice(1)) {
    const r = await readImage(fs.readFileSync(f));
    console.log('##', f, r.kind, r.kind === 'map' ? `zona ${r.zone}` : '');
    if (r.kind === 'map') for (const t of orderTowers(r.towers)) console.log(`  ${towerCode(r.zone, t.n)}\t${t.name}\t(${t.conf})${t.stronghold ? ' ★' : ''}`);
    if (r.kind === 'duel') console.log('  defensor:', r.defender, '| atacante:', r.attacker, '| alts:', (r.defenderAlts || []).join(' / '));
  }
} else if (args[0]) await runJob(args[0]);
else { console.error('uso: node run.mjs <jobId> | --local imagen…'); process.exitCode = 1; }
if (args) await closeEngine();
export async function closeEngine() { await engine?.close(); engine = null; }
