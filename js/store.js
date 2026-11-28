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
//   clans/{clanId}/members/{uid}          -> {role: owner|editor|viewer|pending, nick, joinedAt}  (sin datos personales)
//   clans/{clanId}/players/{playerId}     -> {name, aliases[], active, createdAt}
//   clans/{clanId}/snapshots/{YYYY-MM-DD} -> {date, season, possibleAttacks, entries:{playerId:{name,rank,ow,od,ol,dw,dd,dl}}, createdBy, updatedAt}
import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/11.0.2';

export async function createStore() {
  return firebaseConfig ? new FirebaseStore().init() : new LocalStore().init();
}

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
  async createClan(name) {
    const id = rid();
    this.db.clans[id] = { name, settings: { attacksPerWeek: 9 }, players: {}, snapshots: {}, members: { local: { role: 'owner', displayName: 'Yo' } } };
    this._save(); return id;
  }
  async joinClan() { throw new Error('En modo local no hay clanes compartidos.'); }
  async getClan(id) { const c = this.db.clans[id]; return c && { id, name: c.name, settings: c.settings, role: 'owner' }; }
  async updateClanSettings(id, settings) { this.db.clans[id].settings = settings; this._save(); }
  async listMembers(id) { return Object.entries(this.db.clans[id].members).map(([uid, m]) => ({ uid, ...m })); }
  async setMemberRole() {} async removeMember() {}
  async listPlayers(id) { return Object.entries(this.db.clans[id].players).map(([pid, p]) => ({ id: pid, ...p })); }
  async savePlayer(id, p) {
    const pid = p.id || rid(); const { id: _, ...data } = p;
    this.db.clans[id].players[pid] = { aliases: [], active: true, ...data }; this._save(); return pid;
  }
  async listSnapshots(id) { return Object.values(this.db.clans[id].snapshots); }
  async saveSnapshot(id, snap) { this.db.clans[id].snapshots[snap.date] = snap; this._save(); }
  async deleteSnapshot(id, date) { delete this.db.clans[id].snapshots[date]; this._save(); }
  async registerProfile() {}
  async myCommunities() { return []; } async listCommunities() { return []; } async listCommunityClans() { return []; }
  async listCommunityAdmins() { return []; } async createCommunity() {} async renameCommunity() {} async deleteCommunity() {}
  async addClanToCommunity() {} async removeClanFromCommunity() {} async addCommunityAdmin() {} async removeCommunityAdmin() {}
  async getNick() { return 'local'; } async setNick() {} async syncNick() {} async adminCleanMembers() { return { cleaned: 0, total: 0 }; }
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
}

class FirebaseStore {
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
    for (const d of snap.docs) {
      const m = await getDoc(this._d('clans', d.id, 'members', this.uid)).catch(() => null);
      if (m?.exists()) out.push({ id: d.id, name: d.data().name, role: m.data().role });
    }
    return out;
  }
  async createClan(name) {
    const { writeBatch, serverTimestamp } = this.F;
    const ref = this.F.doc(this._c('clans'));
    const u = this.auth.currentUser;
    const b = writeBatch(this.db);
    b.set(ref, { name, createdBy: u.uid, createdAt: serverTimestamp(), settings: { attacksPerWeek: 9 } });
    b.set(this._d('clans', ref.id, 'members', u.uid), { role: 'owner', nick: this.nick, joinedAt: serverTimestamp() });
    b.set(this._d('users', u.uid, 'clans', ref.id), { name, joinedAt: serverTimestamp() });
    await b.commit();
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
  async listSnapshots(id) {
    const s = await this.F.getDocs(this._c('clans', id, 'snapshots'));
    return s.docs.map(d => d.data());
  }
  saveSnapshot(id, snap) {
    const { setDoc, serverTimestamp } = this.F;
    return setDoc(this._d('clans', id, 'snapshots', snap.date), { ...snap, createdBy: this.uid, updatedAt: serverTimestamp() });
  }
  deleteSnapshot(id, date) { return this.F.deleteDoc(this._d('clans', id, 'snapshots', date)); }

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
  async globalRole() {
    if (this._g) return this._g;
    const { getDoc } = this.F;
    let error = null;
    const safe = p => p.catch(e => { error = e.code || e.message; console.error('globalRole:', e); return null; });
    const [a, v] = await Promise.all([safe(getDoc(this._d('admins', this.uid))), safe(getDoc(this._d('globalViewers', this.uid)))]);
    return (this._g = { admin: !!a?.exists(), viewer: !!v?.exists(), error });
  }
  async listAllClans() {
    const s = await this.F.getDocs(this._c('clans'));
    return s.docs.map(d => ({ id: d.id, name: d.data().name }));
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
