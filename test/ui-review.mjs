import { w, doc, sleep, errors } from './ui-harness.mjs';
const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const drop = doc.querySelector('#drop');
const file = new w.File(['x'], 'cap1.png', { type: 'image/png' });
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: [file] }; drop.dispatchEvent(ev); await sleep(100);
ok('archivo agregado', !doc.querySelector('#go').disabled);
doc.querySelector('#go').click(); await sleep(500);
ok('pantalla de revisión', /Revisar antes de guardar|Review before saving/.test(txt()));
ok('aviso de filas mal leídas + botón de diagnóstico', !!doc.querySelector('#diagBtn'));
ok('fila rota marcada', /No se pudieron leer los números|Could not read the numbers/.test(txt()));
ok('semana estimada y no hechos visibles', /Semana de la temporada|Season week/.test(txt()));
// rellenar la fila rota
const inputs = [...doc.querySelectorAll('input[data-k]')].filter(i => i.dataset.i === '2' && ['ow','od','ol','dw','dd','dl'].includes(i.dataset.k));
ok('6 casillas vacías en la fila rota', inputs.length === 6 && inputs.every(i => i.value === ''));
for (const [k, v] of [['ow',20],['od',5],['ol',1],['dw',2],['dd',3],['dl',4]]) { const i = doc.querySelector(`input[data-i="2"][data-k="${k}"]`); i.value = v; i.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(30); }
ok('sin aviso de filas mal leídas tras completar', !doc.querySelector('#diagBtn'));
// guardar (la fecha 2026-11-28 ya existe -> confirm devuelve true)
doc.querySelector('#save').click(); await sleep(600);
const snaps = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots;
const dates = Object.keys(snaps); console.log('fechas', dates);
const last = snaps[dates.sort().pop()];
ok('snapshot guardado con 3 jugadores', Object.keys(last.entries).length === 3 && last.weekNo >= 1);
ok('jugador nuevo con no hechos definido', Object.values(last.entries).every(e => typeof e.undone === 'number'));
console.log('errores:', errors);
process.exit(0);
