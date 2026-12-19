// Nombres de torres (js/towers.js) con las posiciones reales de los 3 mapas de ejemplo (etiquetas del juego l1…, lfort…).
//   node bot/test/towers.test.mjs
import { orderTowers, parseTowerCode, findTower, legacyOrder } from '../../js/towers.js';
let fails = 0; const ok = (n, c, x = '') => { console.log((c ? '✔ ' : '✘ ') + n + (c ? '' : ' ' + x)); if (!c) fails++; };
const T = (id, x, y, extra = {}) => ({ id, name: id, x, y, ...extra });
const L = [T('lsh', .515, .508, { stronghold: true }), T('lfort2', .651, .127, { fort: true }), T('lfort1', .485, .883, { fort: true }), T('l1', .228, .201), T('l7', .731, .336), T('l2', .128, .484), T('l6', .814, .553), T('l3', .349, .669), T('l4', .621, .651), T('l5', .911, .788)];
const M = [T('msh', .519, .508, { stronghold: true }), T('mfort1', .397, .169, { fort: true }), T('mfort2', .635, .185, { fort: true }), T('m7', .816, .186), T('m1', .275, .389), T('m6', .786, .480), T('m2', .308, .791), T('m3', .434, .705), T('m4', .547, .867), T('m5', .869, .751)];
const R = [T('rsh', .518, .508, { stronghold: true }), T('rfort1', .397, .168, { fort: true }), T('rfort2', .761, .595, { fort: true }), T('r1', .195, .176), T('r7', .748, .209), T('r6', .926, .398), T('r3', .444, .640), T('r2', .322, .797), T('r4', .543, .856), T('r5', .744, .894)];
const names = (tw, z) => orderTowers(tw, z).map(t => `${t.code}=${t.id}`).join(' ');
ok('Left', names(L, '1') === 'Amain=lsh AF1=lfort2 AF2=lfort1 A1=l1 A2=l7 A3=l2 A4=l6 A5=l3 A6=l4 A7=l5', names(L, '1'));
ok('Mid', names(M, '2') === 'Bmain=msh BF1=mfort2 BF2=mfort1 B1=m7 B2=m1 B3=m6 B4=m2 B5=m3 B6=m4 B7=m5', names(M, '2'));
ok('Right', names(R, '3') === 'Cmain=rsh CF1=rfort2 CF2=rfort1 C1=r1 C2=r7 C3=r6 C4=r3 C5=r2 C6=r4 C7=r5', names(R, '3'));
for (const [s, exp] of [['A3', '1|3'], ['a 3', '1|3'], ['AF1', '1|F1'], ['bf2', '2|F2'], ['Cmain', '3|main'], ['C main', '3|main'], ['Left 7', '1|7'], ['mid-f1', '2|F1'], ['R5', '3|5'], ['m2', '2|2']])
  ok(`parse ${s}`, (p => p && `${p.zone}|${p.label}`)(parseTowerCode(s)) === exp, JSON.stringify(parseTowerCode(s)));
ok('parse z1-5 (viejo)', parseTowerCode('z1-5')?.legacy === 5 && parseTowerCode('2-10')?.zone === '2');
ok('parse basura', parseTowerCode('hola') === null && parseTowerCode('D3') === null);
ok('findTower nuevo', findTower(M, parseTowerCode('B4'))?.id === 'm2' && findTower(M, parseTowerCode('BF1'))?.id === 'mfort2');
ok('findTower viejo = mismo orden de antes', findTower(R, parseTowerCode('z3-1'))?.id === 'rsh' && findTower(R, parseTowerCode('z3-2'))?.id === legacyOrder(R)[1].id);
ok('sin fortalezas marcadas: 9 torres numeradas', orderTowers(L.map(({ fort, ...t }) => t), '1').at(-1).code === 'A9');
console.log(fails ? `\n${fails} fallaron` : '\nTodo OK'); process.exit(fails ? 1 : 0);
