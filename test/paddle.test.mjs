// Pruebas unitarias del uso de PaddleOCR (sin modelo): node test/paddle.test.mjs
import { pickConsensus, matchTower, cleanName } from '../js/intel-core.js';
import { pickName, pickCell } from '../js/ocr-core.js';
import { stripIcon, splitLines, ctcDecode, parseDict, levels } from '../js/paddle-rec.js';
import { parseStatCell, normalizeName } from '../js/parser.js';
import { matchPlayer } from '../js/match.js';
let fail = 0; const ok = (n, c) => { if (!c) fail++; console.log(c ? 'ok  ' : 'FAIL', n); };

// elección entre lecturas de Paddle de un mismo nombre
const C = (text, confidence) => ({ text, confidence });
ok('consenso: la lectura cortada no gana aunque tenga 100', pickConsensus([C('杯ing', 100), C('杯ing', 100), C('虫酒一杯ing', 99), C('浊酒一杯ing', 99)]).text.endsWith('酒一杯ing'));
ok('consenso: la raya del borde al final se descarta', pickConsensus([C('愛瑠織姬一', 95), C('愛瑠織姬', 92)]).text === '愛瑠織姬');
ok('consenso: la de más confianza', pickConsensus([C('天的小女孩二', 90), C('冬天的小女孩', 100)]).text === '冬天的小女孩');
ok('cleanName: raya leída entre ideogramas -> 一', cleanName('浊酒—杯ing') === '浊酒一杯ing');
ok('cleanName: 二 del borde tras un nombre latino', cleanName('3rn1n3n二') === '3rn1n3n');

// tabla: nombre
ok('tabla: Paddle gana en latino', pickName(C('lvich', 73), C('Ivich', 99)).text === 'Ivich');
ok('tabla: coreano se queda con Tesseract', pickName(C('허무한', 97), C('可', 48)).text === '허무한');
ok('tabla: Paddle dudoso no pisa a Tesseract seguro', pickName(C('Welfort', 93), C('Welfor', 60)).text === 'Welfort');

// tabla: números
const p1 = pickCell('WN 40 Wins\n© 15Draw(s)\nMN 2105565', C('40 Wins\n15 Draw(s)\n2 Losses', 97));
ok('celda: Paddle corrige "2 Losses" leído 2105565', JSON.stringify(parseStatCell(p1.text)) === '{"w":40,"d":15,"l":2}' && p1.trusted);
const p2 = pickCell('® OWins\n© 6Draw(s)\n®Y 6 Losses', C('0 Wins\n6 Draw(s)\nLosses', 87));
ok('celda: lo que le falta a Paddle lo pone Tesseract', JSON.stringify(parseStatCell(p2.text)) === '{"w":0,"d":6,"l":6}' && !p2.trusted);
ok('celda: Paddle vacío -> Tesseract', pickCell('5 Wins\n2 Draw(s)\n1 Losses', C('', 0)).text.startsWith('5 Wins'));
ok('"Losses" sin número no se lee como 0', parseStatCell('0 Wins\n6 Draw(s)\nLosses').l === null);
ok('stripIcon quita el ícono leído como letra', ['X55 Wins', 'O2 Draw(s)', 'O Wins', '12 Losses'].map(stripIcon).join('|') === '55 Wins|2 Draw(s)|O Wins|12 Losses');

// segmentación de una celda de 3 líneas
const W = 40, H = 60, img = { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H, channels: 4 };
for (const [y0, y1] of [[4, 14], [24, 34], [46, 56]]) for (let y = y0; y <= y1; y++) for (let x = 5; x < 30; x++) { const i = (y * W + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 0; }
const bands = splitLines(img, 3);
ok('splitLines encuentra las 3 líneas', bands.length === 3 && bands[0].y0 <= 4 && bands[1].y0 <= 24 && bands[1].y1 >= 34 && bands[2].y1 >= 56);
ok('levels: umbral entre tinta y fondo atenuado', (() => { const g = new Float32Array(100).fill(200); for (let i = 0; i < 20; i++) g[i] = 140; const l = levels(g); return l.thr > 140 && l.thr < 200; })());

// CTC
const chars = parseDict('a\nb'); // ['', 'a', 'b', ' ']
const probs = new Float32Array([0, .9, 0, 0, /**/ 0, .9, 0, 0, /**/ .9, 0, 0, 0, /**/ 0, .8, 0, 0, /**/ 0, 0, .7, 0]);
ok('CTC: une repetidos y separa con blank', ctcDecode(probs, 5, 4, chars).text === 'aab');

// emparejamiento
ok('rn ~ m al comparar nombres', normalizeName('3rn1n3n') === normalizeName('3m1n3n') && matchPlayer('3m1n3n', [{ id: 'x', name: '3rn1n3n' }]).player?.id === 'x');
const zones = [{ zone: '1', towers: [{ id: 'a', name: '浅浅蓝' }, { id: 'b', name: 'TheLord7' }, { id: 'c', name: '时坂紫' }] }];
const w = matchTower(['浅浅监'], zones);
ok('torre probable: 2 de 3 ideogramas y ninguna otra se parece', w?.towerId === 'a' && w.weak);
ok('coincidencia normal no es probable', matchTower(['时坂紫'], zones)?.weak === undefined);
ok('dos torres igual de parecidas: no adivina', matchTower(['时坂蓝'], [{ zone: '1', towers: [{ id: 'a', name: '时坂紫' }, { id: 'b', name: '浅坂蓝' }] }]) === null);
ok('nada parecido -> null', matchTower(['Zzz'], zones) === null);

// volver a subir un mapa: los duelos siguen en su torre aunque el nombre viejo estuviera mal leído
const { keepTowerIds } = await import('../js/intel.js');
const old = [{ id: 't1', name: '时坂此', x: 0.2, y: 0.3 }, { id: 't2', name: 'TheLord7', x: 0.6, y: 0.4 }, { id: 'sh', name: 'x', x: 0.54, y: 0.5, stronghold: true }];
const kept = keepTowerIds([{ id: 'n1', name: 'TheLord7', x: 0.61, y: 0.4 }, { id: 'n2', name: '时坂紫', x: 0.205, y: 0.3 }, { id: 'n3', name: '冬天的小女孩', x: 0.9, y: 0.9 }, { id: 'n4', name: 'y', x: 0.54, y: 0.5, stronghold: true }], old);
ok('keepTowerIds: por nombre, por posición y nuevas', kept.map(t => t.id).join() === 't2,t1,n3,sh');

if (fail) { console.log(fail, 'fallas'); process.exit(1); }
