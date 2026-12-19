// Bot de Discord de GW Tracker en Cloudflare Workers (plan gratis).
// Discord llama a POST /interactions con cada comando; el Worker responde "pensando…" al instante y termina el
// trabajo en segundo plano (ctx.waitUntil), editando después la respuesta. El OCR no corre aquí: se encola en
// Firestore (botJobs) y se lanza el workflow de GitHub Actions bot-ocr.yml, que edita la respuesta al terminar.
//
// Variables (secretos del Worker, los sube el deploy desde los secrets de GitHub):
//   DISCORD_PUBLIC_KEY, DISCORD_APP_ID, DISCORD_TOKEN, DISCORD_GUILD_ID, STORAGE_CHANNEL_ID, CLAN_ID,
//   FIREBASE_SA (JSON de la cuenta de servicio), GH_TOKEN (token con Actions: write sobre el repo)
// Variables normales (wrangler.toml): GH_REPO, GH_REF, SITE_URL, BOT_URL (opcional; por defecto el origen del Worker)
import { verifyDiscord, api, editOriginal, storeFile, freshUrl, options, displayName, userId, hasPerm, PERM, EPHEMERAL } from '../lib/discord.js';
import { Firestore } from '../lib/firestore.js';
import { GW, ZONES, shareUrl, imgUrl, parseImgUrl } from '../lib/gw.js';
import { parseTowerCode, towerCode } from '../../js/towers.js';

const COLOR = 0x4f8cff, OK = 0x3ba55d, WARN = 0xf0b232, ERR = 0xed4245;
const ts = (d, f = 'R') => `<t:${Math.floor(new Date(d).getTime() / 1000)}:${f}>`;
const clip = (s, n) => (s = String(s ?? '')).length > n ? s.slice(0, n - 1) + '…' : s;
const md = s => String(s ?? '').replace(/([\\*_~`|>])/g, '\\$1');
const twLabel = (z, tw) => `**${towerCode(z, tw.n)}** ${md(tw.name || '?')}${tw.stronghold ? ' ★' : ''}`;

export class UserError extends Error {}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname.startsWith('/img/')) return image(url, env);
    if (req.method === 'GET') return new Response('GW Tracker bot OK');
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const body = await req.text();
    if (!await verifyDiscord(env.DISCORD_PUBLIC_KEY, req.headers.get('x-signature-ed25519'), req.headers.get('x-signature-timestamp'), body))
      return new Response('Bad signature', { status: 401 });
    const it = JSON.parse(body);
    if (it.type === 1) return json({ type: 1 }); // PING
    if (it.type !== 2) return json({ type: 4, data: { content: 'Unsupported interaction.', flags: EPHEMERAL } });
    return handle(it, env, ctx, url.origin);
  },
};

const json = o => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const reply = (content, embeds, ephemeral) => json({ type: 4, data: { content, embeds, flags: ephemeral ? EPHEMERAL : 0, allowed_mentions: { parse: [] } } });

/** Responde "pensando…" y corre `work` en segundo plano; lo que devuelva (o el error) reemplaza la respuesta. */
function deferred(it, env, ctx, work, ephemeral = false) {
  ctx.waitUntil((async () => {
    let out;
    try { out = await work(); }
    catch (e) {
      out = { embeds: [{ color: ERR, description: e instanceof UserError ? e.message : '⚠️ Something went wrong: ' + clip(e.message, 300) }] };
      if (!(e instanceof UserError)) console.error(e.stack || e);
    }
    if (out === null) return; // otro (el job de OCR) editará la respuesta
    try { await editOriginal(env.DISCORD_APP_ID, it.token, out.payload || out, out.files || []); }
    catch (e) { console.error('editOriginal', e.message); }
  })());
  return json({ type: 5, data: { flags: ephemeral ? EPHEMERAL : 0 } });
}

export function context(env, origin) {
  const fs = new Firestore(JSON.parse(env.FIREBASE_SA), env.FIRESTORE_EMULATOR ? { emulator: env.FIRESTORE_EMULATOR } : {});
  return { fs, gw: new GW(fs, env.CLAN_ID), site: env.SITE_URL || 'https://asmod3ous.github.io/gw-tracker/', bot: env.BOT_URL || origin };
}

async function currentWar(gw, number) {
  const w = await gw.war(number);
  if (!w) throw new UserError(number ? `There is no war #${number}.` : 'There is no war yet. Create one with `/create-war`.');
  return w;
}
async function towerFromCode(gw, war, code) {
  const p = parseTowerCode(code);
  if (!p) throw new UserError(`\`${clip(code, 20)}\` is not a tower code. Use something like \`z1-10\` (zone 1, tower 10).`);
  const zones = await gw.zones(war.id);
  if (!zones[p.zone]) throw new UserError(`Zone ${p.zone} has no map yet. Upload it with \`/upload-zones\`.`);
  const f = GW.findTower(zones, p.zone, p.n);
  if (!f) throw new UserError(`Zone ${p.zone} has ${zones[p.zone].towers.length} towers (z${p.zone}-1 … z${p.zone}-${zones[p.zone].towers.length}).`);
  return { ...f, zones };
}
const warTitle = w => `GW #${w.number} vs ${md(w.enemy)}`;

export async function handle(it, env, ctx, origin) {
  if (it.guild_id !== env.DISCORD_GUILD_ID) return reply('This bot only works in its home server.', null, true);
  const name = it.data.name, o = options(it), user = { id: userId(it), name: displayName(it) }, by = 'discord:' + user.id;
  const C = () => context(env, origin);

  switch (name) {
    case 'create-war': return deferred(it, env, ctx, async () => {
      const { gw, site } = C();
      const w = await gw.createWar({ enemy: o.enemy.trim().slice(0, 40), number: o.number, by });
      return { embeds: [{ color: OK, title: `⚔️ ${warTitle(w)} created`, url: shareUrl(site, w.share.code),
        description: `Public link (read-only, no login), valid until ${ts(w.share.expiresAt, 'f')}:\n${shareUrl(site, w.share.code)}\n\nNext: upload the zone maps with \`/upload-zones\`.` }] };
    });

    case 'zones': return deferred(it, env, ctx, async () => {
      const { gw, site } = C();
      const w = await currentWar(gw, o.war);
      const [zones, reports, calls, share] = await Promise.all([gw.zones(w.id), gw.reports(w.id), gw.calls(w.id), gw.ensureShare(w, by)]);
      const fields = ZONES.map(z => {
        const zd = zones[z];
        if (!zd) return { name: `Zone ${z}`, value: '_No map yet_', inline: true };
        const withInfo = zd.towers.filter(t => reports.some(r => r.zone === z && r.towerId === t.id)).length;
        const called = calls.filter(c => c.zone === z).length;
        return { name: `Zone ${z}`, value: `${zd.towers.length} towers\n${withInfo} with info\n${called} called`, inline: true };
      });
      return { embeds: [{ color: COLOR, title: warTitle(w), url: shareUrl(site, share.code), fields,
        description: `🔗 ${shareUrl(site, share.code)}\nValid until ${ts(share.expiresAt, 'f')}${share.renewed ? ' (new link)' : ''}\nUse \`/tower z1-10\` to see one tower.` }] };
    });

    case 'tower': return deferred(it, env, ctx, async () => {
      const { gw, site, fs } = C();
      const w = await currentWar(gw, o.war);
      const { zone, tower } = await towerFromCode(gw, w, o.tower);
      const [reports, call] = await Promise.all([gw.reports(w.id), gw.getCall(w.id, zone, tower.id)]);
      const reps = reports.filter(r => r.zone === zone && r.towerId === tower.id);
      const lines = [];
      if (call) lines.push(`📌 Called by **${md(call.user)}** ${ts(call.at)}`);
      lines.push(reps.length ? `${reps.length} screenshot(s):` : '_No info yet. Send one with `/send-wardata`._');
      reps.slice(-10).forEach(r => lines.push(`• ${r.read?.[1] ? `vs ${md(r.read[1])} · ` : ''}${md(r.nick || '?')} ${r.createdAt ? ts(r.createdAt) : ''}${r.notes ? `\n  > ${md(clip(r.notes, 200))}` : ''}`));
      const share = w.share?.code && new Date(w.share.expiresAt) > new Date() ? `\n🔗 ${shareUrl(site, w.share.code)}` : '';
      const embeds = [{ color: reps.length ? OK : COLOR, title: `${towerCode(zone, tower.n)} · ${clip(tower.name || '?', 60)}${tower.stronghold ? ' ★ stronghold' : ''}`, description: clip(lines.join('\n') + share, 4000), footer: { text: warTitle(w).replace(/\\/g, '') } }];
      // capturas (las 4 más nuevas): las del bot con su URL vigente; las subidas en el sitio (data URL) como adjunto
      const files = [];
      for (const r of reps.slice(-4).reverse()) {
        const img = await gw.reportImage(w.id, r.id).catch(() => null);
        if (!img) continue;
        const ref = parseImgUrl(img);
        if (ref) { const u = await freshUrl(env.DISCORD_TOKEN, ref.channelId, ref.messageId).catch(() => null); if (u) embeds.push({ color: COLOR, url: site, image: { url: u } }); }
        else if (img.startsWith('data:image/')) {
          const name = `r${files.length + 1}.jpg`;
          files.push({ name, type: 'image/jpeg', data: Uint8Array.from(atob(img.split(',')[1]), c => c.charCodeAt(0)) });
          embeds.push({ color: COLOR, url: site, image: { url: 'attachment://' + name } });
        }
      }
      return { payload: { embeds }, files };
    });

    case 'call': return deferred(it, env, ctx, async () => {
      const { gw } = C();
      const w = await currentWar(gw);
      const { zone, tower } = await towerFromCode(gw, w, o.tower);
      const r = await gw.call(w.id, zone, tower, user);
      if (r === true) return { embeds: [{ color: OK, description: `📌 ${twLabel(zone, tower)} called by **${md(user.name)}**${o.note ? `\n> ${md(o.note)}` : ''}` }] };
      return { embeds: [{ color: ERR, description: `⛔ ${twLabel(zone, tower)} is already called by **${md(r?.user || '?')}** ${r?.at ? ts(r.at) : ''}. Pick another tower.` }] };
    });

    case 'uncall': return deferred(it, env, ctx, async () => {
      const { gw } = C();
      const w = await currentWar(gw);
      const { zone, tower } = await towerFromCode(gw, w, o.tower);
      const c = await gw.getCall(w.id, zone, tower.id);
      if (!c) throw new UserError(`${twLabel(zone, tower)} is not called.`);
      if (c.userId !== user.id && !hasPerm(it, PERM.MANAGE_GUILD)) throw new UserError(`${twLabel(zone, tower)} was called by **${md(c.user)}**; only they (or an admin) can release it.`);
      await gw.uncall(w.id, zone, tower.id);
      return { embeds: [{ color: COLOR, description: `🔓 ${twLabel(zone, tower)} is free again.` }] };
    });

    case 'calls': return deferred(it, env, ctx, async () => {
      const { gw } = C();
      const w = await currentWar(gw);
      const [calls, zones] = await Promise.all([gw.calls(w.id), gw.zones(w.id)]);
      const rows = calls.map(c => ({ ...c, n: GW.towerN(zones, c.zone, c.towerId) || c.n })).sort((a, b) => a.zone.localeCompare(b.zone) || a.n - b.n)
        .map(c => `📌 **${towerCode(c.zone, c.n)}** ${md(c.name || '')} → ${md(c.user)} ${ts(c.at)}`);
      return { embeds: [{ color: COLOR, title: `Calls · ${warTitle(w)}`, description: clip(rows.join('\n') || '_No towers called._', 4000) }] };
    });

    case 'upload-zones': {
      const atts = [o.image1, o.image2, o.image3].filter(Boolean);
      if (atts.some(a => !/^image\//.test(a.content_type || ''))) return reply('Only images, please (PNG or JPG screenshots of the zone maps).', null, true);
      return deferred(it, env, ctx, async () => {
        const { gw, fs, bot } = C();
        const w = await currentWar(gw, o.war);
        await queueOcr(env, fs, { kind: 'zones', botUrl: bot, gid: w.id, images: atts.map(a => ({ url: a.url, name: a.filename })), user, token: it.token });
        return { embeds: [{ color: COLOR, description: `⏳ Reading ${atts.length} map(s) for ${warTitle(w)}… (about a minute)` }] };
      });
    }

    case 'send-wardata': {
      const a = o.image;
      if (!/^image\//.test(a?.content_type || '')) return reply('Only images, please (a screenshot of the duel / VS screen).', null, true);
      return deferred(it, env, ctx, async () => {
        const { gw, fs, bot } = C();
        const w = await currentWar(gw, o.war);
        if (o.tower) {
          // torre indicada: no hace falta OCR, se guarda al tiro
          const { zone, tower } = await towerFromCode(gw, w, o.tower);
          const img = await fetch(a.url); if (!img.ok) throw new Error('could not download the screenshot');
          const ref = await storeFile(env.DISCORD_TOKEN, env.STORAGE_CHANNEL_ID, { name: a.filename || 'duel.png', type: a.content_type, data: await img.arrayBuffer() }, `${warTitle(w)} · ${towerCode(zone, tower.n)} ${tower.name} · ${user.name}`);
          await gw.addReport(w.id, { zone, towerId: tower.id, name: tower.name, read: [], notes: o.notes || '', by, nick: user.name }, imgUrl(bot, ref));
          return { embeds: [{ color: OK, description: `✅ Saved to ${twLabel(zone, tower)}${o.notes ? `\n> ${md(o.notes)}` : ''}`, thumbnail: { url: ref.url } }] };
        }
        await queueOcr(env, fs, { kind: 'duel', botUrl: bot, gid: w.id, images: [{ url: a.url, name: a.filename }], notes: o.notes || '', user, token: it.token });
        return { embeds: [{ color: COLOR, description: `⏳ Reading the duel screenshot for ${warTitle(w)}… (about a minute)` }] };
      });
    }
  }
  return reply('Unknown command.', null, true);
}

/** Guarda el trabajo en Firestore y lanza el workflow de OCR (GitHub Actions). El token de la interacción no va en el workflow (los logs son públicos). */
export async function queueOcr(env, fs, job) {
  const id = await GW.addJob(fs, { ...job, clanId: env.CLAN_ID, appId: env.DISCORD_APP_ID });
  const repo = env.GH_REPO || 'asmod3ous/gw-tracker';
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/bot-ocr.yml/dispatches`, {
    method: 'POST', headers: { authorization: 'Bearer ' + env.GH_TOKEN, accept: 'application/vnd.github+json', 'user-agent': 'gw-tracker-bot', 'content-type': 'application/json' },
    body: JSON.stringify({ ref: env.GH_REF || 'main', inputs: { job: id } }) });
  if (!r.ok) { await fs.delete(`botJobs/${id}`).catch(() => {}); throw new Error(`could not start the OCR job (GitHub ${r.status})`); }
  return id;
}

/** /img/{canal}/{mensaje}: redirige a la URL vigente del adjunto guardado en el canal privado (las URLs de Discord vencen). */
async function image(url, env) {
  const m = url.pathname.match(/^\/img\/(\d{5,25})\/(\d{5,25})$/);
  if (!m || m[1] !== env.STORAGE_CHANNEL_ID) return new Response('Not found', { status: 404 });
  const cache = caches.default, key = new Request(url.origin + url.pathname);
  const hit = await cache.match(key); if (hit) return hit;
  const u = await freshUrl(env.DISCORD_TOKEN, m[1], m[2]).catch(() => null);
  if (!u) return new Response('Not found', { status: 404 });
  const ex = parseInt(new URL(u).searchParams.get('ex') || '0', 16) * 1000;
  const ttl = Math.max(60, Math.min(6 * 3600, Math.floor((ex - Date.now()) / 1000) - 600));
  const res = new Response(null, { status: 302, headers: { location: u, 'cache-control': `public, max-age=${ttl}`, 'access-control-allow-origin': '*' } });
  await cache.put(key, res.clone());
  return res;
}
