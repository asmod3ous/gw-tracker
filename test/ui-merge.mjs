// Nombre mal leído: (1) fila sin registro anterior cuyo acumulado no cabe en las fichas del periodo → base desde la
// semana 1 automática; (2) unir en Jugadores un jugador repetido con el correcto.
// Preparar test/.tmp-js/ como en review-icon.test.mjs, con un ocr.js stub que devuelva globalThis.__rows.
// Ejecutar: node test/ui-merge.mjs (desde test/).
process.env.LANGSET = 'es';
const { w, doc, sleep, errors } = await import('./ui-harness.mjs');
const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
const db = () => JSON.parse(w.localStorage.getItem('gwt')).clans.c1;
const row = (name, ow, od, ol, dw, dd, dl) => ({ name, rank: 20, off: { w: ow, d: od, l: ol }, def: { w: dw, d: dd, l: dl }, issues: [] });

// --- unir jugadores ---
doc.querySelector('[data-tab=players]').click(); await sleep(200);
const pick = (id, to) => { const s = doc.querySelector(`select[data-k=merge][data-id=${id}]`); s.value = to; s.dispatchEvent(new w.Event('change', { bubbles: true })); };
pick('p0', 'p1'); await sleep(200);
ok('no une dos jugadores que están en el mismo registro', /aparecen juntos en el registro/.test(txt()) && db().players.p0);
pick('p7', 'p4'); await sleep(300); // Theta8 (solo en sem. 4) era Eps5 (solo en sem. 3)
const c = db();
ok('el repetido se borra y su nombre queda como alias', !c.players.p7 && c.players.p4.aliases.includes('Theta8'));
ok('su registro pasa al jugador correcto', !c.snapshots['2026-11-21'].entries.p7 && c.snapshots['2026-11-21'].entries.p4?.name === 'Eps5');
ok('mensaje de unión', /se unió con “Eps5”/.test(txt()));

// --- primera carga: semana por ataques y cambio de nick detectado por números ---
const up = async name => {
  doc.querySelector('[data-tab=upload]').click(); await sleep(200);
  const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: [new w.File(['x'], name, { type: 'image/png' })] };
  doc.querySelector('#drop').dispatchEvent(ev); await sleep(100);
  doc.querySelector('#go').click(); await sleep(500);
};
const setDate = async d => { const i = doc.querySelector('#rDate'); i.value = d; i.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(100); };
const R = () => [...doc.querySelectorAll('input.name')].map(i => i.value);
globalThis.__rows = [row('Alpha1', 45, 0, 0, 11, 20, 40), row('Beta2', 33, 6, 5, 4, 1, 12), row('Gamma3', 26, 7, 11, 3, 4, 15),
  row('Delta4', 38, 3, 2, 6, 4, 6), row('Eps5', 10, 3, 1, 4, 1, 1), row('Eta7', 13, 2, 0, 3, 1, 2), row('Gx99', 30, 5, 1, 7, 3, 10)];
await up('c.png'); await setDate('2026-11-28');
ok('revisión con 7 filas', R().length === 7);
ok('semana según los ataques (43 ÷ 9 → 5), no por fecha', doc.querySelector('#rWeek').value === '5');
const gi = R().indexOf('Gx99');
ok('cambio de nick sugerido por números (Gx99 ≈ Zeta6)', /¿Es Zeta6\? Nombre mal leído o cambio de nick/.test(txt()) && !!doc.querySelector(`[data-assign="${gi}"]`));
doc.querySelector(`[data-assign="${gi}"]`).click(); await sleep(100);
ok('asignado a Zeta6', doc.querySelector(`select[data-i="${gi}"][data-k=playerId]`).value === 'p5');
doc.querySelector('#save').click(); await sleep(600);
ok('Gx99 queda como alias de Zeta6', db().players.p5.aliases.includes('Gx99'));

// --- segunda carga: nuevo con pocos ataques (no hechos por defecto) y nuevo con acumulado de temporada ---
globalThis.__rows = [...globalThis.__rows.filter(r => r.name !== 'Gx99').map(r => ({ ...r, off: { ...r.off, w: r.off.w + 9 } })),
  row('Zeta6', 39, 5, 1, 8, 3, 12), row('Kappa', 38, 4, 3, 1, 1, 1), row('Nuevo9', 3, 0, 0, 0, 0, 0)];
await up('d.png'); await setDate('2026-12-05');
ok('semana 6 por ataques', doc.querySelector('#rWeek').value === '6');
const ki = R().indexOf('Kappa'), ni = R().indexOf('Nuevo9');
ok('Kappa (45 ataques, sin registro anterior): al menos desde la semana 2, sin "más ataques que fichas"', /está al menos desde la semana 2/.test(txt()) && !/Más ataques/.test(txt()));
ok('Nuevo9: desde la semana 6 y sus 6 faltantes cuentan como no hechos', doc.querySelector(`input[data-i="${ni}"][data-k=undone]`).placeholder === '6');
const jb = doc.querySelector(`input[data-i="${ki}"][data-k=joinWeek]`);
jb.value = '1'; jb.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(100);
ok('Kappa marcado desde la semana 1: 9 no hechos', doc.querySelector(`input[data-i="${ki}"][data-k=undone]`).placeholder === '9' && /Desde la semana 1/.test(txt()));
doc.querySelector('#save').click(); await sleep(600);
const all = db().snapshots, newest = all[Object.keys(all).sort().pop()];
const kid = Object.keys(db().players).find(id => db().players[id].name === 'Kappa');
ok('guardado con joinWeek 1, 6 semanas y 9 no hechos', newest.entries[kid]?.joinWeek === 1 && newest.entries[kid].weeks === 6 && newest.entries[kid].undone === 9);

// --- Desde sem. en Jugadores y Recalcular ---
doc.querySelector('[data-tab=players]').click(); await sleep(200);
const jin = doc.querySelector(`input[data-k=join][data-id="${kid}"]`);
ok('Jugadores muestra Desde sem.', jin && jin.value === '1');
jin.value = '4'; jin.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(300);
const e2 = db().snapshots['2026-12-05'].entries[kid];
ok('cambiar Desde sem. rehace semanas y no hechos (3 semanas, 0 no hechos)', e2.joinWeek === 4 && e2.weeks === 3 && e2.undone === 0);
doc.querySelector('[data-tab=weeks]').click(); await sleep(300);
ok('botón Recalcular temporada', !!doc.querySelector('#recalc'));
doc.querySelector('#recalc').click(); await sleep(400);
ok('recalcular termina sin errores', /recalculada|ya cuadra/.test(txt()));
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
process.exit();
