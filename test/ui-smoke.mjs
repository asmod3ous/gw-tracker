import { w, doc, sleep, errors } from './harness.mjs';
const txt = () => doc.body.textContent.replace(/\s+/g,' ');
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
ok('arranca en Temporada (dashboard)', doc.querySelector('#tabs .active').dataset.tab === 'season' && /(MVP de la temporada|Season MVP)/.test(txt()));
ok('pestañas en orden, Cargar capturas última', [...doc.querySelectorAll('#tabs button')].map(b=>b.dataset.tab).join() === 'season,weeks,players,clan,intel,community,admin,upload');
ok('Temporada: botón Exportar como imagen y tarjeta para compartir', !!doc.querySelector('#tableImg') && !!doc.querySelector('#kpiDl'));
ok('Tesseract no cargado al inicio', ![...doc.scripts].some(s => /tesseract/i.test(s.src)) && !w.Tesseract);
// cambiar a inglés
const sel = doc.querySelector('#lang'); sel.value = 'en'; sel.dispatchEvent(new w.Event('change')); await sleep(200);
ok('inglés: pestañas', /Season.*Weeks.*Players.*Clan.*Upload screenshots/.test(doc.querySelector('#tabs').textContent.replace(/\s+/g,' ')));
ok('inglés: dashboard', /Season MVP/.test(txt()) && /Best attack/.test(txt()) && /Best defense/.test(txt()));
ok('inglés: sin "MVP de la temporada"', !/MVP de la temporada/.test(txt()));
ok('inglés: decimales con punto', /\d+\.\d%/.test(txt()));
doc.querySelector('[data-tab=weeks]').click(); await sleep(200);
ok('inglés: semanas', /Difference against/.test(txt()) && /Undone/.test(txt()));
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
ok('inglés: subir', /Read screenshots/.test(txt()) && !/Leer capturas/.test(txt()));
ok('Tesseract sigue sin cargarse al abrir la pestaña', !w.Tesseract && ![...doc.scripts].some(s => /tesseract/i.test(s.src)));
// volver a español
sel.value = 'es'; sel.dispatchEvent(new w.Event('change')); await sleep(200);
ok('español restaurado', /Cargar capturas/.test(doc.querySelector('#tabs').textContent) && /Leer capturas/.test(txt()) && !/Read screenshots/.test(txt()));
doc.querySelector('[data-tab=season]').click(); await sleep(200);
ok('español: dashboard', /MVP de la temporada/.test(txt()) && /\d+,\d%/.test(txt()));
// editar undone en Semanas
doc.querySelector('[data-tab=weeks]').click(); await sleep(200);
const inp = doc.querySelector('input[data-upid]'); const before = inp.value;
inp.value = '5'; inp.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(300);
ok('editar no hechos persiste', JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots['2026-11-21'].entries[inp.dataset.upid].undone === 5);
// renombrar temporada
doc.querySelector('[data-tab=season]').click(); await sleep(200);
doc.querySelector('#renSeason').click(); doc.querySelector('#renInput').value = 'Season 2026-4';
doc.querySelector('#renOk').click(); await sleep(400);
const snaps = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots;
ok('renombrar temporada en todos los registros', Object.values(snaps).every(s => s.season === 'Season 2026-4'));
ok('nombre nuevo visible', /Season 2026-4/.test(txt()));
console.log('errores:', errors);
process.exit(0);
