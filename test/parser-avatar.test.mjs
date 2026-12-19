// Fila cuyo marco de avatar (engranaje) el OCR lee como texto: "4" justo encima del rango y "Zi JinMori85" pegado
// al avatar. Líneas reales de la pasada 1 en Chromium (test/fixtures/jinmori-pass1-lines.json).
// node test/parser-avatar.test.mjs
import fs from 'fs';
import { parseScreenshot, refineRow } from '../js/parser.js';
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
const f = JSON.parse(fs.readFileSync(new URL('./fixtures/jinmori-pass1-lines.json', import.meta.url)));
const { rows } = parseScreenshot(f.lines, f.width, f.height);
ok('4 filas', rows.length === 4);
ok('el "4" del marco no se toma como nombre', rows[0].name !== '4');
const r = refineRow({ ...rows[0], name: '4', nameConf: 93 }, { nameText: 'JinMori85', nameConf: 80, offText: '', defText: '' });
ok('un fragmento de 1 carácter no le gana a la lectura del recorte', r.name === 'JinMori85');
const keep = refineRow({ ...rows[1], name: 'Clow21', nameConf: 95 }, { nameText: 'Clovv21', nameConf: 60, offText: '', defText: '' });
ok('un nombre completo y seguro de la pasada 1 se mantiene', keep.name === 'Clow21');
