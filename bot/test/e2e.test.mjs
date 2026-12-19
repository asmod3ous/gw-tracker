// Prueba de punta a punta del bot contra el emulador de Firestore, con Discord y GitHub simulados.
//   npx firebase emulators:exec --only firestore --project gwt-test "node bot/test/e2e.test.mjs"
// (o con el emulador ya corriendo: FIRESTORE_EMULATOR=127.0.0.1:8085 node bot/test/e2e.test.mjs)
// Con MAP=mapa.png y DUEL=duelo.png también corre el OCR real (necesita `npm ci` en bot/ocr).
import fs from 'node:fs';
import worker from '../src/worker.js';
import { Firestore } from '../lib/firestore.js';
import { GW } from '../lib/gw.js';

const EMU = process.env.FIRESTORE_EMULATOR || process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8085';
let fails = 0; const ok = (name, cond, extra = '') => { console.log((cond ? '✔ ' : '✘ ') + name + (cond ? '' : ' ' + extra)); if (!cond) fails++; };

// ---------- claves y entorno ----------
const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', kp.publicKey)).toString('hex');
const { privateKey } = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
const pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64') + '\n-----END PRIVATE KEY-----\n';
const project = 'gwt-test-' + Date.now();
const env = { DISCORD_PUBLIC_KEY: pub, DISCORD_APP_ID: '111', DISCORD_TOKEN: 'bot-token', DISCORD_GUILD_ID: '222', STORAGE_CHANNEL_ID: '33333', CLAN_ID: 'clanA',
  FIREBASE_SA: JSON.stringify({ project_id: project, client_email: 'x@y', private_key: pem }), GH_TOKEN: 'gh', FIRESTORE_EMULATOR: EMU, SITE_URL: 'https://site.test/gw/', BOT_URL: 'https://bot.test' };
Object.assign(process.env, { FIREBASE_SA: env.FIREBASE_SA, DISCORD_TOKEN: env.DISCORD_TOKEN, STORAGE_CHANNEL_ID: env.STORAGE_CHANNEL_ID, SITE_URL: env.SITE_URL, FIRESTORE_EMULATOR: EMU });

// ---------- Discord / GitHub / CDN simulados ----------
const edits = [], stored = [], dispatched = [], files = {};
let msgSeq = 900000;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.startsWith('https://discord.com/api/v10/webhooks/')) { edits.push(init.body instanceof FormData ? JSON.parse(init.body.get('payload_json')) : JSON.parse(init.body)); return Response.json({ id: 'm' }); }
  if (url.includes('/channels/40300/messages')) return Response.json({ message: 'Missing Access' }, { status: 403 });
  if (/\/guilds\/\d+$/.test(url)) return Response.json({ id: url.split('/').pop(), name: 'Server ' + url.split('/').pop() });
  if (/\/channels\/\d+\/messages$/.test(url) && init.method === 'POST') { if (!(init.body instanceof FormData)) { stored.push({ id: 'txt', channel: url.split('/').at(-2), content: JSON.parse(init.body).content }); return Response.json({ id: '1' }); } const id = String(++msgSeq); stored.push({ id, content: JSON.parse(init.body.get('payload_json')).content }); return Response.json({ id, attachments: [{ url: `https://cdn.discordapp.com/attachments/${id}/f.png?ex=ffffffff` }] }); }
  if (/\/channels\/\d+\/messages\/\d+$/.test(url)) { const id = url.split('/').pop(); return Response.json({ id, attachments: [{ url: `https://cdn.discordapp.com/attachments/${id}/f.png?ex=ffffffff` }] }); }
  if (url.startsWith('https://api.github.com/')) { dispatched.push(JSON.parse(init.body).inputs.job); return new Response(null, { status: 204 }); }
  if (url.startsWith('https://cdn.test/')) return new Response(files[url]);
  if (url.startsWith('http://' + EMU)) return realFetch(input, init);
  throw new Error('fetch inesperado: ' + url);
};
globalThis.caches = { default: { match: async () => null, put: async () => {} } };

// ---------- interacciones firmadas ----------
const sign = async body => { const t = String(Math.floor(Date.now() / 1000)); const s = Buffer.from(await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(t + body))).toString('hex'); return { t, s }; };
let seq = 0;
async function cmd(name, opts = {}, { user = 'u1', nick = 'Gus', perms = '0', attachments = {}, guild = '222' } = {}) {
  const it = { type: 2, id: String(++seq), token: 'tok' + seq, guild_id: guild, member: { nick, permissions: perms, user: { id: user, username: nick } },
    data: { name, options: Object.entries(opts).map(([k, v]) => ({ name: k, value: v, type: attachments[v] ? 11 : typeof v === 'number' ? 4 : 3 })), resolved: { attachments } } };
  const body = JSON.stringify(it), { t, s } = await sign(body), waits = [];
  const res = await worker.fetch(new Request('https://bot.test/interactions', { method: 'POST', body, headers: { 'x-signature-ed25519': s, 'x-signature-timestamp': t } }), env, { waitUntil: p => waits.push(p) });
  const j = await res.json(); await Promise.all(waits);
  return { res: j, edit: edits.at(-1), text: JSON.stringify(edits.at(-1) || j) };
}

// firma inválida y PING
{
  const r = await worker.fetch(new Request('https://bot.test/', { method: 'POST', body: '{"type":1}', headers: { 'x-signature-ed25519': '00'.repeat(64), 'x-signature-timestamp': '1' } }), env, {});
  ok('firma inválida -> 401', r.status === 401);
  const body = '{"type":1}', { t, s } = await sign(body);
  const p = await worker.fetch(new Request('https://bot.test/', { method: 'POST', body, headers: { 'x-signature-ed25519': s, 'x-signature-timestamp': t } }), env, {});
  ok('PING -> PONG', (await p.json()).type === 1);
}

const fsx = new Firestore(JSON.parse(env.FIREBASE_SA), { emulator: EMU }), gw = new GW(fsx, 'clanA');

let r = await cmd('zones');
ok('/zones sin GW avisa', /create-war/.test(r.text), r.text);

r = await cmd('create-war', { enemy: 'Rivales' });
ok('/create-war responde diferido', r.res.type === 5);
const war = await gw.war();
ok('/create-war crea la GW #1', war?.enemy === 'Rivales' && war.number === 1, JSON.stringify(war));
ok('/create-war link 24h30m', Math.abs(new Date(war.share.expiresAt) - Date.now() - 24.5 * 3600e3) < 60e3);
const shared = await fsx.get('sharedGw/' + war.share.code);
ok('sharedGw apunta a la GW', shared?.clanId === 'clanA' && shared.gid === war.id);
ok('/create-war muestra el link', r.text.includes('https://site.test/gw/?g=' + war.share.code), r.text);
r = await cmd('create-war', { enemy: 'Otros' });
ok('segunda GW = #2', (await gw.war()).number === 2);
const war2 = await gw.war();

// zona cargada (como la dejaría el OCR)
const towers = [{ id: 'sh', name: 'Boss', x: 0.5, y: 0.5, stronghold: true }, { id: 'a', name: 'Alpha', x: 0.6, y: 0.2 }, { id: 'b', name: 'Beta', x: 0.2, y: 0.21 }, { id: 'c', name: 'Gamma', x: 0.4, y: 0.7 }];
await gw.saveZone(war2.id, '1', { image: 'https://bot.test/img/33333/1234567', towers, by: 'test' });

r = await cmd('zones');
ok('/zones muestra zona 1 con 4 torres', /4 towers/.test(r.text) && r.text.includes('?g='), r.text);
r = await cmd('tower', { tower: 'z1-2' });
ok('/tower z1-2 (formato viejo) = Beta = A1', r.text.includes('A1 · Beta'), r.text);
r = await cmd('tower', { tower: 'a2' });
ok('/tower a2 = Alpha', r.text.includes('A2 · Alpha'), r.text);
r = await cmd('tower', { tower: 'Amain' });
ok('/tower Amain = bastión', r.text.includes('Amain · Boss · stronghold'), r.text);
r = await cmd('tower', { tower: 'z1-9' });
ok('/tower torre inexistente lista los códigos', /Left \(A\) has: `Amain` `A1` `A2` `A3`/.test(r.text), r.text);
r = await cmd('tower', { tower: 'hola' });
ok('/tower código malo', /not a tower code/.test(r.text), r.text);

// calls
r = await cmd('call', { tower: 'z1-3' });
ok('/call z1-3 reserva', /called by \*\*Gus/.test(r.text), r.text);
r = await cmd('call', { tower: 'z1 3' }, { user: 'u2', nick: 'Otro' });
ok('/call repetido avisa que ya está calleada', /already called by \*\*Gus/.test(r.text), r.text);
r = await cmd('uncall', { tower: 'z1-3' }, { user: 'u2', nick: 'Otro' });
ok('/uncall de otro sin permiso se niega', /only they/.test(r.text), r.text);
r = await cmd('calls');
ok('/calls lista (z1-3 viejo = A2)', /A2\*\* Alpha → Gus/.test(r.text), r.text);
r = await cmd('tower', { tower: 'z1-3' });
ok('/tower muestra el call', /Called by \*\*Gus/.test(r.text), r.text);
r = await cmd('uncall', { tower: 'z1-3' }, { user: 'u2', nick: 'Admin', perms: String(1 << 5) });
ok('/uncall de admin libera', /free again/.test(r.text), r.text);
r = await cmd('call', { tower: 'z1-3' }, { user: 'u2', nick: 'Otro' });
ok('/call después de liberar', /called by \*\*Otro/.test(r.text), r.text);

// send-wardata con torre: sin OCR
files['https://cdn.test/duel.png'] = new Uint8Array([137, 80, 78, 71]);
r = await cmd('send-wardata', { image: 'att1', tower: 'z1-4', notes: 'speed 280' }, { attachments: { att1: { url: 'https://cdn.test/duel.png', filename: 'duel.png', content_type: 'image/png' } } });
ok('/send-wardata tower: guarda al tiro', /Saved to \*\*A3\*\* Gamma/.test(r.text), r.text);
const reps = await gw.reports(war2.id);
ok('reporte guardado con la torre y la imagen del bot', reps.length === 1 && reps[0].towerId === 'c' && reps[0].createdBy === 'discord:u1' && reps[0].nick === 'Gus');
ok('imagen = URL del bot, no data URL', (await gw.reportImage(war2.id, reps[0].id)) === `https://bot.test/img/33333/${stored.at(-1).id}`);
r = await cmd('tower', { tower: 'z1-4' });
ok('/tower muestra la captura con URL vigente', r.text.includes('speed 280') && r.text.includes('cdn.discordapp.com/attachments/' + stored.at(-1).id), r.text);

// /img
let im = await worker.fetch(new Request('https://bot.test/img/33333/1234567'), env, {});
ok('/img redirige a la URL vigente', im.status === 302 && im.headers.get('location').includes('/1234567/'));
im = await worker.fetch(new Request('https://bot.test/img/99999/1234567'), env, {});
ok('/img de otro canal -> 404', im.status === 404);

// upload-zones / send-wardata sin torre: encolan el OCR
r = await cmd('upload-zones', { image1: 'm1' }, { attachments: { m1: { url: 'https://cdn.test/map.png', filename: 'map.png', content_type: 'image/png' } } });
ok('/upload-zones encola el OCR', dispatched.length === 1 && /Reading 1 map/.test(r.text), r.text);
const job = await fsx.get('botJobs/' + dispatched[0]);
ok('el job guarda el token (no va al workflow)', job?.token === 'tok' + seq && job.kind === 'zones' && job.gid === war2.id);
r = await cmd('upload-zones', { image1: 'x' }, { attachments: { x: { url: 'https://cdn.test/a.txt', filename: 'a.txt', content_type: 'text/plain' } } });
ok('/upload-zones rechaza no-imágenes', r.res.data?.flags === 64);
r = await cmd('help', { language: 'es' }, { guild: '77777' });
ok('/help funciona sin vincular, en español, con el link', r.res.data.flags === 64 && /Instalar el bot/.test(JSON.stringify(r.res)) && JSON.stringify(r.res).includes('client_id=111'));
r = await cmd('help');
ok('/help en inglés por defecto', /Install the bot/.test(JSON.stringify(r.res)));

r = await cmd('help', { command: 'call', language: 'es' });
ok('/help command:call da la ayuda del comando', /\/call <torre>/.test(JSON.stringify(r.res)) && /Ejemplos/.test(JSON.stringify(r.res)));
r = await cmd('free');
ok('/free: Left con 3/4 libres (A2 calleada), zonas sin mapa', /Left \(A\) · 3\/4 free/.test(r.text) && !/`A2`/.test(r.text) && /✅ `A3`/.test(r.text) && /Mid \(B\).*No map yet/.test(r.text), r.text);
r = await cmd('free', { zone: 1 });
ok('/free zone:1 solo esa zona', /Left \(A\)/.test(r.text) && !/Mid/.test(r.text), r.text);
// /tower con captura: encola la búsqueda
r = await cmd('tower');
ok('/tower sin torre ni imagen lo explica', r.res.data?.flags === 64 && /tower screen/.test(r.res.data.content), JSON.stringify(r.res));
r = await cmd('tower', { image: 'tw1' }, { attachments: { tw1: { url: 'https://cdn.test/tower.png', filename: 'tower.png', content_type: 'image/png' } } });
const jobL = await fsx.get('botJobs/' + dispatched.at(-1));
ok('/tower image: encola la búsqueda', jobL?.kind === 'lookup' && /Reading the tower screenshot/.test(r.text), r.text);
await fsx.delete('botJobs/' + dispatched.at(-1)); dispatched.pop();

// ---------- otros servidores ----------
const ADM = String(1 << 5);
r = await cmd('zones', {}, { guild: '55555' });
ok('servidor sin vincular: pide /setup', /not linked to a clan/.test(r.text), r.text);
await fsx.set('clans/clanB', { name: 'Clan B' });
r = await cmd('setup', { clan: 'clanB', storage: '66666' }, { guild: '55555' });
ok('/setup sin Manage Server se niega', r.res.data?.flags === 64 && /Manage Server/.test(r.res.data.content));
r = await cmd('setup', { clan: 'nope', storage: '66666' }, { guild: '55555', perms: ADM });
ok('/setup con código malo', /No clan with code/.test(r.text), r.text);
r = await cmd('setup', { clan: 'clanB', storage: '40300' }, { guild: '55555', perms: ADM });
ok('/setup sin permisos en el canal lo explica', /can't post in/.test(r.text), r.text);
r = await cmd('setup', { clan: 'clanB', storage: '66666' }, { guild: '55555', perms: ADM });
ok('/setup queda pendiente', /Request sent/.test(r.text) && (await fsx.get('discordGuilds/55555'))?.status === 'pending', r.text);
ok('/setup avisa en el canal de casa', stored.some(m => m.channel === '33333' && /approve-server server:55555/.test(m.content)));
r = await cmd('zones', {}, { guild: '55555' });
ok('pendiente: espera aprobación', /waiting for the bot owner/.test(r.text), r.text);
r = await cmd('approve-server', { server: '55555' }, { guild: '55555', perms: ADM });
ok('/approve-server fuera de casa se niega', /owner's server/.test(r.res.data?.content || ''));
r = await cmd('approve-server', { server: '55555' }, { perms: ADM });
ok('/approve-server aprueba', /Approved/.test(r.text) && (await fsx.get('discordGuilds/55555'))?.status === 'active', r.text);
r = await cmd('servers', {}, { perms: ADM });
ok('/servers lista', /Server 55555/.test(r.text) && /Clan B/.test(r.text), r.text);
r = await cmd('create-war', { enemy: 'Rival B' }, { guild: '55555', perms: ADM });
const gwB = await new GW(fsx, 'clanB').war();
ok('otro servidor crea la GW en SU clan', gwB?.enemy === 'Rival B' && (await gw.war()).enemy === 'Otros');
await new GW(fsx, 'clanB').saveZone(gwB.id, '2', { image: '', towers, by: 't' });
r = await cmd('send-wardata', { image: 'att9', tower: 'z2-1' }, { guild: '55555', attachments: { att9: { url: 'https://cdn.test/duel.png', filename: 'duel.png', content_type: 'image/png' } } });
ok('otro servidor: captura en su canal', (await new GW(fsx, 'clanB').reportImage(gwB.id, (await new GW(fsx, 'clanB').reports(gwB.id))[0].id)).includes('/img/66666/'), r.text);
im = await worker.fetch(new Request('https://bot.test/img/66666/1234567'), env, {});
ok('/img del canal aprobado funciona', im.status === 302);
r = await cmd('upload-zones', { image1: 'm1' }, { guild: '55555', perms: ADM, attachments: { m1: { url: 'https://cdn.test/map.png', filename: 'map.png', content_type: 'image/png' } } });
const jobB = await fsx.get('botJobs/' + dispatched.at(-1));
ok('job del otro servidor lleva su clan y canal', jobB.clanId === 'clanB' && jobB.storageChannelId === '66666');
await fsx.delete('botJobs/' + dispatched.at(-1)); dispatched.pop();
r = await cmd('approve-server', { server: '55555', action: 'revoke' }, { perms: ADM });
im = await worker.fetch(new Request('https://bot.test/img/66666/7654321'), env, {});
ok('revocar corta comandos e imágenes', im.status === 404 && /not linked|waiting/.test((await cmd('zones', {}, { guild: '55555' })).text));
r = await cmd('setup', { clan: 'clanA', storage: '66666' }, { perms: ADM });
ok('/setup en el servidor de casa no hace falta', /home server/.test(r.res.data?.content || ''));

// OCR real (opcional)
if (process.env.MAP) {
  const { runJob, closeEngine } = await import('../ocr/run.mjs');
  files['https://cdn.test/map.png'] = fs.readFileSync(process.env.MAP);
  await runJob(dispatched[0]);
  const z = await gw.zones(war2.id);
  const zone = Object.keys(z).find(k => k !== '1') || '1';
  ok('OCR del mapa guarda la zona', z[zone]?.towers.length >= 5, JSON.stringify(Object.keys(z)));
  ok('la respuesta lista las torres', /towers/.test(JSON.stringify(edits.at(-1))), JSON.stringify(edits.at(-1)).slice(0, 300));
  ok('job borrado', !(await fsx.get('botJobs/' + dispatched[0])));
  ok('OCR marca 2 fortalezas', z[zone].towers.filter(t => t.fort).length === 2, z[zone].towers.map(t => t.code).join(' '));
  ok('la respuesta usa los nombres nuevos', /`[ABC]main/.test(JSON.stringify(edits.at(-1))) && /`[ABC]F1/.test(JSON.stringify(edits.at(-1))));
  // migración: sin las marcas, migrate-forts las vuelve a encontrar en la imagen
  const { detectForts } = await import('../ocr/migrate-forts.mjs');
  const plain = z[zone].towers.map(({ fort, code, label, ...t }) => t);
  const mig = await detectForts(files['https://cdn.test/map.png'], plain);
  ok('migrate-forts encuentra las mismas fortalezas', !mig.error && mig.towers.filter(t => t.fort).map(t => t.id).sort().join() === z[zone].towers.filter(t => t.fort).map(t => t.id).sort().join(), mig.error);
  if (process.env.DUEL) {
    files['https://cdn.test/duel2.png'] = fs.readFileSync(process.env.DUEL);
    await cmd('send-wardata', { image: 'd' }, { attachments: { d: { url: 'https://cdn.test/duel2.png', filename: 'duel2.png', content_type: 'image/png' } } });
    await runJob(dispatched.at(-1));
    console.log('  duelo:', JSON.stringify(edits.at(-1)).slice(0, 300));
    ok('OCR del duelo guarda el reporte', (await gw.reports(war2.id)).length === 2);
  }
  await closeEngine();
}

// pantalla de torre real (opcional): TOWER=captura (la de 허무한, 260/800)
if (process.env.TOWER) {
  const { runJob, closeEngine } = await import('../ocr/run.mjs');
  await cmd('create-war', { enemy: 'Torres' }, { perms: ADM });
  const w3 = await gw.war();
  await gw.saveZone(w3.id, '3', { image: '', by: 't', towers: [{ id: 's3', name: '허무한', x: 0.54, y: 0.5, stronghold: true },
    { id: 'f3', name: 'Kiwi', x: 0.3, y: 0.3, fort: true }, { id: 'f4', name: 'Mango', x: 0.7, y: 0.3, fort: true }, { id: 't3', name: '허무헌', x: 0.4, y: 0.8 }] });
  await gw.addReport(w3.id, { zone: '3', towerId: 's3', name: '허무한', read: [], notes: 'bastión con Ml Lilias', by: 't', nick: 'Gus' }, 'https://bot.test/img/33333/777777');
  files['https://cdn.test/tower2.png'] = fs.readFileSync(process.env.TOWER);
  await cmd('tower', { image: 't' }, { attachments: { t: { url: 'https://cdn.test/tower2.png', filename: 'tower2.png', content_type: 'image/png' } } });
  await runJob(dispatched.at(-1));
  let e = JSON.stringify(edits.at(-1));
  console.log('  torre:', e.slice(0, 300));
  ok('/tower image: encuentra Cmain por el defensor y la vida', /Cmain · 허무한/.test(e) && /260\/800/.test(e) && /Ml Lilias/.test(e), e.slice(0, 400));
  ok('/tower image: muestra la captura guardada', /cdn.discordapp.com\/attachments\/777777/.test(e));
  const before = (await gw.reports(w3.id)).length;
  await cmd('send-wardata', { image: 't' }, { attachments: { t: { url: 'https://cdn.test/tower2.png', filename: 'tower2.png', content_type: 'image/png' } } });
  await runJob(dispatched.at(-1));
  e = JSON.stringify(edits.at(-1));
  ok('/send-wardata con pantalla de torre: la busca y no la guarda', /Cmain/.test(e) && /not saved/.test(e) && (await gw.reports(w3.id)).length === before, e.slice(0, 400));
  await closeEngine();
}

console.log(fails ? `\n${fails} fallaron` : '\nTodo OK');
process.exit(fails ? 1 : 0);
