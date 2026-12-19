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

// --- base automática: Zeta6 falta en el registro anterior pero su acumulado es de la temporada ---
globalThis.__rows = [row('Alpha1', 45, 0, 0, 11, 20, 40), row('Beta2', 33, 6, 5, 4, 1, 12), row('Gamma3', 26, 7, 11, 3, 4, 15),
  row('Delta4', 38, 3, 2, 6, 4, 6), row('Eps5', 10, 3, 1, 4, 1, 1), row('Eta7', 13, 2, 0, 3, 1, 2)];
// Delta4 de 35 a 43 ataques; Eps5 (antes Theta8: 6) a 14; Zeta6 no está
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: [new w.File(['x'], 'c.png', { type: 'image/png' })] };
doc.querySelector('#drop').dispatchEvent(ev); await sleep(100);
doc.querySelector('#go').click(); await sleep(500);
const R = () => [...doc.querySelectorAll('input.name')].map(i => i.value);
ok('revisión con 6 filas', R().length === 6);
const setDate = async d => { const i = doc.querySelector('#rDate'); i.value = d; i.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(100); };
await setDate('2026-11-28');
// la segunda carga sí incluye a Zeta6 con todo su acumulado (45) estando ausente en la semana 5
doc.querySelector('#save').click(); await sleep(600);
globalThis.__rows = [...globalThis.__rows.map(r => ({ ...r, off: { ...r.off, w: r.off.w + 9 } })), row('Zeta6', 36, 6, 3, 8, 3, 12)];
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev2 = new w.Event('drop', { bubbles: true }); ev2.dataTransfer = { files: [new w.File(['x'], 'd.png', { type: 'image/png' })] };
doc.querySelector('#drop').dispatchEvent(ev2); await sleep(100);
doc.querySelector('#go').click(); await sleep(500);
await setDate('2026-12-05');
const zi = R().indexOf('Zeta6');
ok('Zeta6 sin registro anterior y 45 ataques: base desde la semana 1, sin "más ataques que fichas"', zi >= 0 && !/Más ataques/.test(txt()) && /sus 45 ataques no caben en las 9 fichas del periodo/.test(txt()));
const btn = doc.querySelector(`[data-rebase="${zi}"]`);
ok('se puede deshacer', btn && /Deshacer: contar solo este periodo/.test(btn.textContent));
btn.click(); await sleep(100);
ok('deshecho vuelve a avisar más ataques que fichas', /Más ataques \(45\) que fichas \(9\)/.test(txt()));
doc.querySelector(`[data-rebase="${zi}"]`).click(); await sleep(100);
doc.querySelector('#save').click(); await sleep(600);
const all = db().snapshots, newest = all[Object.keys(all).sort().pop()];
ok('guardado con rebase, 6 semanas y 9 no hechos', newest.entries.p5?.rebase === true && newest.entries.p5.weeks === 6 && newest.entries.p5.undone === 9);
doc.querySelector('[data-tab=weeks]').click(); await sleep(300);
ok('en Semanas aparece como Base corregida', /Base corregida/.test(txt()));
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
process.exit();
