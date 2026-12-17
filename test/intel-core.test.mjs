// Pruebas unitarias de Info enemiga (sin OCR): node test/intel-core.test.mjs
import { pickReading, cleanName, matchTower } from '../js/intel-core.js';
let fail = 0; const ok = (n, c) => { if (!c) fail++; console.log(c ? 'ok  ' : 'FAIL', n); };
const base = { text: 'ERE', confidence: 32 };
ok('chino: gana chi_sim aunque japonés tenga más confianza', pickReading(base, { kor: { text: '종포', confidence: 19 }, jpn: { text: '浅浅医', confidence: 80 }, chi_sim: { text: '浅浅蓝', confidence: 57 } }).text === '浅浅蓝');
ok('coreano con buena confianza', pickReading({ text: 'Abc', confidence: 50 }, { kor: { text: '허무한', confidence: 90 } }).text === '허무한');
ok('japonés si hay kana', pickReading({ text: 'x', confidence: 20 }, { jpn: { text: 'さくら', confidence: 70 }, chi_sim: { text: '七', confidence: 50 } }).text === 'さくら');
ok('latino con un signo raro leído como kana: se queda el latino', pickReading({ text: 'David015', confidence: 48 }, { jpn: { text: 'David015ヾSs', confidence: 60 } }).text === 'David015');
ok('cleanName quita bordes leídos como signos', ['David015“wis', '3rn1n3n一', '| Croselle'].map(cleanName).join() === 'David015,3rn1n3n,Croselle');
const zones = [{ zone: '3', towers: [{ id: 'a', name: '허무한' }, { id: 'b', name: 'Ayasakural', alts: ['Ayasakural', 'Ayasakura1'] }] }, { zone: '1', towers: [{ id: 'c', name: '浅浅蓝' }] }];
ok('defensor CJK -> su torre', matchTower(['浅浅蓝'], zones)?.towerId === 'c');
ok('coincide con una lectura alternativa de la torre', matchTower(['Ayasakura1'], zones)?.towerId === 'b');
ok('sin coincidencia -> null (se elige a mano)', matchTower(['Desconocido'], zones) === null);
process.exit(fail ? 1 : 0);
