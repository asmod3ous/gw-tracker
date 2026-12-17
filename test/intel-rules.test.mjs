// Reglas de "Info enemiga". Igual que rules.test.mjs:
// npx firebase emulators:exec --only firestore --project gwt-test "node test/intel-rules.test.mjs"
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, getDoc, setDoc, getDocs, collection, writeBatch, updateDoc, deleteDoc } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'gwt-test', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
let pass = 0, fail = 0;
const t = async (name, p) => { try { await p; pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '->', String(e.message).split('\n')[0]); } };
await env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  await setDoc(doc(d, 'clans/A'), { name: 'Clan A', createdBy: 'own', settings: {} });
  for (const [u, role] of [['own', 'owner'], ['ed', 'editor'], ['vw', 'viewer'], ['pen', 'pending']]) await setDoc(doc(d, 'clans/A/members', u), { role, nick: u, joinedAt: new Date() });
});
const as = uid => env.authenticatedContext(uid).firestore();
const own = as('own'), ed = as('ed'), vw = as('vw'), pen = as('pen'), out = as('out');
const gw = (by, extra = {}) => ({ enemy: 'Rivales', number: 7, createdBy: by, createdAt: new Date(), ...extra });
const zone = by => ({ image: 'data:image/jpeg;base64,AAAA', towers: [{ id: 't1', name: 'Igna', x: .2, y: .3 }], updatedBy: by, updatedAt: new Date() });
const rep = by => ({ zone: '3', towerId: 't1', name: 'Igna', read: ['Foo', 'Igna'], notes: '', createdBy: by, nick: by, createdAt: new Date() });
const addRep = (db, id, by) => { const b = writeBatch(db); b.set(doc(db, 'clans/A/gwars/G/reports', id), rep(by)); b.set(doc(db, 'clans/A/gwars/G/reportImages', id), { image: 'data:image/jpeg;base64,AAAA', createdBy: by }); return b.commit(); };

await t('editor crea GW', assertSucceeds(setDoc(doc(ed, 'clans/A/gwars/G'), gw('ed'))));
await t('lector NO crea GW', assertFails(setDoc(doc(vw, 'clans/A/gwars/G2'), gw('vw'))));
await t('GW con campo extra NO', assertFails(setDoc(doc(ed, 'clans/A/gwars/G3'), gw('ed', { x: 1 }))));
await t('GW número inválido NO', assertFails(setDoc(doc(ed, 'clans/A/gwars/G3'), gw('ed', { number: 0 }))));
await t('editor renombra GW', assertSucceeds(updateDoc(doc(ed, 'clans/A/gwars/G'), { enemy: 'Otros', number: 8 })));
await t('lector lee GW', assertSucceeds(getDocs(collection(vw, 'clans/A/gwars'))));
await t('pendiente NO lee GW', assertFails(getDocs(collection(pen, 'clans/A/gwars'))));
await t('ajeno NO lee GW', assertFails(getDoc(doc(out, 'clans/A/gwars/G'))));
await t('editor sube mapa zona 3', assertSucceeds(setDoc(doc(ed, 'clans/A/gwars/G/zones/3'), zone('ed'))));
await t('zona 4 NO', assertFails(setDoc(doc(ed, 'clans/A/gwars/G/zones/4'), zone('ed'))));
await t('lector NO sube mapa', assertFails(setDoc(doc(vw, 'clans/A/gwars/G/zones/1'), zone('vw'))));
await t('imagen de mapa > 900k NO', assertFails(setDoc(doc(ed, 'clans/A/gwars/G/zones/1'), { ...zone('ed'), image: 'x'.repeat(900001) })));
await t('lector sube duelo', assertSucceeds(addRep(vw, 'R1', 'vw')));
await t('pendiente NO sube duelo', assertFails(addRep(pen, 'R2', 'pen')));
await t('duelo a nombre de otro NO', assertFails(addRep(vw, 'R3', 'ed')));
await t('lector mueve su duelo', assertSucceeds(updateDoc(doc(vw, 'clans/A/gwars/G/reports/R1'), { zone: '1', towerId: 't9', name: 'X', notes: 'ok' })));
await t('lector NO cambia autor', assertFails(updateDoc(doc(vw, 'clans/A/gwars/G/reports/R1'), { createdBy: 'ed' })));
await assertSucceeds(addRep(ed, 'R4', 'ed'));
await t('lector NO mueve duelo ajeno', assertFails(updateDoc(doc(vw, 'clans/A/gwars/G/reports/R4'), { notes: 'x' })));
await t('lector NO borra duelo ajeno', assertFails(deleteDoc(doc(vw, 'clans/A/gwars/G/reports/R4'))));
await t('lector lee imagen de duelo', assertSucceeds(getDoc(doc(vw, 'clans/A/gwars/G/reportImages/R4'))));
await t('lector borra su duelo (y su imagen)', assertSucceeds((() => { const b = writeBatch(vw); b.delete(doc(vw, 'clans/A/gwars/G/reportImages/R1')); b.delete(doc(vw, 'clans/A/gwars/G/reports/R1')); return b.commit(); })()));
await t('editor borra duelo ajeno', assertSucceeds(deleteDoc(doc(ed, 'clans/A/gwars/G/reports/R4'))));
await t('editor NO borra GW', assertFails(deleteDoc(doc(ed, 'clans/A/gwars/G'))));
await t('dueño borra mapa y GW', assertSucceeds(deleteDoc(doc(own, 'clans/A/gwars/G/zones/3')).then(() => deleteDoc(doc(own, 'clans/A/gwars/G')))));
console.log(`\n${pass} ok, ${fail} FAIL`);
await env.cleanup();
process.exit(fail ? 1 : 0);
