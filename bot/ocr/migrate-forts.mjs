// Marca las fortalezas (fort: true) en los mapas ya guardados, para los nombres nuevos (AF1/AF2).
// Lee la imagen de cada zona (la del sitio, en Firestore, o la del bot, en el canal privado de Discord), ubica el
// anillo de cada torre guardada y mira el ícono: torre alta = fortaleza. Solo escribe una zona si encuentra
// exactamente 2 fortalezas; no toca ids, nombres, capturas ni calls (solo agrega `fort: true` a 2 torres).
//   node bot/ocr/migrate-forts.mjs            prueba: muestra qué marcaría, no escribe nada
//   node bot/ocr/migrate-forts.mjs --apply    escribe
// Entorno: FIREBASE_SA, DISCORD_TOKEN (para las imágenes del bot). Lo corre .github/workflows/bot-migrate-forts.yml.
import sharp from 'sharp';
import { findTowerRings, ringGlyph } from '../../js/intel-core.js';
import { orderTowers, zoneTitle } from '../../js/towers.js';
import { Firestore } from '../lib/firestore.js';
import { parseImgUrl } from '../lib/gw.js';
import { freshUrl } from '../lib/discord.js';

const apply = process.argv.includes('--apply'), E = process.env;
const fs = new Firestore(JSON.parse(E.FIREBASE_SA), E.FIRESTORE_EMULATOR ? { emulator: E.FIRESTORE_EMULATOR } : {});

async function loadImage(src) {
  if (!src) return null;
  if (src.startsWith('data:image/')) return Buffer.from(src.split(',')[1], 'base64');
  const ref = parseImgUrl(src);
  const url = ref ? await freshUrl(E.DISCORD_TOKEN, ref.channelId, ref.messageId) : /^https:/.test(src) ? src : null;
  if (!url) return null;
  const r = await fetch(url); return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

/** Devuelve las torres con `fort` marcado según la imagen, o {error}. */
export async function detectForts(buf, towers) {
  const meta = await sharp(buf).metadata(), W = meta.width, H = meta.height, raw = await sharp(buf).removeAlpha().raw().toBuffer();
  const rings = findTowerRings(raw, W, H, 3);
  if (!rings.length) return { error: 'no rings' };
  const d = rings.map(r => r.d).sort((a, b) => a - b)[rings.length >> 1];
  const used = new Set();
  const out = towers.map(tw => {
    if (tw.stronghold) return { ...tw };
    // el marcador guardado está sobre el retrato, 0.6·d a la izquierda del centro del anillo
    const ex = tw.x * W + 0.6 * d, ey = tw.y * H;
    let best = null, bd = d * 1.2;
    for (const r of rings) { const dd = Math.hypot(r.x - ex, r.y - ey); if (dd < bd && !used.has(r)) { bd = dd; best = r; } }
    if (!best) return { ...tw };
    used.add(best);
    const { fort, ...rest } = tw;
    return ringGlyph(raw, W, H, 3, best).fort ? { ...rest, fort: true } : rest;
  });
  const n = out.filter(t => t.fort).length;
  return n === 2 ? { towers: out } : { error: `found ${n} fortresses` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let done = 0, skipped = 0, failed = 0;
  console.log(apply ? '== APLICANDO ==' : '== PRUEBA (no escribe; usa --apply para escribir) ==');
  for (const clan of await fs.list('clans', ['name'])) {
    for (const war of await fs.list(`clans/${clan.id}/gwars`, ['enemy', 'number'])) {
      for (const z of await fs.list(`clans/${clan.id}/gwars/${war.id}/zones`)) {
        const label = `${clan.name || clan.id} · GW #${war.number} vs ${war.enemy} · ${zoneTitle(z.id)}`;
        if ((z.towers || []).some(t => t.fort)) { skipped++; console.log(`= ${label}: ya tiene fortalezas`); continue; }
        try {
          const buf = await loadImage(z.image);
          if (!buf) { failed++; console.log(`✘ ${label}: sin imagen`); continue; }
          const r = await detectForts(buf, z.towers || []);
          if (r.error) { failed++; console.log(`✘ ${label}: ${r.error} (se puede marcar a mano en Editar torres)`); continue; }
          console.log(`✔ ${label}: ${orderTowers(r.towers, z.id).filter(t => t.fort).map(t => `${t.code} ${t.name}`).join(', ')}`);
          if (apply) await fs.commit([{ update: `clans/${clan.id}/gwars/${war.id}/zones/${z.id}`, data: { towers: r.towers } }]);
          done++;
        } catch (e) { failed++; console.log(`✘ ${label}: ${e.message}`); }
      }
    }
  }
  console.log(`\n${apply ? 'Marcadas' : 'Se marcarían'}: ${done} zona(s) · ya listas: ${skipped} · sin cambios: ${failed}`);
}
