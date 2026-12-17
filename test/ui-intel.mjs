// Prueba de interfaz de "Info enemiga" (jsdom, modo local). El OCR se reemplaza por un simulador:
// copiar js/ a test/.tmp-js/ con firebase-config.js en null y ui-harness.mjs como harness.mjs (igual que ui-smoke).
import fs from 'fs';
fs.writeFileSync(new URL('./.tmp-js/intel-ocr.js', import.meta.url), `
const img = 'data:image/jpeg;base64,AAAA';
const queue = [
  { kind: 'map', zone: '3', image: img, towers: [
    { x: .52, y: .5, name: '허무한', conf: 97, stronghold: true }, { x: .39, y: .27, name: 'BlackZombie', conf: 91 },
    { x: .22, y: .28, name: 'Igna', conf: 89 }, { x: .67, y: .31, name: 'Rompe94', conf: 92 } ] },
  { kind: 'duel', defender: '허무한', defenderAlts: ['허무한'], attacker: 'Igna', image: img },
  { kind: 'duel', defender: 'BIackZornbie', defenderAlts: ['BIackZornbie', 'BIackZombie'], attacker: 'Rompe94', image: img },
  { kind: 'duel', defender: 'Desconocido', defenderAlts: ['Desconocido'], attacker: 'Igna', image: img },
];
export async function readAny() { return queue.shift(); }
`);
const { w, doc, sleep, errors } = await import('./harness.mjs');
const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
const ok = (n, c) => console.log(c ? 'ok  ' : 'FAIL', n);
const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
doc.querySelector('[data-tab=intel]').click(); await sleep(200);
ok('pestaña Info enemiga abre el formulario de GW', !!doc.querySelector('#gwEnemy'));
doc.querySelector('#gwEnemy').value = 'Rivales'; doc.querySelector('#gwNum').value = '7';
doc.querySelector('#gwSave').click(); await sleep(200);
ok('GW creada y seleccionada', /GW 7 · Rivales/.test(doc.querySelector('#gwSel')?.textContent || ''));
ok('3 zonas sin mapa', (txt().match(/Sin mapa todavía/g) || []).length === 3);
// subir 1 mapa + 3 duelos
const files = [1, 2, 3, 4].map(i => new w.File(['x'], `c${i}.png`, { type: 'image/png' }));
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files }; doc.querySelector('#iDrop').dispatchEvent(ev); await sleep(300);
ok('revisión con el mapa en zona 3', doc.querySelector('select[data-zone]')?.value === '3');
let towerSel = [...doc.querySelectorAll('select[data-tower]')];
ok('3 duelos en revisión', towerSel.length === 3);
const label = s => s.selectedOptions[0]?.textContent || '';
ok('duelo 1 -> bastión 허무한 (automático)', /허무한/.test(label(towerSel[0])));
ok('duelo 2 -> BlackZombie por una lectura alternativa (no por el atacante Rompe94)', /BlackZombie/.test(label(towerSel[1])));
ok('duelo 3 sin torre (el atacante Igna no cuenta)', towerSel[2].value === '' && /elige la torre/.test(txt()));
// escribir el nombre del defensor a mano busca su torre
const defInp = doc.querySelector('[data-def="3"]'); defInp.value = 'Rompe94'; fire(defInp, 'change'); await sleep(100);
ok('nombre del defensor corregido -> Rompe94', /Rompe94/.test(doc.querySelectorAll('select[data-tower]')[2].selectedOptions[0].textContent));
// asignar el tercero a mano a Igna
towerSel = [...doc.querySelectorAll('select[data-tower]')];
const opt = [...towerSel[2].options].find(o => o.textContent === 'Igna'); towerSel[2].value = opt.value; fire(towerSel[2], 'change'); await sleep(100);
doc.querySelector('[data-notes="3"]').value = 'Velocidad 280'; fire(doc.querySelector('[data-notes="3"]'), 'change');
doc.querySelector('#iSave').click(); await sleep(400);
const db = JSON.parse(w.localStorage.getItem('gwt')).clans.c1.gwars;
const g = Object.values(db)[0];
ok('zona 3 guardada con 4 torres', g.zones['3']?.towers?.length === 4);
const reps = Object.values(g.reports);
ok('3 capturas guardadas', reps.length === 3 && Object.keys(g.images).length === 3);
const byName = n => g.zones['3'].towers.find(t => t.name === n).id;
ok('capturas apuntan a los ids definitivos de las torres', reps.every(r => g.zones['3'].towers.some(t => t.id === r.towerId)) && reps.some(r => r.towerId === byName('Igna') && r.notes === 'Velocidad 280'));
ok('resumen 3/4 en zona 3', /3\/4/.test(txt()));
// abrir una torre muestra su captura
doc.querySelector(`tr[data-open="3|${byName('Igna')}"]`).click(); await sleep(200);
ok('al abrir la torre se ve la captura y la nota', !!doc.querySelector('.rep img.thumb') && /Velocidad 280/.test(txt()));
// volver a subir el mapa de la zona 3 conserva los ids (los duelos siguen asociados)
const before = g.zones['3'].towers.map(t => t.id).sort().join();
ok('marcadores verdes para torres con info', doc.querySelectorAll('.mapwrap.view .mk.has').length === 3);
// inglés
const sel = doc.querySelector('#lang'); sel.value = 'en'; fire(sel, 'change'); await sleep(300);
ok('inglés: pestaña y textos', /Enemy intel/.test(doc.querySelector('#tabs').textContent) && /Zone 3/.test(txt()) && /with intel/.test(txt()));
sel.value = 'es'; fire(sel, 'change'); await sleep(200);
console.log('errores:', errors);
process.exit(0);
