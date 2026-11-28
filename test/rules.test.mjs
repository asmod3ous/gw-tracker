import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, getDoc, setDoc, getDocs, collection, writeBatch, updateDoc, deleteDoc } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'gwt-test', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
let pass = 0, fail = 0;
const t = async (name, p) => { try { await p; pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '->', String(e.message).split('\n')[0]); } };
const snap = (date) => ({ date, season: 'T1', weekNo: 4, possibleAttacks: 36, entries: { p1: { name: 'A', rank: 20, ow: 1, od: 0, ol: 0, dw: 0, dd: 0, dl: 0 } }, createdBy: 'ana', updatedAt: new Date() });

await env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  await setDoc(doc(d, 'admins/gus'), { x: 1 });
  await setDoc(doc(d, 'globalViewers/vic'), { email: 'v@x', displayName: 'V', addedBy: 'gus', addedAt: new Date() });
  for (const [c, owner] of [['A', 'ana'], ['B', 'bob']]) {
    await setDoc(doc(d, 'clans', c), { name: 'Clan ' + c, createdBy: owner, settings: {} });
    await setDoc(doc(d, 'clans', c, 'members', owner), { role: 'owner', displayName: '', email: '', joinedAt: new Date() });
    await setDoc(doc(d, 'clans', c, 'players', 'p1'), { name: 'P', aliases: [], active: true });
    await setDoc(doc(d, 'clans', c, 'snapshots', '2026-11-28'), snap('2026-11-28'));
    await setDoc(doc(d, 'publicClans', c), { name: 'Clan ' + c, season: 'T1', lastDate: '2026-11-28', playerCount: 1, ranking: [], updatedAt: new Date() });
  }
});
const as = uid => env.authenticatedContext(uid).firestore();
const anon = env.unauthenticatedContext().firestore();
const ana = as('ana'), gus = as('gus'), vic = as('vic'), eve = as('eve');

await t('owner lee snapshots de su clan', assertSucceeds(getDocs(collection(ana, 'clans/A/snapshots'))));
await t('owner NO lee snapshots de otro clan', assertFails(getDocs(collection(ana, 'clans/B/snapshots'))));
await t('owner NO lee players de otro clan', assertFails(getDocs(collection(ana, 'clans/B/players'))));
await t('owner NO lista clanes', assertFails(getDocs(collection(ana, 'clans'))));
await t('sin login NO lee clan', assertFails(getDoc(doc(anon, 'clans/A'))));
await t('sin login NO lee snapshots', assertFails(getDocs(collection(anon, 'clans/A/snapshots'))));
await t('publico: sin login lee publicClans', assertSucceeds(getDoc(doc(anon, 'publicClans/A'))));
await t('publico: sin login lista publicClans', assertSucceeds(getDocs(collection(anon, 'publicClans'))));
await t('publico: sin login NO escribe', assertFails(setDoc(doc(anon, 'publicClans/A'), { name: 'x', season: 's', lastDate: '', playerCount: 1, ranking: [], updatedAt: new Date() })));
await t('publico: editor de OTRO clan NO escribe', assertFails(setDoc(doc(ana, 'publicClans/B'), { name: 'x', season: 's', lastDate: '', playerCount: 1, ranking: [], updatedAt: new Date() })));
await t('publico: owner escribe el suyo', assertSucceeds(setDoc(doc(ana, 'publicClans/A'), { name: 'Clan A', season: 's', lastDate: '', playerCount: 1, ranking: [], updatedAt: new Date() })));
await t('admin lista todos los clanes', assertSucceeds(getDocs(collection(gus, 'clans'))));
await t('admin lee snapshots de cualquier clan', assertSucceeds(getDocs(collection(gus, 'clans/B/snapshots'))));
await t('admin lee miembros de cualquier clan', assertSucceeds(getDocs(collection(gus, 'clans/B/members'))));
await t('admin NO escribe snapshots ajenos', assertFails(setDoc(doc(gus, 'clans/B/snapshots/2026-12-05'), { ...snap('2026-12-05'), createdBy: 'gus' })));
await t('lector global lista clanes', assertSucceeds(getDocs(collection(vic, 'clans'))));
await t('lector global lee snapshots ajenos', assertSucceeds(getDocs(collection(vic, 'clans/A/snapshots'))));
await t('lector global NO escribe', assertFails(setDoc(doc(vic, 'clans/A/snapshots/2026-12-05'), { ...snap('2026-12-05'), createdBy: 'vic' })));
await t('lector global NO se agrega a si mismo', assertFails(setDoc(doc(vic, 'globalViewers/vic2'), { email: '', displayName: '', addedBy: 'vic', addedAt: new Date() })));
await t('usuario normal NO se hace globalViewer', assertFails(setDoc(doc(eve, 'globalViewers/eve'), { email: '', displayName: '', addedBy: 'eve', addedAt: new Date() })));
await t('usuario normal NO se hace admin', assertFails(setDoc(doc(eve, 'admins/eve'), { x: 1 })));
await t('admin NO crea admins desde cliente', assertFails(setDoc(doc(gus, 'admins/otro'), { x: 1 })));
await t('admin otorga lectura global', assertSucceeds(setDoc(doc(gus, 'globalViewers/eve'), { email: 'e@x', displayName: 'E', addedBy: 'gus', addedAt: new Date() })));
await t('eve ahora lee todos los clanes', assertSucceeds(getDocs(collection(eve, 'clans'))));
await t('admin revoca lectura global', assertSucceeds(deleteDoc(doc(gus, 'globalViewers/eve'))));
await t('eve ya NO lee', assertFails(getDocs(collection(eve, 'clans'))));
await t('lector global NO lista globalViewers', assertFails(getDocs(collection(vic, 'globalViewers'))));
await t('admin lista globalViewers', assertSucceeds(getDocs(collection(gus, 'globalViewers'))));
await t('usuario lee su propio admins doc (no existe) ok', assertSucceeds(getDoc(doc(eve, 'admins/eve'))));
await t('usuario NO lee admins de otro', assertFails(getDoc(doc(eve, 'admins/gus'))));
await t('usuario escribe su perfil', assertSucceeds(setDoc(doc(eve, 'users/eve'), { email: 'e@x', displayName: 'E', lastLogin: new Date() })));
await t('usuario NO escribe perfil ajeno', assertFails(setDoc(doc(eve, 'users/ana'), { email: 'e@x', displayName: 'E', lastLogin: new Date() })));
await t('usuario NO lee perfil ajeno', assertFails(getDoc(doc(eve, 'users/ana'))));
await t('admin lee perfiles', assertSucceeds(getDocs(collection(gus, 'users'))));
await t('crear clan propio (batch owner)', assertSucceeds((async () => {
  const b = writeBatch(eve); const ref = doc(eve, 'clans/C');
  b.set(ref, { name: 'C', createdBy: 'eve', createdAt: new Date(), settings: {} });
  b.set(doc(eve, 'clans/C/members/eve'), { role: 'owner', displayName: '', email: '', joinedAt: new Date() }); await b.commit(); })()));
await t('NO crear clan con otro como creador', assertFails((async () => {
  const b = writeBatch(eve);
  b.set(doc(eve, 'clans/D'), { name: 'D', createdBy: 'ana', createdAt: new Date(), settings: {} });
  b.set(doc(eve, 'clans/D/members/eve'), { role: 'owner', displayName: '', email: '', joinedAt: new Date() }); await b.commit(); })()));
await t('pedir unirse como pending', assertSucceeds(setDoc(doc(eve, 'clans/A/members/eve'), { role: 'pending', displayName: '', email: '', joinedAt: new Date() })));
await t('pending NO lee snapshots', assertFails(getDocs(collection(eve, 'clans/A/snapshots'))));
await t('NO auto-promoverse a editor', assertFails(updateDoc(doc(eve, 'clans/A/members/eve'), { role: 'editor' })));
await t('owner acepta como viewer', assertSucceeds(updateDoc(doc(ana, 'clans/A/members/eve'), { role: 'viewer' })));
await t('viewer lee su clan', assertSucceeds(getDocs(collection(eve, 'clans/A/snapshots'))));
await t('viewer NO escribe', assertFails(setDoc(doc(eve, 'clans/A/snapshots/2026-12-05'), { ...snap('2026-12-05'), createdBy: 'eve' })));
await t('snapshot sin weekNo es rechazado', assertFails(setDoc(doc(ana, 'clans/A/snapshots/2026-12-12'), (({ weekNo, ...r }) => r)(snap('2026-12-12')))));
await t('snapshot con weekNo 0 es rechazado', assertFails(setDoc(doc(ana, 'clans/A/snapshots/2026-12-12'), { ...snap('2026-12-12'), weekNo: 0 })));
await t('owner guarda snapshot', assertSucceeds(setDoc(doc(ana, 'clans/A/snapshots/2026-12-05'), snap('2026-12-05'))));
console.log(`\n${pass} ok, ${fail} fallan`);
await env.cleanup(); process.exit(fail ? 1 : 0);
