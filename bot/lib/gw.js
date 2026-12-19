// Datos de la Guild War en Firestore, con el mismo modelo que usa el sitio (ver js/store.js):
//   clans/{c}/gwars/{g} {enemy, number, createdBy, createdAt, share?:{code, expiresAt}}
//   sharedGw/{code} {clanId, gid, expiresAt, createdBy}
//   clans/{c}/gwars/{g}/zones/{1|2|3} {image, towers:[{id,name,x,y,alts?,stronghold?}], updatedBy, updatedAt}
//   clans/{c}/gwars/{g}/reports/{rid} {zone, towerId, name, read[], notes, createdBy, nick, createdAt}
//   clans/{c}/gwars/{g}/reportImages/{rid} {image, createdBy}
// y lo nuevo del bot:
//   clans/{c}/gwars/{g}/calls/{zona}-{towerId} {zone, towerId, code, name, userId, user, at}   (/call; solo el bot)
//   botJobs/{id}  trabajo de OCR pendiente para GitHub Actions (se borra al terminar; solo el bot)
// Las capturas que sube el bot NO van en Firestore: van a un canal privado de Discord y en `image` queda
// la URL del Worker {BOT_URL}/img/{canal}/{mensaje}, que redirige a la URL vigente del adjunto. El sitio la
// muestra como cualquier imagen, sin cambios.
import { AUTO_ID } from './firestore.js';
import { orderTowers, findTower } from '../../js/towers.js';

export const SHARE_MS = (24 * 60 + 30) * 60 * 1000; // link público del bot: 24 h 30 min
export const ZONES = ['1', '2', '3'];
const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const shareCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => CODE_CHARS[b % 62]).join('');
export const shareUrl = (site, code) => site.replace(/\/?$/, '/') + '?g=' + code;
export const imgUrl = (botUrl, ref) => `${botUrl.replace(/\/$/, '')}/img/${ref.channelId}/${ref.messageId}`;
/** {channelId, messageId} si la imagen es una URL del bot; si no, null (data URL subida desde el sitio). */
export function parseImgUrl(url) {
  const m = String(url || '').match(/\/img\/(\d{5,25})\/(\d{5,25})$/);
  return m ? { channelId: m[1], messageId: m[2] } : null;
}
const ms = d => d instanceof Date ? d.getTime() : (typeof d === 'number' ? d : 0);

export class GW {
  constructor(fs, clanId) { this.fs = fs; this.clanId = clanId; }
  p(...parts) { return ['clans', this.clanId, 'gwars', ...parts].join('/'); }

  async wars() { return (await this.fs.list(this.p())).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)); }
  /** La GW actual (la más nueva) o la más nueva con ese número. */
  async war(number) {
    const all = await this.wars();
    return (number ? all.find(w => w.number === number) : all[0]) || null;
  }

  async createWar({ enemy, number, by }) {
    const all = await this.wars();
    const n = number || Math.max(0, ...all.map(w => w.number || 0)) + 1;
    const id = AUTO_ID();
    await this.fs.set(this.p(id), { enemy, number: n, createdBy: by, createdAt: new Date() });
    const share = await this.share(id, null, by);
    return { id, enemy, number: n, share };
  }

  /** Crea (o renueva) el link público. Devuelve {code, expiresAt}. */
  async share(gid, oldCode, by) {
    const code = shareCode(), expiresAt = new Date(Date.now() + SHARE_MS);
    const ops = [{ set: `sharedGw/${code}`, data: { clanId: this.clanId, gid, expiresAt, createdBy: by }, exists: false },
      { update: this.p(gid), data: { share: { code, expiresAt } } }];
    if (oldCode) ops.unshift({ delete: `sharedGw/${oldCode}` });
    await this.fs.commit(ops);
    return { code, expiresAt };
  }
  /** Link vigente de la GW; si venció o no hay, crea uno nuevo. */
  async ensureShare(war, by) {
    const s = war.share;
    if (s?.code && ms(s.expiresAt) > Date.now() + 5 * 60 * 1000) return { code: s.code, expiresAt: new Date(ms(s.expiresAt)), renewed: false };
    return { ...(await this.share(war.id, s?.code, by)), renewed: true };
  }

  /** {1:{image, towers:[…con n]}, …} (sin bajar las imágenes si images=false). */
  async zones(gid, { images = false } = {}) {
    const list = await this.fs.list(this.p(gid, 'zones'), images ? null : ['towers']);
    return Object.fromEntries(list.filter(z => ZONES.includes(z.id)).map(z => [z.id, { image: z.image, towers: orderTowers(z.towers || [], z.id) }]));
  }
  async zone(gid, z) { return this.fs.get(this.p(gid, 'zones', z)); }
  saveZone(gid, z, { image, towers, by }) {
    return this.fs.set(this.p(gid, 'zones', z), { image, towers, updatedBy: by, updatedAt: new Date() });
  }

  async reports(gid) { return (await this.fs.list(this.p(gid, 'reports'))).sort((a, b) => ms(a.createdAt) - ms(b.createdAt)); }
  async reportImage(gid, rid) { return (await this.fs.get(this.p(gid, 'reportImages', rid)))?.image || null; }
  async addReport(gid, rep, image) {
    const rid = AUTO_ID();
    await this.fs.commit([
      { set: this.p(gid, 'reports', rid), data: { zone: rep.zone || '', towerId: rep.towerId || '', name: (rep.name || '').slice(0, 40), read: (rep.read || []).slice(0, 4), notes: (rep.notes || '').slice(0, 300), createdBy: rep.by, nick: (rep.nick || '').slice(0, 40), createdAt: new Date() } },
      { set: this.p(gid, 'reportImages', rid), data: { image, createdBy: rep.by } }]);
    return rid;
  }

  /** Busca la torre de un código interpretado ({zone, label} o {zone, legacy}). Devuelve {zone, tower, code} o null. */
  static findTower(zones, parsed) {
    const tw = zones[parsed.zone] ? findTower(zones[parsed.zone].towers, parsed) : null;
    return tw ? { zone: parsed.zone, tower: tw, code: tw.code } : null;
  }
  /** Código actual ("A3") de una torre por id. */
  static towerCodeOf(zones, zone, towerId) { return zones[zone]?.towers.find(t => t.id === towerId)?.code || null; }

  // ---------- calls (reservar una torre) ----------
  callId(zone, towerId) { return `${zone}-${towerId}`; }
  async calls(gid) { return this.fs.list(this.p(gid, 'calls')); }
  async getCall(gid, zone, towerId) { return this.fs.get(this.p(gid, 'calls', this.callId(zone, towerId))); }
  /** true si quedó reservada para este usuario; si no, devuelve el call que ya existía. */
  async call(gid, zone, tower, user) {
    const ok = await this.fs.create(this.p(gid, 'calls', this.callId(zone, tower.id)), { zone, towerId: tower.id, code: tower.code, name: tower.name || '', userId: user.id, user: user.name, at: new Date() });
    return ok ? true : await this.getCall(gid, zone, tower.id);
  }
  uncall(gid, zone, towerId) { return this.fs.delete(this.p(gid, 'calls', this.callId(zone, towerId))); }

  // ---------- trabajos de OCR ----------
  static async addJob(fs, job) { const id = AUTO_ID(); await fs.set(`botJobs/${id}`, { ...job, createdAt: new Date() }); return id; }
}
