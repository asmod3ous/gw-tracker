// Vista de una torre (embed de Discord) que comparten el Worker (/tower A3) y el job de OCR (/tower image:…).
import { GW, shareUrl, parseImgUrl } from './gw.js';
import { freshUrl } from './discord.js';
import { matchTower, structureForHp } from '../../js/intel-core.js';

const COLOR = 0x4f8cff, OK = 0x3ba55d;
const ts = (d, f = 'R') => `<t:${Math.floor(new Date(d).getTime() / 1000)}:${f}>`;
const clip = (s, n) => (s = String(s ?? '')).length > n ? s.slice(0, n - 1) + '…' : s;
const md = s => String(s ?? '').replace(/([\\*_~`|>])/g, '\\$1');
export const warTitle = w => `GW #${w.number} vs ${md(w.enemy)}`;

/**
 * Embeds de una torre: quién la calleó, sus capturas guardadas (las 4 más nuevas como imagen) y el link público.
 * @param {{intro?:string}} opt  línea extra arriba (p. ej. "Found from your screenshot")
 * @returns {Promise<{payload:{embeds:object[]}, files:object[]}>}
 */
export async function towerView(gw, w, zone, tower, { site, token, intro = '', fetchFn } = {}) {
  const [reports, call] = await Promise.all([gw.reports(w.id), gw.getCall(w.id, zone, tower.id)]);
  const reps = reports.filter(r => r.zone === zone && r.towerId === tower.id);
  const lines = [];
  if (intro) lines.push(intro);
  if (call) lines.push(`📌 Called by **${md(call.user)}** ${ts(call.at)}`);
  lines.push(reps.length ? `${reps.length} screenshot(s):` : '_No info yet. Send one with `/send-wardata`._');
  reps.slice(-10).forEach(r => lines.push(`• ${r.read?.[1] ? `vs ${md(r.read[1])} · ` : ''}${md(r.nick || '?')} ${r.createdAt ? ts(r.createdAt) : ''}${r.notes ? `\n  > ${md(clip(r.notes, 200))}` : ''}`));
  const share = w.share?.code && new Date(w.share.expiresAt) > new Date() ? `\n🔗 ${shareUrl(site, w.share.code)}` : '';
  const embeds = [{ color: reps.length ? OK : COLOR, title: `${tower.code} · ${clip(tower.name || '?', 60)}${tower.stronghold ? ' · stronghold' : tower.fort ? ' · fortress' : ''}`, description: clip(lines.join('\n') + share, 4000), footer: { text: warTitle(w).replace(/\\/g, '') } }];
  // capturas (las 4 más nuevas): las del bot con su URL vigente; las subidas en el sitio (data URL) como adjunto
  const files = [];
  for (const r of reps.slice(-4).reverse()) {
    const img = await gw.reportImage(w.id, r.id).catch(() => null);
    if (!img) continue;
    const ref = parseImgUrl(img);
    if (ref) { const u = await freshUrl(token, ref.channelId, ref.messageId, fetchFn).catch(() => null); if (u) embeds.push({ color: COLOR, url: site, image: { url: u } }); }
    else if (img.startsWith('data:image/')) {
      const name = `r${files.length + 1}.jpg`;
      files.push({ name, type: 'image/jpeg', data: Uint8Array.from(atob(img.split(',')[1]), c => c.charCodeAt(0)) });
      embeds.push({ color: COLOR, url: site, image: { url: 'attachment://' + name } });
    }
  }
  return { payload: { embeds }, files };
}

const kindOf = t => t.stronghold ? 'main' : t.fort ? 'fort' : 'tower';

/**
 * Busca la torre de la pantalla de torre (nombre del defensor + vida máxima). La vida separa torre (200), fortaleza
 * (~400+) y bastión (~800): primero se busca solo entre las estructuras de ese tipo; si no aparece, entre todas.
 * @param {Object<string,{towers:object[]}>} zones  gw.zones(gid)
 * @returns {{zone, tower, weak?:boolean, score}|null}
 */
export function lookupTower(zones, names, hpMax) {
  const kind = structureForHp(hpMax);
  const all = Object.entries(zones).map(([zone, z]) => ({ zone, towers: z.towers || [] }));
  const same = kind ? all.map(z => ({ ...z, towers: z.towers.filter(t => kindOf(t) === kind) })) : null;
  const m = (same && matchTower(names, same)) || matchTower(names, all);
  if (!m) return null;
  return { zone: m.zone, tower: zones[m.zone].towers.find(t => t.id === m.towerId), weak: !!m.weak, score: m.score };
}
