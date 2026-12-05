// Nombres únicos y un clan por usuario, usando FirebaseStore real contra el emulador.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import * as F from 'firebase/firestore';
import { FirebaseStore } from '../js/store.js';
const { doc, setDoc, getDoc } = F;
const env = await initializeTestEnvironment({ projectId: 'gwt-unique', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
await env.withSecurityRulesDisabled(async ctx => {
  const d = ctx.firestore();
  await setDoc(doc(d, 'admins/gus'), { x: 1 });
  // datos antiguos (antes de la restricción): dos "morvack" y un usuario con dos clanes
  await setDoc(doc(d, 'clans/OLD1'), { name: 'Morvack', createdBy: 'vet', createdAt: new Date(1000), settings: {} });
  await setDoc(doc(d, 'clans/OLD1/members/vet'), { role: 'owner', nick: 'Vet', joinedAt: new Date() });
  await setDoc(doc(d, 'clans/OLD2'), { name: 'morvack', createdBy: 'vet', createdAt: new Date(2000), settings: {} });
  await setDoc(doc(d, 'clans/OLD2/members/vet'), { role: 'owner', nick: 'Vet', joinedAt: new Date() });
  await setDoc(doc(d, 'users/vet/clans/OLD2'), { name: 'morvack', joinedAt: new Date() });
});
const mk = uid => { const s = Object.create(FirebaseStore.prototype); s.F = F; s.db = env.authenticatedContext(uid).firestore(); s.auth = { currentUser: { uid } }; s.nick = 'Nick' + uid; return s; };
let fails = 0;
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) fails++; };
const err = async (n, p, re) => { try { await p; ok(n + ' (no falló)', false); } catch (e) { ok(n + ' → ' + e.message, re.test(e.message)); } };
const ana = mk('ana'), bob = mk('bob'), gus = mk('gus'), vet = mk('vet');

const a1 = await ana.createClan('Los Lobos');
ok('ana crea "Los Lobos"', !!a1);
await err('bob NO crea " los  LOBOS "', bob.createClan(' los  LOBOS '.trim()), /Ya existe un clan llamado “Los Lobos”/);
await err('ana NO crea un segundo clan', ana.createClan('Panteras'), /Ya creaste el clan “Los Lobos”/);
const b1 = await bob.createClan('Tigres');
await err('ana NO renombra a "TIGRES"', ana.renameClan(a1, 'TIGRES'), /Ya existe un clan llamado “Tigres”/);
await ana.renameClan(a1, 'Lobos Grises');
ok('ana renombra a "Lobos Grises"', (await getDoc(doc(ana.db, 'clanNames/lobos grises'))).data()?.clanId === a1);
ok('el nombre anterior quedó libre', !(await getDoc(doc(ana.db, 'clanNames/los lobos'))).exists());
await ana.renameClan(a1, 'LOBOS GRISES');
ok('cambio solo de mayúsculas conserva la reserva', (await getDoc(doc(ana.db, 'clanNames/lobos grises'))).data()?.clanId === a1);
const g1 = await gus.createClan('Admin 1'), g2 = await gus.createClan('Admin 2');
ok('super admin crea varios clanes', g1 && g2);
await err('super admin tampoco repite nombre', gus.createClan('tigres'), /Ya existe/);
await bob.deleteClan(b1);
ok('al borrar se libera el nombre', !(await getDoc(doc(ana.db, 'clanNames/tigres'))).exists());
const b2 = await bob.createClan('Tigres');
ok('bob puede crear de nuevo tras borrar su clan', !!b2);
// migración de datos antiguos
const r = await gus.adminReserveClanNames();
ok(`migración reserva nombres (${r.names}) y cupos (${r.owners})`, r.names >= 1 && r.owners >= 1);
ok('migración informa el duplicado "morvack"', r.duplicates.length === 1 && r.duplicates[0].id === 'OLD2' && r.duplicates[0].holderId === 'OLD1');
ok('migración: gana el más antiguo', (await getDoc(doc(gus.db, 'clanNames/morvack'))).data()?.clanId === 'OLD1');
const r2 = await gus.adminReserveClanNames();
ok('migración se puede repetir sin cambios', r2.names === 0 && r2.owners === 0);
await err('vet (ya tenía clanes) NO crea otro', vet.createClan('Nuevo'), /Ya creaste/);
await err('el duplicado NO se renombra a "MORVACK"', vet.renameClan('OLD2', 'MORVACK'), /Ya existe/);
await vet.updateClanSettings('OLD2', { openJoin: true });
ok('el duplicado sigue funcionando (ajustes)', true);
// fusión: el duplicado se borra y el nombre del destino sigue reservado
await gus.mergeClans('OLD2', 'OLD1');
ok('tras fusionar, "morvack" sigue siendo de OLD1', (await getDoc(doc(gus.db, 'clanNames/morvack'))).data()?.clanId === 'OLD1');
await gus.deleteClan('OLD1');
ok('admin borra OLD1: nombre y cupo liberados', !(await getDoc(doc(gus.db, 'clanNames/morvack'))).exists() && !(await getDoc(doc(gus.db, 'clanOwners/vet'))).exists());
ok('vet puede crear un clan otra vez', !!(await vet.createClan('Morvack')));
console.log(fails ? `\n${fails} fallan` : '\ntodo ok');
await env.cleanup(); process.exit(fails ? 1 : 0);
