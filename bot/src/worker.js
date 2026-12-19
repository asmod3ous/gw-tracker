// Bot de Discord de GW Tracker en Cloudflare Workers (plan gratis).
// Discord llama a POST /interactions con cada comando; el Worker responde "pensando…" al instante y termina el
// trabajo en segundo plano (ctx.waitUntil), editando después la respuesta. El OCR no corre aquí: se encola en
// Firestore (botJobs) y se lanza el workflow de GitHub Actions bot-ocr.yml, que edita la respuesta al terminar.
//
// Variables (secretos del Worker, los sube el deploy desde los secrets de GitHub):
//   DISCORD_PUBLIC_KEY, DISCORD_APP_ID, DISCORD_TOKEN, DISCORD_GUILD_ID, STORAGE_CHANNEL_ID, CLAN_ID (servidor de casa),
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
  return { fs, site: env.SITE_URL || 'https://asmod3ous.github.io/gw-tracker/', bot: env.BOT_URL || origin };
}

/**
 * Clan y canal de capturas de un servidor de Discord. El servidor "de casa" (DISCORD_GUILD_ID) usa los secrets
 * CLAN_ID y STORAGE_CHANNEL_ID; los demás se vinculan con /setup y quedan activos cuando el dueño del bot los aprueba
 * con /approve-server desde el servidor de casa: discordGuilds/{guildId} {clanId, clanName, storageChannelId, status}.
 */
export async function guildConfig(env, fs, guildId) {
  if (guildId === env.DISCORD_GUILD_ID) return { home: true, clanId: env.CLAN_ID, storage: env.STORAGE_CHANNEL_ID };
  const d = await fs.get(`discordGuilds/${guildId}`);
  return d?.status === 'active' ? { home: false, clanId: d.clanId, storage: d.storageChannelId, doc: d } : { home: false, doc: d };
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
  if (!it.guild_id) return reply('Use the bot inside a server.', null, true);
  const name = it.data.name, o = options(it), user = { id: userId(it), name: displayName(it) }, by = 'discord:' + user.id;
  // contexto del servidor: su clan y su canal de capturas (o error si no está vinculado/aprobado)
  const C = async () => {
    const c = context(env, origin), g = await guildConfig(env, c.fs, it.guild_id);
    if (!g.clanId) throw new UserError(g.doc?.status === 'pending' ? '⏳ This server is waiting for the bot owner to approve it.'
      : 'This server is not linked to a clan yet. An admin can run `/setup clan:<clan code> storage:<private channel>`.');
    return { ...c, gw: new GW(c.fs, g.clanId), clanId: g.clanId, storage: g.storage };
  };
  if (name === 'help') return json({ type: 4, data: { embeds: helpEmbeds(env, (o.language || it.locale || '').startsWith('es') ? 'es' : 'en'), flags: EPHEMERAL } });
  if (['setup', 'servers', 'approve-server'].includes(name)) return admin(name, it, o, user, env, ctx, origin);

  switch (name) {
    case 'create-war': return deferred(it, env, ctx, async () => {
      const { gw, site } = await C();
      const w = await gw.createWar({ enemy: o.enemy.trim().slice(0, 40), number: o.number, by });
      return { embeds: [{ color: OK, title: `⚔️ ${warTitle(w)} created`, url: shareUrl(site, w.share.code),
        description: `Public link (read-only, no login), valid until ${ts(w.share.expiresAt, 'f')}:\n${shareUrl(site, w.share.code)}\n\nNext: upload the zone maps with \`/upload-zones\`.` }] };
    });

    case 'zones': return deferred(it, env, ctx, async () => {
      const { gw, site } = await C();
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
      const { gw, site } = await C();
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
      const { gw } = await C();
      const w = await currentWar(gw);
      const { zone, tower } = await towerFromCode(gw, w, o.tower);
      const r = await gw.call(w.id, zone, tower, user);
      if (r === true) return { embeds: [{ color: OK, description: `📌 ${twLabel(zone, tower)} called by **${md(user.name)}**${o.note ? `\n> ${md(o.note)}` : ''}` }] };
      return { embeds: [{ color: ERR, description: `⛔ ${twLabel(zone, tower)} is already called by **${md(r?.user || '?')}** ${r?.at ? ts(r.at) : ''}. Pick another tower.` }] };
    });

    case 'uncall': return deferred(it, env, ctx, async () => {
      const { gw } = await C();
      const w = await currentWar(gw);
      const { zone, tower } = await towerFromCode(gw, w, o.tower);
      const c = await gw.getCall(w.id, zone, tower.id);
      if (!c) throw new UserError(`${twLabel(zone, tower)} is not called.`);
      if (c.userId !== user.id && !hasPerm(it, PERM.MANAGE_GUILD)) throw new UserError(`${twLabel(zone, tower)} was called by **${md(c.user)}**; only they (or an admin) can release it.`);
      await gw.uncall(w.id, zone, tower.id);
      return { embeds: [{ color: COLOR, description: `🔓 ${twLabel(zone, tower)} is free again.` }] };
    });

    case 'calls': return deferred(it, env, ctx, async () => {
      const { gw } = await C();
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
        const c = await C(), { gw, fs, bot } = c;
        const w = await currentWar(gw, o.war);
        await queueOcr(env, fs, { kind: 'zones', botUrl: bot, clanId: c.clanId, storageChannelId: c.storage, gid: w.id, images: atts.map(a => ({ url: a.url, name: a.filename })), user, token: it.token });
        return { embeds: [{ color: COLOR, description: `⏳ Reading ${atts.length} map(s) for ${warTitle(w)}… (about a minute)` }] };
      });
    }

    case 'send-wardata': {
      const a = o.image;
      if (!/^image\//.test(a?.content_type || '')) return reply('Only images, please (a screenshot of the duel / VS screen).', null, true);
      return deferred(it, env, ctx, async () => {
        const c = await C(), { gw, fs, bot } = c;
        const w = await currentWar(gw, o.war);
        if (o.tower) {
          // torre indicada: no hace falta OCR, se guarda al tiro
          const { zone, tower } = await towerFromCode(gw, w, o.tower);
          const img = await fetch(a.url); if (!img.ok) throw new Error('could not download the screenshot');
          const ref = await storeFile(env.DISCORD_TOKEN, c.storage, { name: a.filename || 'duel.png', type: a.content_type, data: await img.arrayBuffer() }, `${warTitle(w)} · ${towerCode(zone, tower.n)} ${tower.name} · ${user.name}`);
          await gw.addReport(w.id, { zone, towerId: tower.id, name: tower.name, read: [], notes: o.notes || '', by, nick: user.name }, imgUrl(bot, ref));
          return { embeds: [{ color: OK, description: `✅ Saved to ${twLabel(zone, tower)}${o.notes ? `\n> ${md(o.notes)}` : ''}`, thumbnail: { url: ref.url } }] };
        }
        await queueOcr(env, fs, { kind: 'duel', botUrl: bot, clanId: c.clanId, storageChannelId: c.storage, gid: w.id, images: [{ url: a.url, name: a.filename }], notes: o.notes || '', user, token: it.token });
        return { embeds: [{ color: COLOR, description: `⏳ Reading the duel screenshot for ${warTitle(w)}… (about a minute)` }] };
      });
    }
  }
  return reply('Unknown command.', null, true);
}

// ---------- /help: instalación paso a paso y uso (español o inglés según el idioma de Discord) ----------
export const inviteUrl = appId => `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot+applications.commands&permissions=117760`;
export function helpEmbeds(env, lang) {
  const link = inviteUrl(env.DISCORD_APP_ID);
  const T = lang === 'es' ? {
    t1: '🛠️ Instalar el bot en tu servidor', d1: [
      `**1.** Invita el bot: [link de invitación](${link}) (necesitas *Gestionar servidor*).`,
      '**2.** Crea un canal de texto **privado** para las capturas (ej. `#gw-storage`). Ahí el bot guarda las imágenes de tu clan.',
      '**3.** En ese canal → *Editar canal* → *Permisos* → agrega el bot con: Ver canal, Enviar mensajes, Adjuntar archivos, Insertar enlaces y Leer el historial.',
      '**4.** Busca el **código de tu clan** en el sitio de GW Tracker (*Código para invitar*, lo ve el dueño del clan).',
      '**5.** Corre `/setup clan:<código> storage:#gw-storage`. El bot prueba que puede escribir en el canal.',
      '**6.** Espera la aprobación del dueño del bot. Después funcionan todos los comandos.',
      '_Para abrir `/create-war` y `/upload-zones` a un rol: Ajustes del servidor → Integraciones → el bot._'],
    t2: '⚔️ Uso en cada GW', d2: [
      '`/create-war enemy:<clan>`: crea la GW y un link público por 24 h 30 min.',
      '`/upload-zones`: sube los mapas de las zonas (1 a 3 capturas; la zona se detecta sola).',
      '`/zones`: resumen por zona y el link público.',
      '`/send-wardata image:<duelo>`: captura del duelo (VS), se asigna sola a la torre. Con `tower:z1-5` se guarda al instante.',
      '`/tower z1-5`: info de la torre (z1-1 = bastión, luego por filas de arriba abajo).',
      '`/call z1-5` · `/uncall z1-5` · `/calls`: reservar torres para no gastar fichas en torres muertas.',
      '`war:` (opcional) es el número de una GW anterior; vacío = la GW actual.'] } : {
    t1: '🛠️ Install the bot in your server', d1: [
      `**1.** Invite the bot: [invite link](${link}) (you need *Manage Server*).`,
      '**2.** Create a **private** text channel for screenshots (e.g. `#gw-storage`). The bot stores your clan\'s images there.',
      '**3.** In that channel → *Edit Channel* → *Permissions* → add the bot with: View Channel, Send Messages, Attach Files, Embed Links and Read Message History.',
      '**4.** Get your **clan code** from the GW Tracker website (*invite code*, visible to the clan owner).',
      '**5.** Run `/setup clan:<code> storage:#gw-storage`. The bot checks it can post in the channel.',
      '**6.** Wait for the bot owner to approve your server. Then every command works.',
      '_To open `/create-war` and `/upload-zones` to a role: Server Settings → Integrations → the bot._'],
    t2: '⚔️ Every GW', d2: [
      '`/create-war enemy:<guild>`: creates the war and a public link valid for 24h30m.',
      '`/upload-zones`: upload the zone maps (1 to 3 screenshots; the zone is detected automatically).',
      '`/zones`: summary per zone and the public link.',
      '`/send-wardata image:<duel>`: duel (VS) screenshot, matched to its tower automatically. With `tower:z1-5` it is saved instantly.',
      '`/tower z1-5`: tower info (z1-1 = stronghold, then by rows from top to bottom).',
      '`/call z1-5` · `/uncall z1-5` · `/calls`: reserve towers so nobody wastes attacks on dead towers.',
      '`war:` (optional) is the number of an older war; empty = the current war.'] };
  return [{ color: COLOR, title: T.t1, description: T.d1.join('\n') }, { color: OK, title: T.t2, description: T.d2.join('\n') }];
}

// ---------- otros servidores: /setup (su admin) y /servers, /approve-server (dueño del bot, en el servidor de casa) ----------
function admin(name, it, o, user, env, ctx, origin) {
  const home = it.guild_id === env.DISCORD_GUILD_ID;
  if (name === 'setup') {
    if (home) return reply('This is the home server: it is configured with the bot secrets, no `/setup` needed.', null, true);
    if (!hasPerm(it, PERM.MANAGE_GUILD)) return reply('Only server admins (Manage Server) can run `/setup`.', null, true);
    return deferred(it, env, ctx, async () => {
      const { fs } = context(env, origin);
      const code = String(o.clan || '').trim();
      const clan = /^[A-Za-z0-9_-]{4,40}$/.test(code) ? await fs.get(`clans/${code}`, ['name']) : null;
      if (!clan) throw new UserError(`No clan with code \`${clip(code, 40)}\`. Use the *invite code* shown on the website.`);
      const ch = o.storage;
      // prueba que el bot pueda escribir en el canal privado antes de guardar nada
      try { await api(env.DISCORD_TOKEN, `/channels/${ch}/messages`, { method: 'POST', body: { content: '🗄️ gw-tracker will store war screenshots in this channel. Keep it private.' } }); }
      catch { throw new UserError(`I can't post in <#${ch}>. Edit the channel → Permissions → add the bot with View Channel, Send Messages, Attach Files, Embed Links and Read Message History, then run \`/setup\` again.`); }
      const guildName = (await api(env.DISCORD_TOKEN, `/guilds/${it.guild_id}`).catch(() => null))?.name || '';
      const prev = await fs.get(`discordGuilds/${it.guild_id}`);
      const sameClan = prev?.status === 'active' && prev.clanId === code;
      const ops = [{ set: `discordGuilds/${it.guild_id}`, data: { clanId: code, clanName: clan.name || '', storageChannelId: ch, guildName, status: sameClan ? 'active' : 'pending', requestedBy: user.name, requestedById: user.id, requestedAt: new Date() } }];
      if (prev?.storageChannelId && prev.storageChannelId !== ch) ops.push({ delete: `discordChannels/${prev.storageChannelId}` });
      if (sameClan) ops.push({ set: `discordChannels/${ch}`, data: { guildId: it.guild_id } });
      await fs.commit(ops);
      if (sameClan) return { embeds: [{ color: OK, description: `✅ Storage channel changed to <#${ch}>. Clan: **${md(clan.name || code)}**.` }] };
      // aviso al dueño del bot en el canal de capturas del servidor de casa
      await api(env.DISCORD_TOKEN, `/channels/${env.STORAGE_CHANNEL_ID}/messages`, { method: 'POST', body: { allowed_mentions: { parse: [] },
        content: `🆕 Server **${md(guildName || it.guild_id)}** (\`${it.guild_id}\`) wants to use the bot with clan **${md(clan.name || code)}** (requested by ${md(user.name)}).\nApprove: \`/approve-server server:${it.guild_id}\`` } }).catch(() => {});
      return { embeds: [{ color: WARN, description: `⏳ Request sent: this server → clan **${md(clan.name || code)}**, screenshots in <#${ch}>.\nThe bot owner has to approve it; after that all commands work here.` }] };
    }, true);
  }
  if (!home) return reply('This command only works in the bot owner\'s server.', null, true);
  if (!hasPerm(it, PERM.MANAGE_GUILD)) return reply('Only admins (Manage Server) can use this.', null, true);
  if (name === 'servers') return deferred(it, env, ctx, async () => {
    const { fs } = context(env, origin);
    const all = await fs.list('discordGuilds');
    const rows = all.map(g => `${g.status === 'active' ? '✅' : g.status === 'revoked' ? '⛔' : '⏳'} **${md(g.guildName || g.id)}** \`${g.id}\` → ${md(g.clanName || g.clanId)} · by ${md(g.requestedBy || '?')}${g.requestedAt ? ' ' + ts(g.requestedAt) : ''}`);
    return { embeds: [{ color: COLOR, title: 'Servers using the bot', description: clip(rows.join('\n') || '_Only this server._', 4000) }] };
  }, true);
  if (name === 'approve-server') return deferred(it, env, ctx, async () => {
    const { fs } = context(env, origin);
    const id = String(o.server || '').trim(), g = /^\d{5,25}$/.test(id) ? await fs.get(`discordGuilds/${id}`) : null;
    if (!g) throw new UserError(`No request from server \`${clip(id, 30)}\`. See \`/servers\`.`);
    const revoke = o.action === 'revoke';
    await fs.commit([{ update: `discordGuilds/${id}`, data: { status: revoke ? 'revoked' : 'active', reviewedBy: user.name, reviewedAt: new Date() } },
      revoke ? { delete: `discordChannels/${g.storageChannelId}` } : { set: `discordChannels/${g.storageChannelId}`, data: { guildId: id } }]);
    return { embeds: [{ color: revoke ? ERR : OK, description: `${revoke ? '⛔ Revoked' : '✅ Approved'}: **${md(g.guildName || id)}** → clan **${md(g.clanName || g.clanId)}**.` }] };
  }, true);
}

/** Guarda el trabajo en Firestore y lanza el workflow de OCR (GitHub Actions). El token de la interacción no va en el workflow (los logs son públicos). */
export async function queueOcr(env, fs, job) {
  const id = await GW.addJob(fs, { ...job, appId: env.DISCORD_APP_ID });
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
  if (!m) return new Response('Not found', { status: 404 });
  const cache = caches.default, key = new Request(url.origin + url.pathname);
  const hit = await cache.match(key); if (hit) return hit;
  // solo canales de capturas: el del servidor de casa o el de un servidor aprobado (discordChannels/{canal})
  if (m[1] !== env.STORAGE_CHANNEL_ID && !await context(env, url.origin).fs.get(`discordChannels/${m[1]}`).catch(() => null)) return new Response('Not found', { status: 404 });
  const u = await freshUrl(env.DISCORD_TOKEN, m[1], m[2]).catch(() => null);
  if (!u) return new Response('Not found', { status: 404 });
  const ex = parseInt(new URL(u).searchParams.get('ex') || '0', 16) * 1000;
  const ttl = Math.max(60, Math.min(6 * 3600, Math.floor((ex - Date.now()) / 1000) - 600));
  const res = new Response(null, { status: 302, headers: { location: u, 'cache-control': `public, max-age=${ttl}`, 'access-control-allow-origin': '*' } });
  await cache.put(key, res.clone());
  return res;
}
