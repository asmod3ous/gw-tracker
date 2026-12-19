// Simulación de la carga de semana 7 con las 8 capturas reales (reenviadas por WhatsApp): el stub de OCR devuelve lo que
// leyó Tesseract (fixtures/week7-whatsapp-rows.json, con el parser actual). Semana 6 sintética con los nombres reales.
import { JSDOM } from 'jsdom';
import fs from 'fs';
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
const TRUTH = { Ivich:[55,8,0,1,2,18], 'CARZY厶':[26,19,11,0,5,9], Vera18:[40,15,2,2,9,24], Igna:[57,6,0,0,6,6], PRICEKIKI:[33,18,2,3,11,21], '3rn1n3n':[28,19,9,1,3,36], Eno0ch:[50,13,0,5,20,28], David015:[46,13,2,5,5,8], REINOR379:[31,30,2,2,4,14], BlackZombie:[51,11,1,7,23,66], FurudoNate:[32,18,4,2,6,10], Nai21:[55,8,0,1,10,25], '4darkzero21':[61,2,0,15,34,61], EduarwxD:[38,20,4,2,9,30], Welfort:[45,9,2,5,5,17], Octavus06:[50,13,0,1,9,16], JinMori85:[45,15,3,6,11,21], Clow21:[28,24,9,1,9,19], '허무한':[61,2,0,10,42,80], DIABELL:[54,2,0,7,37,121], RNGisFate:[59,4,0,3,16,39], Yuen26:[51,12,0,4,11,37], MonoChico1:[20,13,0,2,2,4], Ayasakura1:[27,6,0,2,7,8], HellKerbecs:[45,17,1,1,14,11], Rompe94:[55,8,0,4,29,50], Izure13:[19,26,10,4,6,37], Croselle:[43,9,2,7,31,80], Taiga195:[56,7,0,18,81,82] };
const K = ['ow','od','ol','dw','dd','dl'];
const names = Object.keys(TRUTH);
const players = Object.fromEntries(names.map((n, i) => ['p' + i, { name: n, aliases: [], active: true }]));
// semana 6: le resto a cada uno una semana plausible (hasta 9 ataques, algo de defensa)
const entries = Object.fromEntries(names.map((n, i) => { const t = TRUTH[n]; const dec = [Math.min(t[0], 6), Math.min(t[1], 2), Math.min(t[2], 1), Math.min(t[3], 1), Math.min(t[4], 3), Math.min(t[5], 4)];
  return ['p' + i, { name: n, rank: 20, weeks: 6, undone: 0, ...Object.fromEntries(K.map((k, j) => [k, t[j] - dec[j]])) }]; }));
const s6 = { date: '2026-12-12', season: 'Temporada 1', weekNo: 6, possibleAttacks: 54, entries };
const db = { clans: { c1: { name: 'Clan', settings: { attacksPerWeek: 9 }, players, snapshots: { [s6.date]: s6 }, members: { local: { role: 'owner' } } } } };
const html = fs.readFileSync('../index.html', 'utf8').replace(/<script[^>]*src="js\/app.js"[^>]*><\/script>/, '');
const dom = new JSDOM(html, { url: 'http://localhost/gw/', pretendToBeVisual: true });
const w = dom.window;
w.localStorage.setItem('gwt', JSON.stringify(db)); w.localStorage.setItem('gwt.clan', 'c1'); w.localStorage.setItem('gwt.lang', 'es');
for (const k of ['window','document','localStorage','location','history','MutationObserver','HTMLElement','Node','getComputedStyle'])
  if (k === 'window') globalThis.window = w; else globalThis[k] = w[k];
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
w.alert = w.confirm = () => true; globalThis.confirm = () => true; globalThis.alert = m => console.log('ALERT', m);
const errors = []; process.on('unhandledRejection', e => errors.push(String(e?.stack || e)));
await import('./.tmp-js/app.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(300);
const doc = w.document; const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: Array.from({ length: 8 }, (_, i) => new w.File(['x'], `c${i}.jpeg`, { type: 'image/jpeg' })) };
doc.querySelector('#drop').dispatchEvent(ev); await sleep(100);
doc.querySelector('#go').click(); await sleep(800);
const rows = [...doc.querySelectorAll('input.name')].map(inp => { const i = inp.dataset.i; const g = k => doc.querySelector(`input[data-i="${i}"][data-k="${k}"]`)?.value;
  return { name: inp.value, pid: doc.querySelector(`select[data-i="${i}"][data-k=playerId]`)?.value, vals: K.map(k => +g(k)) }; });
ok(`29 filas tras quitar duplicados (hay ${rows.length})`, rows.length === 29);
const wrong = rows.filter(r => { const p = players[r.pid]; return !p || TRUTH[p.name].join() !== r.vals.join(); });
ok('todas las filas asignadas al jugador correcto y con los números correctos', !wrong.length);
for (const r of wrong) console.log('   ', r.name, r.pid && players[r.pid]?.name, r.vals.join(','));
ok('semana 7', doc.querySelector('#rWeek').value === '7');
const warn = [...doc.querySelectorAll('.warn, .err-msg, .badge.bad, .badge.warn, li')].map(e => e.textContent.trim()).filter(Boolean);
console.log('avisos en la revisión:\n   ' + [...new Set(warn)].slice(0, 30).join('\n   '));
doc.querySelector('#save').click(); await sleep(600);
const snaps = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots;
const s7 = snaps['2026-12-19'];
ok('registro de semana 7 guardado con 29 jugadores', s7?.weekNo === 7 && Object.keys(s7.entries).length === 29);
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
process.exit();
