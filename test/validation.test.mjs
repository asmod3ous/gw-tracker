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
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
process.exit();
