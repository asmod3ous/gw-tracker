// Validación de datos del OCR: nombres (parecidos cortos, ambiguos, dos lecturas al mismo jugador),
// semana perdida (correlativo por fecha) y corrección del N° de semana en un registro guardado.
// Unitarias: node test/validation.test.mjs unit (no necesita jsdom).
// Interfaz: preparar test/.tmp-js/ como en review-icon.test.mjs, con un ocr.js stub cuyo readScreenshot devuelva
// Alpha1 45/0/0 11/20/40, Beta2 33/6/5 4/1/12, Gamma3 26/7/11 3/4/15, Detla4 ... (ver ROWS abajo).
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
const base = process.argv[2] === 'unit' ? '../js/' : './.tmp-js/';
const { matchPlayer } = await import(base + 'match.js');
const { nextWeekNo, weeksBetween, reweekSnapshot, sameStatsGroups, weekTable } = await import(base + 'stats.js');

// --- nombres ---
const P = [{ id: 'a', name: 'Igna' }, { id: 'b', name: 'Ivich' }, { id: 'c', name: 'Veral8' }, { id: 'd', name: 'Clow21' }, { id: 'e', name: 'Clow12' }];
ok('nombre corto con una letra distinta ya no se empareja (Igno ≠ Igna, 75%)', matchPlayer('Igno', P).player === null);
ok('lgna sigue emparejando con Igna (confusión l/I)', matchPlayer('lgna', P).player?.id === 'a');
ok('Vera18 ~ Veral8 (normalizado)', matchPlayer('Vera18', P).player?.id === 'c' && !matchPlayer('Vera18', P).exact);
ok('Clow2l empareja con Clow21 sin ambigüedad', matchPlayer('Clow2l', P).player?.id === 'd' && !matchPlayer('Clow2l', P).ambiguous);
const amb2 = matchPlayer('Clow1', P);
ok('Clow1 queda marcado como ambiguo', !!amb2.ambiguous && !amb2.exact);

// --- semanas ---
ok('weeksBetween 2 semanas', weeksBetween('2026-11-28', '2026-12-12') === 2);
ok('nextWeekNo salta la semana perdida', nextWeekNo({ date: '2026-11-28', weekNo: 6 }, '2026-12-12') === 8);
ok('nextWeekNo +1 normal', nextWeekNo({ date: '2026-12-05', weekNo: 7 }, '2026-12-12') === 8);
const mk = (ow, od, ol, extra = {}) => ({ name: 'x', ow, od, ol, dw: 0, dd: 0, dl: 0, ...extra });
const prev = { date: '2026-11-28', season: 'T', weekNo: 6, possibleAttacks: 54, entries: { a: mk(40, 5, 5), b: mk(30, 0, 0) } };
const snap = { date: '2026-12-12', season: 'T', weekNo: 7, possibleAttacks: 9, entries: { a: mk(52, 6, 6, { weeks: 1, undone: 0 }), b: mk(34, 0, 0, { weeks: 1, undone: 5 }), n: mk(3, 0, 0, { weeks: 1, undone: 0 }) } };
const fixed = reweekSnapshot(snap, prev, 8, 9);
ok('reweek: posibles 18', fixed.possibleAttacks === 18 && fixed.weekNo === 8);
ok('reweek: a 2 semanas y 4 no hechos (18 − 14)', fixed.entries.a.weeks === 2 && fixed.entries.a.undone === 4);
ok('reweek: b 2 semanas y 14 no hechos', fixed.entries.b.weeks === 2 && fixed.entries.b.undone === 14);
ok('reweek: nuevo conserva 1 semana y 0 no hechos', fixed.entries.n.weeks === 1 && fixed.entries.n.undone === 0);
const manual = reweekSnapshot({ ...snap, entries: { a: mk(52, 6, 6, { weeks: 1, undone: 1 }) } }, prev, 8, 9);
ok('reweek: no hechos editado a mano se respeta', manual.entries.a.undone === 1);
const wt = weekTable([prev, fixed], fixed, {}, 9).find(r => r.pid === 'a');
ok('semana corregida: participación 14/18', Math.abs(wt.participation - 14 / 18) < 1e-9);

// --- números repetidos ---
const items = [{ name: 'A', ow: 20, od: 3, ol: 1, dw: 2, dd: 1, dl: 5 }, { name: 'B', ow: 20, od: 3, ol: 1, dw: 2, dd: 1, dl: 5 }, { name: 'C', ow: 2, od: 1, ol: 0, dw: 0, dd: 0, dl: 0 }, { name: 'D', ow: 2, od: 1, ol: 0, dw: 0, dd: 0, dl: 0 }];
const g = sameStatsGroups(items);
ok('detecta filas con los mismos números (y no las de pocos ataques)', g.length === 1 && g[0].map(x => x.name).join() === 'A,B');

// --- base rehecha (registro anterior mal leído, sin borrarlo) ---
const { seasonTable } = await import(base + 'stats.js');
const bad = { date: '2026-12-12', season: 'T', weekNo: 6, possibleAttacks: 54, entries: { r: mk(3, 0, 0, { weeks: 1, undone: 0 }), j: mk(36, 15, 3, { weeks: 6, undone: 0 }) } };
const good = { date: '2026-12-19', season: 'T', weekNo: 7, possibleAttacks: 9, entries: { r: mk(55, 3, 1, { weeks: 7, undone: 4, rebase: true }), j: mk(42, 17, 4, { weeks: 1, undone: 0 }) } };
const st = seasonTable([bad, good], 'T', {}, 9).find(x => x.pid === 'r');
ok('rebase: temporada usa 7 semanas y 4 no hechos (no suma el dato malo)', st.weeks === 7 && st.undone === 4 && st.atk === 59 && st.possible === 63);
const wr = weekTable([bad, good], good, {}, 9).find(x => x.pid === 'r');
ok('rebase: la semana no resta el dato malo y se marca', wr.ow === 55 && wr.flags.includes('rebase') && !wr.flags.includes('baja'));
ok('rebase: reweek cuenta desde la semana 1', reweekSnapshot(good, bad, 8, 9).entries.r.weeks === 8 && reweekSnapshot(good, bad, 8, 9).entries.r.undone === 13);

// --- sin registro anterior con acumulado de temporada (nombre mal leído antes) ---
const nb = { date: '2026-12-19', season: 'T', weekNo: 7, possibleAttacks: 9, entries: { z: mk(50, 6, 7, { weeks: 7, undone: 0, rebase: true }) } };
const wz = weekTable([bad, nb], nb, {}, 9).find(x => x.pid === 'z');
ok('sin registro anterior + rebase: se marca Base corregida y no Nuevo', wz.flags.includes('rebase') && !wz.flags.includes('nuevo'));

// --- unir jugadores (nombre mal leído creó un repetido) ---
const { mergePlayerSnapshots } = await import(base + 'stats.js');
const s5 = { date: '2026-11-28', season: 'T', weekNo: 5, possibleAttacks: 45, entries: { v: mk(30, 5, 5, { weeks: 5, undone: 5 }) } };
const s6 = { date: '2026-12-05', season: 'T', weekNo: 6, possibleAttacks: 9, entries: { x: mk(38, 5, 6, { weeks: 6, undone: 0 }) } }; // "Veral8" leído mal, quedó como nuevo
const s7 = { date: '2026-12-12', season: 'T', weekNo: 7, possibleAttacks: 9, entries: { v: mk(45, 6, 7, { weeks: 7, undone: 0, rebase: true }) } }; // vuelve bien leído, base por no tener registro anterior
const m = mergePlayerSnapshots([s5, s6, s7], 'x', 'v', 'Vera18', 9);
const m6 = m.changed.find(s => s.date === '2026-12-05'), m7 = m.changed.find(s => s.date === '2026-12-12');
ok('merge: el registro del repetido pasa al jugador correcto', m6 && !m6.entries.x && m6.entries.v.name === 'Vera18');
ok('merge: el periodo del repetido cuenta 1 semana y sus no hechos (9 − 9 = 0)', m6.entries.v.weeks === 1 && m6.entries.v.undone === 0);
ok('merge: la base automática siguiente se quita y cuenta su periodo (9 − 9 = 0)', m7 && !m7.entries.v.rebase && m7.entries.v.weeks === 1 && m7.entries.v.undone === 0);
const stm = seasonTable([s5, m6, m7], 'T', {}, 9).find(x => x.pid === 'v');
ok('merge: temporada de 7 semanas con 58 ataques y 5 no hechos', stm.weeks === 7 && stm.atk === 58 && stm.undone === 5);
ok('merge: no une si aparecen juntos en un registro', mergePlayerSnapshots([s5, { ...s6, entries: { ...s6.entries, v: mk(31, 5, 5) } }], 'x', 'v', 'V', 9).conflicts.join() === '2026-12-05');

// --- recalcular temporada: semana de la base mal adivinada inventaba 18 no hechos ---
const { recalcSeason, topAttacks, suggestWeekNo, defaultJoinWeek } = await import(base + 'stats.js');
const b0 = { date: '2026-11-28', season: 'T', weekNo: 6, possibleAttacks: 54, entries: { a: mk(36, 0, 0, { weeks: 6, undone: 18 }), c: mk(30, 6, 0, { weeks: 6, undone: 18 }), m: mk(20, 0, 0, { weeks: 6, undone: 5, undoneManual: true }) } };
const b1 = { date: '2026-12-19', season: 'T', weekNo: 7, possibleAttacks: 9, entries: { a: mk(63, 0, 0, { weeks: 1, undone: 0 }), c: mk(57, 6, 0, { weeks: 1, undone: 0 }), z: mk(32, 4, 0, { weeks: 1, undone: 0 }) } };
ok('antes: 18 no hechos inventados', seasonTable([b0, b1], 'T', {}, 9).find(x => x.pid === 'a').undone === 18);
const rc = recalcSeason([b0, b1], 'T', 9);
const r0 = rc.find(x => x.date === '2026-11-28'), r1 = rc.find(x => x.date === '2026-12-19') || b1;
ok('recalc: la base pasa a la semana 4 (36 ÷ 9)', r0.weekNo === 4 && r0.entries.a.weeks === 4 && r0.entries.a.undone === 0);
ok('recalc: respeta no hechos editados a mano', r0.entries.m.undone === 5);
const sa = seasonTable([r0, r1], 'T', {}, 9);
ok('recalc: 63 ataques en 7 semanas = 0 no hechos', sa.find(x => x.pid === 'a').undone === 0 && sa.find(x => x.pid === 'a').weeks === 7);
ok('recalc: nuevo con 36 ataques cuenta 4 semanas y 0 no hechos', r1.entries.z.weeks === 4 && r1.entries.z.undone === 0);
ok('topAttacks ignora una sola fila inflada', topAttacks([113, 63, 63, 40]) === 63);
ok('semana por ataques aunque se salten cargas', suggestWeekNo({ date: '2026-11-28', weekNo: 4 }, '2026-12-19', 7) === 7 && suggestWeekNo({ date: '2026-11-28', weekNo: 4 }, '2026-12-19', 4) === 7);
ok('entrada por defecto: inicio del periodo (faltantes = no hechos)', defaultJoinWeek(3, 7, 4, 9).week === 5 && !defaultJoinWeek(3, 7, 4, 9).forced && defaultJoinWeek(3, 7, 4, 9).byAttacks === 7);
ok('entrada forzada por ataques que no caben', defaultJoinWeek(63, 7, 4, 9).week === 1 && defaultJoinWeek(63, 7, 4, 9).forced);

if (process.argv[2] === 'unit') process.exit();

// --- interfaz ---
process.env.LANGSET = 'es';
const { w, doc, sleep, errors } = await import('./ui-harness.mjs');
const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: [new w.File(['x'], 'c.png', { type: 'image/png' })] };
doc.querySelector('#drop').dispatchEvent(ev); await sleep(100);
doc.querySelector('#go').click(); await sleep(500);
const names = [...doc.querySelectorAll('input.name')].map(i => i.value);
const sel = [...doc.querySelectorAll('select[data-k=playerId]')].map(s => s.value);
ok('dos lecturas con números distintos no se funden en un jugador', names.length === 4);
ok('la segunda lectura queda sin asignar y avisada', sel.filter(v => v === 'p1').length === 1 && /ya está en otra fila con otros números/.test(txt()));
ok('sugiere el jugador que falta (Thetta → Theta8)', /¿Es Theta8\?/.test(txt()));
doc.querySelector('#rDate').value = '2026-12-05'; doc.querySelector('#rDate').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(100);
ok('semana calculada por fecha (21-nov sem 4 → 05-dic sem 6)', doc.querySelector('#rWeek').value === '6' && /Esta carga cubre 2 semanas/.test(txt()));
doc.querySelector('#cancel').click(); await sleep(100);
doc.querySelector('[data-tab=weeks]').click(); await sleep(200);
const wk = doc.querySelector('#wkNo');
ok('N° de semana editable en Semanas', !!wk && wk.value === '4');
wk.value = '5'; wk.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(300);
const s2 = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots['2026-11-21'];
ok('registro re-numerado: semana 5, posibles 18', s2.weekNo === 5 && s2.possibleAttacks === 18 && s2.entries.p0.weeks === 2);
wk.value = '3'; doc.querySelector('#wkNo').value = '3'; doc.querySelector('#wkNo').dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(200);
ok('no deja poner una semana igual o menor a la anterior', /La semana debe estar entre 4 y/.test(txt()));
// segunda carga: Zeta6 no cuadra con el registro anterior (24 → 63 ataques) -> usar esta carga como su base
globalThis.__extraRow = true;
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev2 = new w.Event('drop', { bubbles: true }); ev2.dataTransfer = { files: [new w.File(['x'], 'd.png', { type: 'image/png' })] };
doc.querySelector('#drop').dispatchEvent(ev2); await sleep(100);
doc.querySelector('#go').click(); await sleep(500);
ok('avisa que Zeta6 no cuadra y ofrece usarla como base', /no cuadran con el registro anterior \(Zeta6\)/.test(txt()) && !!doc.querySelector('#rebaseAll'));
doc.querySelector('#rebaseAll').click(); await sleep(100);
ok('tras marcarla ya no hay "más ataques que fichas"', !/Más ataques/.test(txt()) && /esta carga es su nueva base/.test(txt()));
doc.querySelector('#save').click(); await sleep(600);
const all = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots;
const newest = all[Object.keys(all).sort().pop()];
ok('guardado con rebase y el registro anterior intacto', newest.entries.p5?.rebase === true && all['2026-11-21'].entries.p5.ow === 24);
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
process.exit();
