// Capa de datos. Misma interfaz para Firestore y para el modo local (localStorage).
//
// Modelo Firestore:
//   users/{uid}/clans/{clanId}            -> {name, joinedAt}     (índice de clanes del usuario)
//   clans/{clanId}                        -> {name, createdBy, createdAt, settings:{attacksPerWeek}}
//   users/{uid}                           -> PRIVADO (solo el usuario y el admin global): {email, displayName, nick, lastLogin}
//   communities/{cid}                     -> {name, createdBy, createdAt}  (solo el super admin las escribe)
//   communities/{cid}/clans/{clanId}      -> {name, addedAt}   clanes de la comunidad
//   communities/{cid}/admins/{uid}        -> {nick, addedAt}   admins de la comunidad (sin correo)
//   clanLinks/{clanId}                    -> {communityId, name}  enlace clan -> comunidad que usan las reglas
//   users/{uid}/communities/{cid}         -> {name, addedAt}   índice de las comunidades que administra el usuario
//   clanNames/{clave del nombre}         -> {clanId, name}  nombre reservado: un clan por nombre (ver clanNameKey)
//   clanOwners/{uid}                      -> {clanId}        clan que creó cada usuario: uno por usuario (salvo super admin)
//   clans/{clanId}/members/{uid}          -> {role: owner|editor|viewer|pending, nick, joinedAt}  (sin datos personales)
//   clans/{clanId}/players/{playerId}     -> {name, aliases[], active, createdAt}
//   clans/{clanId}/snapshots/{YYYY-MM-DD} -> {date, season, possibleAttacks, entries:{playerId:{name,rank,ow,od,ol,dw,dd,dl}}, createdBy, updatedAt}
//   clans/{clanId}/gwars/{gid}            -> {enemy, number, createdBy, createdAt, share?:{code, expiresAt}}   GW contra un clan (info enemiga)
//   sharedGw/{código}                    -> {clanId, gid, expiresAt, createdBy}   link público de una GW (24 h, solo con el código exacto)
//   clans/{clanId}/gwars/{gid}/zones/{1|2|3}         -> {image (JPEG data URL), towers:[{id,name,x,y}], updatedBy, updatedAt}
//   clans/{clanId}/gwars/{gid}/reports/{rid}         -> {zone, towerId, name, read[], notes, createdBy, nick, createdAt}
//   clans/{clanId}/gwars/{gid}/reportImages/{rid}    -> {image, createdBy}   captura del duelo (aparte: se carga al abrirla)
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/11.0.2';

export async function createStore() {
  return firebaseConfig ? new FirebaseStore().init() : new LocalStore().init();
}

/** Clave para comparar nombres de clan sin distinguir mayúsculas, tildes ni espacios repetidos. */
export const clanKey = n => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
/**
 * Clave ÚNICA del nombre (id del doc clanNames): minúsculas y espacios colapsados.
 * Debe coincidir exactamente con nameKey() de firestore.rules (por eso no quita tildes).
 */
export const clanNameKey = n => String(n || '').toLowerCase().replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '').replace(/\//g, '_');
const takenMsg = n => `Ya existe un clan llamado “${n}”. Elige otro nombre o, si es tu clan, pide el código a su dueño y únete.`;
const normPlayer = n => String(n || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Código del link público: 10 caracteres al azar (62^10 combinaciones, no se puede adivinar). */
export const shareCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
export const SHARE_MS = 24 * 3600 * 1000; // el link vence solo a las 24 h
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

class LocalStore {
  mode = 'local';
  async init() {
    this.db = JSON.parse(localStorage.getItem('gwt') || '{"clans":{}}');
    this.user = { uid: 'local', displayName: 'Modo local' };
    return this;
  }
  _save() { localStorage.setItem('gwt', JSON.stringify(this.db)); }
  onAuth(cb) { cb(this.user); }
  async signIn() {} async signOut() {}
  async myClans() { return Object.entries(this.db.clans).map(([id, c]) => ({ id, name: c.name, role: 'owner' })); }
  _taken(name, except) { return Object.entries(this.db.clans).find(([id, c]) => id !== except && clanNameKey(c.name) === clanNameKey(name)); }
  async createClan(name) {
    const dup = this._taken(name); if (dup) throw new Error(takenMsg(dup[1].name));
    const id = rid();
    this.db.clans[id] = { name, settings: { attacksPerWeek: 9 }, players: {}, snapshots: {}, members: { local: { role: 'owner', displayName: 'Yo' } } };
    this._save(); return id;
  }
  async joinClan() { throw new Error('En modo local no hay clanes compartidos.'); }
  async renameClan(id, name) {
    const dup = this._taken(name, id); if (dup) throw new Error(takenMsg(dup[1].name));
    this.db.clans[id].name = name; if (this.db.clans[id].public) this.db.clans[id].public.name = name; this._save(); }
  async deleteClan(id) { delete this.db.clans[id]; this._save(); }
  async clanStats(id) {
    const c = this.db.clans[id]; const dates = Object.keys(c.snapshots || {}).sort();
    return { members: Object.entries(c.members || {}).map(([uid, m]) => ({ uid, ...m })), players: Object.keys(c.players || {}).length, snapshots: dates.length, lastDate: dates.at(-1) || null, communityId: null };
  }
  async mergeClans() { throw new Error('La fusión de clanes solo está disponible con Firebase.'); }
  async getClan(id) { const c = this.db.clans[id]; return c && { id, name: c.name, settings: c.settings, role: 'owner' }; }
  async updateClanSettings(id, settings) { this.db.clans[id].settings = settings; this._save(); }
  async listMembers(id) { return Object.entries(this.db.clans[id].members).map(([uid, m]) => ({ uid, ...m })); }
  async setMemberRole() {} async removeMember() {}
  async listPlayers(id) { return Object.entries(this.db.clans[id].players).map(([pid, p]) => ({ id: pid, ...p })); }
  async savePlayer(id, p) {
    const pid = p.id || rid(); const { id: _, ...data } = p;
    this.db.clans[id].players[pid] = { aliases: [], active: true, ...data }; this._save(); return pid;
  }
  async deletePlayer(id, pid) { delete this.db.clans[id].players[pid]; this._save(); }
  async listSnapshots(id) { return Object.values(this.db.clans[id].snapshots); }
  async saveSnapshot(id, snap) { this.db.clans[id].snapshots[snap.date] = snap; this._save(); }
  async deleteSnapshot(id, date) { delete this.db.clans[id].snapshots[date]; this._save(); }
  async registerProfile() {}
  async myCommunities() { return []; } async listCommunities() { return []; } async listCommunityClans() { return []; }
  async listCommunityAdmins() { return []; } async createCommunity() {} async renameCommunity() {} async deleteCommunity() {}
  async addClanToCommunity() {} async removeClanFromCommunity() {} async addCommunityAdmin() {} async removeCommunityAdmin() {}
  async getNick() { return 'local'; } async setNick() {} async syncNick() {} async adminCleanMembers() { return { cleaned: 0, total: 0 }; }
  async adminReserveClanNames() { return { names: 0, owners: 0, duplicates: [] }; }
  async globalRole() {
    if (this._g) return this._g;
    const { getDoc } = this.F;
    const g = { admin: false, viewer: false, error: null, uid: this.uid, email: this.auth.currentUser?.email, project: firebaseConfig.projectId, path: 'admins/' + this.uid, fromServer: false };
    try { const r = await this.F.getDocFromServer(this._d('admins', this.uid)); g.fromServer = true; g.admin = r.exists(); }
    catch (e) { g.error = 'admins: ' + (e.code || e.message); console.error('globalRole admins:', e); }
    // el rol de lector solo importa si no es admin (el admin ya lo ve todo)
    if (!g.admin) {
      try { g.viewer = (await getDoc(this._d('globalViewers', this.uid))).exists(); }
      catch (e) { g.error = (g.error ? g.error + ' · ' : '') + 'globalViewers: ' + (e.code || e.message); console.error('globalRole globalViewers:', e); }
    }
    return (this._g = g);
  }
  async listAllClans() { return []; }
  async listGlobalViewers() { return []; } async listUsers() { return []; }
  async addGlobalViewer() {} async removeGlobalViewer() {}
  async listPublicClans() { return Object.entries(this.db.clans).map(([id, c]) => ({ id, ...(c.public || {}) })).filter(c => c.name); }
  async publishClan(id, data) { this.db.clans[id].public = data; this._save(); }
  async unpublishClan(id) { delete this.db.clans[id].public; this._save(); }
  // --- info enemiga (GW: mapa de 3 zonas, torres y capturas de duelos) ---
  _gw(id, gid) { const c = this.db.clans[id]; c.gwars ||= {}; return gid ? c.gwars[gid] : c.gwars; }
  _saveSafe() { try { this._save(); } catch (e) { throw new Error('El navegador no tiene espacio para guardar más capturas en modo local.'); } }
  async listGwars(id) { return Object.entries(this._gw(id)).map(([gid, g]) => ({ id: gid, enemy: g.enemy, number: g.number, createdAt: g.createdAt, share: g.share || null })); }
  async shareGwar(id, gid) {
    const g = this._gw(id, gid); this.db.shared ||= {};
    if (g.share) delete this.db.shared[g.share.code];
    const share = { code: shareCode(), expiresAt: Date.now() + SHARE_MS };
    this.db.shared[share.code] = { clanId: id, gid, expiresAt: share.expiresAt };
    g.share = share; this._save(); return share;
  }
  async unshareGwar(id, gid) { const g = this._gw(id, gid); if (g.share) delete this.db.shared?.[g.share.code]; g.share = null; this._save(); }
  async getShared(code) {
    const sh = this.db.shared?.[code]; if (!sh) return null;
    if (sh.expiresAt <= Date.now()) return { expired: true };
    const g = this._gw(sh.clanId, sh.gid); if (!g) return null;
    return { clanId: sh.clanId, gid: sh.gid, expiresAt: sh.expiresAt, gw: { id: sh.gid, enemy: g.enemy, number: g.number } };
  }
  async saveGwar(id, g) {
    const gid = g.id || rid(); const cur = this._gw(id)[gid] || { zones: {}, reports: {}, images: {}, createdAt: Date.now() };
    this._gw(id)[gid] = { ...cur, enemy: g.enemy, number: g.number }; this._saveSafe(); return gid;
  }
  async deleteGwar(id, gid) { delete this._gw(id)[gid]; this._save(); }
  async getZones(id, gid) { return structuredClone(this._gw(id, gid)?.zones || {}); }
  async saveZone(id, gid, z, data) { this._gw(id, gid).zones[z] = { image: data.image, towers: data.towers }; this._saveSafe(); }
  async listReports(id, gid) { return Object.entries(this._gw(id, gid)?.reports || {}).map(([r, x]) => ({ id: r, ...x })); }
  async addReport(id, gid, rep, image) {
    const g = this._gw(id, gid), r = rid();
    g.reports[r] = { ...rep, createdBy: 'local', nick: 'local', createdAt: Date.now() }; g.images[r] = image; this._saveSafe(); return r;
  }
  async updateReport(id, gid, r, data) { Object.assign(this._gw(id, gid).reports[r], data); this._save(); }
  async getReportImage(id, gid, r) { return this._gw(id, gid)?.images?.[r] || null; }
  async deleteReport(id, gid, r) { const g = this._gw(id, gid); delete g.reports[r]; delete g.images[r]; this._save(); }
}

export class FirebaseStore {
  mode = 'firebase';
  async init() {
    const [{ initializeApp }, auth, fs] = await Promise.all([
      import(`${SDK}/firebase-app.js`), import(`${SDK}/firebase-auth.js`), import(`${SDK}/firebase-firestore.js`),
    ]);
    this.A = auth; this.F = fs;
    const app = initializeApp(firebaseConfig);
    this.auth = auth.getAuth(app);
    this.db = fs.getFirestore(app);
    return this;
  }
  get uid() { return this.auth.currentUser?.uid; }
  onAuth(cb) { this.A.onAuthStateChanged(this.auth, u => { this._g = null; cb(u); }); }
  signIn() { return this.A.signInWithPopup(this.auth, new this.A.GoogleAuthProvider()); }
  signOut() { return this.A.signOut(this.auth); }
  _d(...p) { return this.F.doc(this.db, ...p); }
  _c(...p) { return this.F.collection(this.db, ...p); }

  async myClans() {
    const { getDocs, getDoc } = this.F;
    const snap = await getDocs(this._c('users', this.uid, 'clans'));
    const out = [];
    await Promise.all(snap.docs.map(async d => {
      const [c, m] = await Promise.all([getDoc(this._d('clans', d.id)).catch(() => null), getDoc(this._d('clans', d.id, 'members', this.uid)).catch(() => null)]);
      // clan borrado o fusionado: limpia el índice propio
      if (c && !c.exists()) { await this.F.deleteDoc(d.ref).catch(() => {}); return; }
      if (m?.exists()) out.push({ id: d.id, name: c?.data().name || d.data().name, role: m.data().role, order: snap.docs.indexOf(d) });
    }));
    return out.sort((a, b) => a.order - b.order).map(({ order, ...c }) => c);
  }
  /** Crea el clan reservando su nombre (clanNames) y el cupo de un clan por usuario (clanOwners), todo en un batch. */
  async createClan(name) {
    const { writeBatch, serverTimestamp, getDoc, deleteDoc } = this.F;
    const key = clanNameKey(name);
    if (!key) throw new Error('Escribe un nombre para el clan.');
    const u = this.auth.currentUser;
    const admin = (await this.globalRole()).admin;
    const taken = await getDoc(this._d('clanNames', key));
    if (taken.exists()) throw new Error(takenMsg(taken.data().name || name));
    if (!admin) {
      const mine = await getDoc(this._d('clanOwners', u.uid));
      if (mine.exists()) {
        const c = await getDoc(this._d('clans', mine.data().clanId)).catch(() => null);
        if (c?.exists()) throw new Error(`Ya creaste el clan “${c.data().name}”. Cada usuario puede crear un solo clan; para usar otro, pide el código a su dueño y únete.`);
        await deleteDoc(mine.ref); // el clan ya no existe: se libera el cupo
      }
    }
    const ref = this.F.doc(this._c('clans'));
    const b = writeBatch(this.db);
    b.set(ref, { name, createdBy: u.uid, createdAt: serverTimestamp(), settings: { attacksPerWeek: 9 } });
    b.set(this._d('clans', ref.id, 'members', u.uid), { role: 'owner', nick: this.nick, joinedAt: serverTimestamp() });
    b.set(this._d('users', u.uid, 'clans', ref.id), { name, joinedAt: serverTimestamp() });
    b.set(this._d('clanNames', key), { clanId: ref.id, name });
    if (!admin) b.set(this._d('clanOwners', u.uid), { clanId: ref.id });
    try { await b.commit(); }
    catch (e) {
      // carrera: otro usuario reservó el nombre (o se creó otro clan) entre la comprobación y el commit
      if (e.code === 'permission-denied') {
        const t2 = await getDoc(this._d('clanNames', key)).catch(() => null);
        if (t2?.exists()) throw new Error(takenMsg(t2.data().name || name));
        if (!admin) throw new Error('No se pudo crear el clan: cada usuario puede crear un solo clan.');
      }
      throw e;
    }
    return ref.id;
  }
  /** Pide unirse: queda "pending" hasta que el dueño lo acepte. */
  async joinClan(clanId) {
    const { getDoc, writeBatch, serverTimestamp } = this.F;
    const c = await getDoc(this._d('clans', clanId));
    if (!c.exists()) throw new Error('No existe un clan con ese código.');
    const u = this.auth.currentUser;
    const mine = await getDoc(this._d('clans', clanId, 'members', u.uid));
    const open = c.data().settings?.openJoin === true;
    const b = writeBatch(this.db);
    if (!mine.exists()) b.set(this._d('clans', clanId, 'members', u.uid), { role: open ? 'viewer' : 'pending', nick: this.nick, joinedAt: serverTimestamp() });
    b.set(this._d('users', u.uid, 'clans', clanId), { name: c.data().name, joinedAt: serverTimestamp() });
    await b.commit();
    return mine.exists() ? mine.data().role : (open ? 'viewer' : 'pending');
  }
  async getClan(id) {
    const { getDoc } = this.F;
    const [c, m] = await Promise.all([getDoc(this._d('clans', id)), getDoc(this._d('clans', id, 'members', this.uid))]);
    if (!c.exists()) return null;
    let role = m.exists() ? m.data().role : null;
    // lectores globales y admins ven cualquier clan en solo lectura
    let manager = false; // puede elegir quién administra el clan (super admin o admin de su comunidad)
    if (!['owner', 'editor', 'viewer'].includes(role)) {
      const g = await this.globalRole();
      if (g.admin || g.viewer) { role = 'viewer'; manager = g.admin; }
      else {
        const link = await getDoc(this._d('clanLinks', id)).catch(() => null);
        if (link?.exists()) {
          const a = await getDoc(this._d('communities', link.data().communityId, 'admins', this.uid)).catch(() => null);
          if (a?.exists()) { role = 'viewer'; manager = true; }
        }
      }
    }
    return { id, ...c.data(), role, manager };
  }
  /** Renombra el clan (dueño, admin global o admin de su comunidad) y actualiza las copias del nombre que se puedan. */
  async renameClan(id, name) {
    const { updateDoc, getDoc, writeBatch } = this.F;
    const key = clanNameKey(name);
    if (!key) throw new Error('Escribe un nombre para el clan.');
    const cur = await getDoc(this._d('clans', id));
    if (!cur.exists()) throw new Error('El clan ya no existe.');
    const oldKey = clanNameKey(cur.data().name);
    const [now, old] = await Promise.all([getDoc(this._d('clanNames', key)), key === oldKey ? null : getDoc(this._d('clanNames', oldKey)).catch(() => null)]);
    if (now.exists() && now.data().clanId !== id) throw new Error(takenMsg(now.data().name || name));
    const b = writeBatch(this.db);
    b.update(this._d('clans', id), { name });
    if (!now.exists()) b.set(now.ref, { clanId: id, name });
    // libera el nombre anterior (solo si estaba reservado por este clan)
    if (old?.exists() && old.data().clanId === id) b.delete(old.ref);
    try { await b.commit(); }
    catch (e) {
      if (e.code === 'permission-denied') {
        const t2 = await getDoc(this._d('clanNames', key)).catch(() => null);
        if (t2?.exists() && t2.data().clanId !== id) throw new Error(takenMsg(t2.data().name || name));
      }
      throw e;
    }
    const soft = p => p.catch(e => console.warn('renameClan:', e.code || e.message));
    await soft(updateDoc(this._d('users', this.uid, 'clans', id), { name }));
    const pub = await getDoc(this._d('publicClans', id)).catch(() => null);
    if (pub?.exists()) await soft(updateDoc(pub.ref, { name }));
    if ((await this.globalRole()).admin) {
      const link = await getDoc(this._d('clanLinks', id)).catch(() => null);
      if (link?.exists()) {
        await soft(updateDoc(link.ref, { name }));
        await soft(updateDoc(this._d('communities', link.data().communityId, 'clans', id), { name }));
      }
    }
  }
  /** Cifras para decidir qué clan es el original: miembros, jugadores, registros y comunidad. */
  async clanStats(id) {
    const { getDocs, getDoc } = this.F;
    const [m, p, s, link] = await Promise.all([
      getDocs(this._c('clans', id, 'members')), getDocs(this._c('clans', id, 'players')), getDocs(this._c('clans', id, 'snapshots')),
      getDoc(this._d('clanLinks', id)).catch(() => null)]);
    const dates = s.docs.map(d => d.id).sort();
    return { members: m.docs.map(d => ({ uid: d.id, role: d.data().role, nick: d.data().nick || '' })), players: p.size, snapshots: s.size, lastDate: dates.at(-1) || null, communityId: link?.exists() ? link.data().communityId : null };
  }
  async _deleteRefs(refs) {
    for (let i = 0; i < refs.length; i += 400) {
      const b = this.F.writeBatch(this.db);
      refs.slice(i, i + 400).forEach(r => b.delete(r));
      await b.commit();
    }
  }
  /** Borra el clan con todos sus jugadores, registros y miembros. Solo dueño o admin global. No se puede deshacer. */
  async deleteClan(id) {
    const { getDocs, getDoc, deleteDoc } = this.F;
    const admin = (await this.globalRole()).admin;
    const [players, snaps, members] = await Promise.all(['players', 'snapshots', 'members'].map(k => getDocs(this._c('clans', id, k))));
    await this._deleteRefs([...players.docs, ...snaps.docs].map(d => d.ref));
    const gw = await getDocs(this._c('clans', id, 'gwars')).catch(() => null);
    for (const g of gw?.docs || []) await this.deleteGwar(id, g.id).catch(e => console.warn('deleteClan gwars:', e.code || e.message));
    const others = members.docs.filter(d => d.id !== this.uid);
    if (admin) await this._deleteRefs(others.map(d => this._d('users', d.id, 'clans', id))).catch(e => console.warn('deleteClan índices:', e));
    await this._deleteRefs(others.map(d => d.ref));
    await deleteDoc(this._d('publicClans', id)).catch(e => console.warn('deleteClan publicClans:', e.code || e.message));
    if (admin) {
      const link = await getDoc(this._d('clanLinks', id)).catch(() => null);
      if (link?.exists()) await this._deleteRefs([this._d('communities', link.data().communityId, 'clans', id), link.ref]);
    }
    // el clan se borra junto con su nombre reservado y el cupo de su creador (quedan libres)
    const clan = await getDoc(this._d('clans', id));
    const b = this.F.writeBatch(this.db);
    if (clan.exists()) {
      const [nm, cr] = await Promise.all([
        getDoc(this._d('clanNames', clanNameKey(clan.data().name))).catch(() => null),
        clan.data().createdBy && (admin || clan.data().createdBy === this.uid) ? getDoc(this._d('clanOwners', clan.data().createdBy)).catch(() => null) : null]);
      if (nm?.exists() && nm.data().clanId === id) b.delete(nm.ref);
      if (cr?.exists() && cr.data().clanId === id) b.delete(cr.ref);
    }
    b.delete(this._d('clans', id));
    await b.commit();
    // al final: mi propia ficha (las reglas la dejan borrar una vez que el clan ya no existe) y mi índice
    await deleteDoc(this._d('clans', id, 'members', this.uid)).catch(() => {});
    await deleteDoc(this._d('users', this.uid, 'clans', id)).catch(() => {});
  }
  /**
   * Solo admin global: mueve jugadores, registros y miembros de srcId a dstId y después borra srcId.
   * Jugadores con el mismo nombre (o alias) se unen; en registros de la misma fecha gana lo que ya tenía el destino.
   */
  async mergeClans(srcId, dstId, onStep = () => {}) {
    if (srcId === dstId) throw new Error('Elige dos clanes distintos.');
    if (!(await this.globalRole()).admin) throw new Error('Solo el administrador global puede fusionar clanes.');
    const { getDocs, getDoc, writeBatch, serverTimestamp, doc } = this.F;
    const dst = await getDoc(this._d('clans', dstId));
    if (!dst.exists()) throw new Error('El clan destino no existe.');
    const load = async (id, k) => (await getDocs(this._c('clans', id, k))).docs.map(d => ({ id: d.id, ...d.data() }));
    const [sp, dp, ss, ds, sm, dm] = await Promise.all([load(srcId, 'players'), load(dstId, 'players'), load(srcId, 'snapshots'), load(dstId, 'snapshots'), load(srcId, 'members'), load(dstId, 'members')]);
    const ops = [];
    // 1) jugadores
    onStep('jugadores');
    const byName = new Map(), dIds = new Set(dp.map(p => p.id)), dById = Object.fromEntries(dp.map(p => [p.id, p]));
    for (const p of dp) for (const n of [p.name, ...(p.aliases || [])]) if (normPlayer(n) && !byName.has(normPlayer(n))) byName.set(normPlayer(n), p.id);
    const map = {}; let created = 0;
    for (const p of sp) {
      const hit = [p.name, ...(p.aliases || [])].map(n => byName.get(normPlayer(n))).find(Boolean);
      if (hit) {
        map[p.id] = hit;
        const t = dById[hit];
        const aliases = [...new Set([...(t.aliases || []), ...[p.name, ...(p.aliases || [])].filter(n => n && n !== t.name)])].slice(0, 20);
        if (aliases.length !== (t.aliases || []).length) { t.aliases = aliases; ops.push(b => b.set(this._d('clans', dstId, 'players', hit), { aliases }, { merge: true })); }
      } else {
        const nid = dIds.has(p.id) ? doc(this._c('clans', dstId, 'players')).id : p.id;
        map[p.id] = nid; dIds.add(nid); created++;
        for (const n of [p.name, ...(p.aliases || [])]) if (normPlayer(n)) byName.set(normPlayer(n), nid);
        dById[nid] = { name: p.name, aliases: (p.aliases || []).slice(0, 20) };
        ops.push(b => b.set(this._d('clans', dstId, 'players', nid), { name: p.name, aliases: (p.aliases || []).slice(0, 20), active: p.active !== false, createdAt: serverTimestamp() }));
      }
    }
    // 2) registros (snapshots), con los ids de jugador ya traducidos
    const dByDate = Object.fromEntries(ds.map(s => [s.id, s]));
    const seasonOrder = {};
    for (const s of [...ss].sort((a, b) => a.id.localeCompare(b.id))) (seasonOrder[s.season] ||= []).push(s.id);
    for (const s of ss) {
      const entries = {};
      for (const [pid, e] of Object.entries(s.entries || {})) { const k = map[pid] || pid; if (!entries[k]) entries[k] = e; }
      const cur = dByDate[s.id];
      const out = cur
        ? { date: s.id, season: cur.season, weekNo: cur.weekNo, possibleAttacks: Math.max(cur.possibleAttacks || 0, s.possibleAttacks || 0), entries: { ...entries, ...(cur.entries || {}) } }
        : { date: s.id, season: s.season || 'Temporada', weekNo: Number.isInteger(s.weekNo) ? s.weekNo : seasonOrder[s.season].indexOf(s.id) + 1, possibleAttacks: s.possibleAttacks || 0, entries };
      if (!Number.isInteger(out.weekNo)) out.weekNo = 1;
      if (Object.keys(out.entries).length > 100) throw new Error(`El registro del ${s.id} tendría más de 100 jugadores al fusionar. No se hizo ningún cambio.`);
      ops.push(b => b.set(this._d('clans', dstId, 'snapshots', s.id), { ...out, createdBy: this.uid, updatedAt: serverTimestamp() }));
    }
    // 3) miembros: se suman al destino con su rol (si ya estaban, se queda el rol más alto)
    const rank = { pending: 0, viewer: 1, editor: 2, owner: 3 };
    const dmBy = Object.fromEntries(dm.map(m => [m.id, m]));
    const dstName = dst.data().name;
    for (const m of sm) {
      const have = dmBy[m.id];
      if (!have) ops.push(b => b.set(this._d('clans', dstId, 'members', m.id), { role: m.role in rank ? m.role : 'pending', nick: typeof m.nick === 'string' ? m.nick.slice(0, 20) : '', joinedAt: m.joinedAt ?? serverTimestamp() }));
      else if ((rank[m.role] ?? 0) > (rank[have.role] ?? 0)) ops.push(b => b.update(this._d('clans', dstId, 'members', m.id), { role: m.role }));
      ops.push(b => b.set(this._d('users', m.id, 'clans', dstId), { name: dstName, joinedAt: serverTimestamp() }));
    }
    onStep('copiando');
    for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(this.db); ops.slice(i, i + 400).forEach(f => f(b)); await b.commit(); }
    // 4) recién ahora se borra el duplicado
    onStep('borrando');
    await this.deleteClan(srcId);
    return { players: sp.length, newPlayers: created, snapshots: ss.length, members: sm.length };
  }
  updateClanSettings(id, settings) { return this.F.updateDoc(this._d('clans', id), { settings }); }
  async listMembers(id) {
    const s = await this.F.getDocs(this._c('clans', id, 'members'));
    return s.docs.map(d => ({ uid: d.id, ...d.data() }));
  }
  setMemberRole(id, uid, role) { return this.F.updateDoc(this._d('clans', id, 'members', uid), { role }); }
  removeMember(id, uid) { return this.F.deleteDoc(this._d('clans', id, 'members', uid)); }
  async listPlayers(id) {
    const s = await this.F.getDocs(this._c('clans', id, 'players'));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async savePlayer(id, p) {
    const { setDoc, doc, serverTimestamp } = this.F;
    const ref = p.id ? this._d('clans', id, 'players', p.id) : doc(this._c('clans', id, 'players'));
    const data = { name: p.name, aliases: p.aliases || [], active: p.active !== false };
    if (!p.id) data.createdAt = serverTimestamp();
    await setDoc(ref, data, { merge: true });
    return ref.id;
  }
  deletePlayer(id, pid) { return this.F.deleteDoc(this._d('clans', id, 'players', pid)); }
  async listSnapshots(id) {
    const s = await this.F.getDocs(this._c('clans', id, 'snapshots'));
    return s.docs.map(d => d.data());
  }
  saveSnapshot(id, snap) {
    const { setDoc, serverTimestamp } = this.F;
    return setDoc(this._d('clans', id, 'snapshots', snap.date), { ...snap, createdBy: this.uid, updatedAt: serverTimestamp() });
  }
  deleteSnapshot(id, date) { return this.F.deleteDoc(this._d('clans', id, 'snapshots', date)); }

  // --- info enemiga: clans/{id}/gwars/{gid} + zones/{1|2|3} + reports/{rid} + reportImages/{rid} ---
  _ms(v) { return v?.toMillis ? v.toMillis() : v || 0; }
  async listGwars(id) {
    const s = await this.F.getDocs(this._c('clans', id, 'gwars'));
    return s.docs.map(d => ({ id: d.id, enemy: d.data().enemy, number: d.data().number, createdAt: this._ms(d.data().createdAt),
      share: d.data().share ? { code: d.data().share.code, expiresAt: this._ms(d.data().share.expiresAt) } : null }));
  }
  /** Crea (o reemplaza) el link público de la GW: el código anterior deja de existir. Vence a las 24 h. */
  async shareGwar(id, gid) {
    const { writeBatch, getDoc, Timestamp } = this.F;
    const cur = await getDoc(this._d('clans', id, 'gwars', gid));
    const old = cur.data()?.share?.code;
    const code = shareCode(), expiresAt = Timestamp.fromMillis(Date.now() + SHARE_MS - 60000);
    const b = writeBatch(this.db);
    if (old) b.delete(this._d('sharedGw', old));
    b.set(this._d('sharedGw', code), { clanId: id, gid, expiresAt, createdBy: this.uid });
    b.update(this._d('clans', id, 'gwars', gid), { share: { code, expiresAt } });
    await b.commit();
    return { code, expiresAt: expiresAt.toMillis() };
  }
  async unshareGwar(id, gid) {
    const { writeBatch, getDoc } = this.F;
    const cur = await getDoc(this._d('clans', id, 'gwars', gid));
    const b = writeBatch(this.db);
    if (cur.data()?.share?.code) b.delete(this._d('sharedGw', cur.data().share.code));
    b.update(this._d('clans', id, 'gwars', gid), { share: null });
    await b.commit();
  }
  /** Para la página pública (sin login): {clanId, gid, expiresAt, gw}, {expired:true} o null. */
  async getShared(code) {
    const { getDoc } = this.F;
    const sh = await getDoc(this._d('sharedGw', code)).catch(() => null);
    if (!sh?.exists()) return null;
    const { clanId, gid, expiresAt } = sh.data();
    if (this._ms(expiresAt) <= Date.now()) return { expired: true };
    const g = await getDoc(this._d('clans', clanId, 'gwars', gid)).catch(() => null);
    if (!g?.exists() || g.data().share?.code !== code) return null;
    return { clanId, gid, expiresAt: this._ms(expiresAt), gw: { id: gid, enemy: g.data().enemy, number: g.data().number } };
  }
  async saveGwar(id, g) {
    const { setDoc, doc, serverTimestamp } = this.F;
    const ref = g.id ? this._d('clans', id, 'gwars', g.id) : doc(this._c('clans', id, 'gwars'));
    const data = { enemy: g.enemy, number: g.number };
    if (!g.id) Object.assign(data, { createdBy: this.uid, createdAt: serverTimestamp() });
    await setDoc(ref, data, { merge: true });
    return ref.id;
  }
  async deleteGwar(id, gid) {
    const { getDocs, deleteDoc } = this.F;
    const subs = await Promise.all(['zones', 'reports', 'reportImages'].map(k => getDocs(this._c('clans', id, 'gwars', gid, k))));
    // de a pocos: cada documento puede pesar cerca de 1 MB
    for (const s of subs) for (const d of s.docs) await deleteDoc(d.ref);
    const g = await this.F.getDoc(this._d('clans', id, 'gwars', gid)).catch(() => null);
    if (g?.data()?.share?.code) await deleteDoc(this._d('sharedGw', g.data().share.code)).catch(() => {});
    await deleteDoc(this._d('clans', id, 'gwars', gid));
  }
  async getZones(id, gid) {
    const s = await this.F.getDocs(this._c('clans', id, 'gwars', gid, 'zones'));
    return Object.fromEntries(s.docs.map(d => [d.id, { image: d.data().image, towers: d.data().towers || [] }]));
  }
  saveZone(id, gid, z, data) {
    const { setDoc, serverTimestamp } = this.F;
    return setDoc(this._d('clans', id, 'gwars', gid, 'zones', String(z)), { image: data.image, towers: data.towers, updatedBy: this.uid, updatedAt: serverTimestamp() });
  }
  async listReports(id, gid) {
    const s = await this.F.getDocs(this._c('clans', id, 'gwars', gid, 'reports'));
    return s.docs.map(d => ({ id: d.id, ...d.data(), createdAt: this._ms(d.data().createdAt) }));
  }
  async addReport(id, gid, rep, image) {
    const { writeBatch, doc, serverTimestamp } = this.F;
    const ref = doc(this._c('clans', id, 'gwars', gid, 'reports'));
    const b = writeBatch(this.db);
    b.set(ref, { zone: rep.zone, towerId: rep.towerId, name: rep.name, read: rep.read || [], notes: rep.notes || '', createdBy: this.uid, nick: this.nick || '', createdAt: serverTimestamp() });
    b.set(this._d('clans', id, 'gwars', gid, 'reportImages', ref.id), { image, createdBy: this.uid });
    await b.commit();
    return ref.id;
  }
  updateReport(id, gid, r, data) { return this.F.updateDoc(this._d('clans', id, 'gwars', gid, 'reports', r), data); }
  async getReportImage(id, gid, r) {
    const d = await this.F.getDoc(this._d('clans', id, 'gwars', gid, 'reportImages', r));
    return d.exists() ? d.data().image : null;
  }
  async deleteReport(id, gid, r) {
    const b = this.F.writeBatch(this.db);
    b.delete(this._d('clans', id, 'gwars', gid, 'reportImages', r));
    b.delete(this._d('clans', id, 'gwars', gid, 'reports', r));
    await b.commit();
  }

  // --- comunidades ---
  /** Comunidades que el usuario administra (el super admin ve todas). */
  async myCommunities() {
    const g = await this.globalRole();
    if (g.admin) return this.listCommunities();
    const s = await this.F.getDocs(this._c('users', this.uid, 'communities')).catch(() => null);
    return s ? s.docs.map(d => ({ id: d.id, name: d.data().name })) : [];
  }
  async listCommunities() {
    const s = await this.F.getDocs(this._c('communities'));
    return s.docs.map(d => ({ id: d.id, name: d.data().name }));
  }
  async listCommunityClans(cid) {
    const s = await this.F.getDocs(this._c('communities', cid, 'clans'));
    return s.docs.map(d => ({ id: d.id, name: d.data().name }));
  }
  async listCommunityAdmins(cid) {
    const s = await this.F.getDocs(this._c('communities', cid, 'admins'));
    return s.docs.map(d => ({ uid: d.id, nick: d.data().nick }));
  }
  async createCommunity(name) {
    const ref = this.F.doc(this._c('communities'));
    await this.F.setDoc(ref, { name, createdBy: this.uid, createdAt: this.F.serverTimestamp() });
    return ref.id;
  }
  async renameCommunity(cid, name) {
    const { writeBatch, serverTimestamp } = this.F;
    const b = writeBatch(this.db);
    b.update(this._d('communities', cid), { name });
    for (const a of await this.listCommunityAdmins(cid)) b.set(this._d('users', a.uid, 'communities', cid), { name, addedAt: serverTimestamp() });
    await b.commit();
  }
  /** Borra la comunidad y todo lo que cuelga de ella (enlaces, admins e índices). Los clanes no se tocan. */
  async deleteCommunity(cid) {
    const { deleteDoc } = this.F;
    for (const c of await this.listCommunityClans(cid)) { await deleteDoc(this._d('clanLinks', c.id)); await deleteDoc(this._d('communities', cid, 'clans', c.id)); }
    for (const a of await this.listCommunityAdmins(cid)) { await deleteDoc(this._d('users', a.uid, 'communities', cid)); await deleteDoc(this._d('communities', cid, 'admins', a.uid)); }
    await deleteDoc(this._d('communities', cid));
  }
  async addClanToCommunity(cid, clan) {
    const { getDoc, writeBatch, serverTimestamp } = this.F;
    const cur = await getDoc(this._d('clanLinks', clan.id));
    if (cur.exists() && cur.data().communityId !== cid) throw new Error('Ese clan ya pertenece a otra comunidad. Quítalo de allí primero.');
    const b = writeBatch(this.db);
    b.set(this._d('communities', cid, 'clans', clan.id), { name: clan.name, addedAt: serverTimestamp() });
    b.set(this._d('clanLinks', clan.id), { communityId: cid, name: clan.name });
    await b.commit();
  }
  async removeClanFromCommunity(cid, clanId) {
    const b = this.F.writeBatch(this.db);
    b.delete(this._d('communities', cid, 'clans', clanId));
    b.delete(this._d('clanLinks', clanId));
    await b.commit();
  }
  /** Solo se guarda el nick del admin de comunidad (nunca su correo). */
  async addCommunityAdmin(cid, cname, user) {
    const { writeBatch, serverTimestamp } = this.F;
    const b = writeBatch(this.db);
    b.set(this._d('communities', cid, 'admins', user.uid), { nick: user.nick || '', addedAt: serverTimestamp() });
    b.set(this._d('users', user.uid, 'communities', cid), { name: cname, addedAt: serverTimestamp() });
    await b.commit();
  }
  async removeCommunityAdmin(cid, uid) {
    const b = this.F.writeBatch(this.db);
    b.delete(this._d('communities', cid, 'admins', uid));
    b.delete(this._d('users', uid, 'communities', cid));
    await b.commit();
  }

  // --- perfil, roles globales y pantalla pública ---
  /** Guarda correo/nombre real en el perfil PRIVADO (nunca en el clan) y devuelve el nick, si ya tiene. */
  async registerProfile() {
    const u = this.auth.currentUser;
    await this.F.setDoc(this._d('users', u.uid), { email: u.email || '', displayName: u.displayName || '', lastLogin: this.F.serverTimestamp() }, { merge: true });
    const me = await this.F.getDoc(this._d('users', u.uid));
    this.nick = me.data()?.nick || null;
    return this.nick;
  }
  async getNick() { return this.nick || null; }
  /** Cambia el nick y lo propaga a los clanes del usuario. */
  async setNick(nick) {
    const u = this.auth.currentUser;
    await this.F.setDoc(this._d('users', u.uid), { email: u.email || '', displayName: u.displayName || '', nick, lastLogin: this.F.serverTimestamp() }, { merge: true });
    this.nick = nick;
    await this.syncNick();
  }
  /** Mantiene el nick de cada membresía igual al del perfil (también sustituye el nick vacío de la migración). */
  async syncNick(clans) {
    if (!this.nick) return;
    const { getDoc, updateDoc } = this.F;
    for (const c of clans || await this.myClans()) {
      const ref = this._d('clans', c.id, 'members', this.uid);
      const m = await getDoc(ref).catch(() => null);
      if (m?.exists() && m.data().nick !== this.nick) await updateDoc(ref, { nick: this.nick }).catch(console.error);
    }
  }
  /** Solo admin global: borra correo y nombre real de los documentos de miembros antiguos. */
  async adminCleanMembers() {
    const { getDocs, getDoc, setDoc } = this.F;
    const users = Object.fromEntries((await this.listUsers()).map(u => [u.uid, u]));
    let cleaned = 0, total = 0;
    for (const c of await this.listAllClans()) {
      for (const m of (await getDocs(this._c('clans', c.id, 'members'))).docs) {
        total++;
        const d = m.data();
        if (!('email' in d) && !('displayName' in d) && typeof d.nick === 'string') continue;
        const nick = (typeof d.nick === 'string' && d.nick) || (await getDoc(this._d('users', m.id)).catch(() => null))?.data()?.nick || users[m.id]?.nick || '';
        await setDoc(m.ref, { role: d.role, nick, joinedAt: d.joinedAt ?? this.F.serverTimestamp() });
        cleaned++;
      }
    }
    return { cleaned, total };
  }
  /**
   * Solo admin global (migración, se puede repetir): reserva el nombre de cada clan existente en clanNames
   * (gana el más antiguo) y marca en clanOwners el clan que creó cada usuario. No borra ni cambia clanes.
   * Devuelve los nombres repetidos que quedaron sin reservar para que el admin los renombre o fusione.
   */
  async adminReserveClanNames() {
    const { getDoc, setDoc } = this.F;
    const clans = (await this.listAllClans()).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    let names = 0, owners = 0; const duplicates = [];
    const ownerDone = new Set();
    for (const c of clans) {
      const key = clanNameKey(c.name);
      if (key) {
        const n = await getDoc(this._d('clanNames', key));
        if (!n.exists()) { await setDoc(n.ref, { clanId: c.id, name: c.name }); names++; }
        else if (n.data().clanId !== c.id) duplicates.push({ id: c.id, name: c.name, holderId: n.data().clanId, holderName: n.data().name });
      }
      if (c.createdBy && !ownerDone.has(c.createdBy)) {
        ownerDone.add(c.createdBy);
        const o = await getDoc(this._d('clanOwners', c.createdBy));
        if (!o.exists()) { await setDoc(o.ref, { clanId: c.id }); owners++; }
      }
    }
    return { names, owners, duplicates };
  }
  /** Se guarda la promesa (no solo el resultado) para que llamadas simultáneas al iniciar compartan una sola lectura. */
  globalRole() {
    return this._g ||= (async () => {
      const { getDoc } = this.F;
      let error = null;
      const safe = p => p.catch(e => { error = e.code || e.message; console.error('globalRole:', e); return null; });
      const [a, v] = await Promise.all([safe(getDoc(this._d('admins', this.uid))), safe(getDoc(this._d('globalViewers', this.uid)))]);
      return { admin: !!a?.exists(), viewer: !!v?.exists(), error };
    })();
  }
  async listAllClans() {
    const s = await this.F.getDocs(this._c('clans'));
    return s.docs.map(d => ({ id: d.id, name: d.data().name, createdBy: d.data().createdBy, createdAt: d.data().createdAt?.toMillis?.() ?? null }));
  }
  async listGlobalViewers() {
    const s = await this.F.getDocs(this._c('globalViewers'));
    return s.docs.map(d => ({ uid: d.id, ...d.data() }));
  }
  async listUsers() {
    const s = await this.F.getDocs(this._c('users'));
    return s.docs.map(d => ({ uid: d.id, email: d.data().email, displayName: d.data().displayName, nick: d.data().nick || '' }));
  }
  addGlobalViewer(u) {
    return this.F.setDoc(this._d('globalViewers', u.uid), { email: u.email || '', displayName: u.displayName || '', addedBy: this.uid, addedAt: this.F.serverTimestamp() });
  }
  removeGlobalViewer(uid) { return this.F.deleteDoc(this._d('globalViewers', uid)); }
  async listPublicClans() {
    const s = await this.F.getDocs(this._c('publicClans'));
    return s.docs.map(d => ({ id: d.id, ...d.data() }));
  }
  publishClan(id, data) { return this.F.setDoc(this._d('publicClans', id), { ...data, updatedAt: this.F.serverTimestamp() }); }
  unpublishClan(id) { return this.F.deleteDoc(this._d('publicClans', id)); }
}
