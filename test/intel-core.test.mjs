// Pruebas unitarias de Info enemiga (sin OCR): node test/intel-core.test.mjs
import { pickReading, cleanName, matchTower, gameRect, structureForHp, TOWER_HP_RE } from '../js/intel-core.js';
import { lookupTower } from '../bot/lib/view.js';
let fail = 0; const ok = (n, c) => { if (!c) fail++; console.log(c ? 'ok  ' : 'FAIL', n); };
const base = { text: 'ERE', confidence: 32 };
ok('chino: gana chi_sim aunque japonés tenga más confianza', pickReading(base, { kor: { text: '종포', confidence: 19 }, jpn: { text: '浅浅医', confidence: 80 }, chi_sim: { text: '浅浅蓝', confidence: 57 } }).text === '浅浅蓝');
ok('coreano con buena confianza', pickReading({ text: 'Abc', confidence: 50 }, { kor: { text: '허무한', confidence: 90 } }).text === '허무한');
ok('japonés si hay kana', pickReading({ text: 'x', confidence: 20 }, { jpn: { text: 'さくら', confidence: 70 }, chi_sim: { text: '七', confidence: 50 } }).text === 'さくら');
ok('latino con un signo raro leído como kana: se queda el latino', pickReading({ text: 'David015', confidence: 48 }, { jpn: { text: 'David015ヾSs', confidence: 60 } }).text === 'David015');
ok('chino que el modelo coreano lee como hangul: gana el chino', pickReading({ text: 'abc', confidence: 30 }, { kor: { text: '소피퓨', confidence: 66 }, jpn: { text: '左卿辞', confidence: 81 }, chi_sim: { text: '左卿辞', confidence: 59 }, chi_tra: { text: '左廊各', confidence: 30 } }).text === '左卿辞');
ok('tradicional con más confianza que simplificado', pickReading({ text: 'KER', confidence: 78 }, { chi_sim: { text: '张若凡', confidence: 92 }, chi_tra: { text: '張若凡', confidence: 93 } }).text === '張若凡');
ok('lectura combinada basura: un chino flojo igual gana', pickReading({ text: 'BERGE', confidence: 40 }, { chi_sim: { text: '爱型向炬人', confidence: 5 }, chi_tra: { text: '愛殉織姬二', confidence: 25 } }).text === '愛殉織姬二');
ok('latino seguro no se cambia', pickReading({ text: 'SoftLipa', confidence: 90 }, { chi_sim: { text: '软', confidence: 40 } }).text === 'SoftLipa');
ok('nombre con katakana', pickReading({ text: 'VE94NH', confidence: 5 }, { jpn: { text: 'VE94ベガ', confidence: 89 } }).text === 'VE94ベガ');
ok('cleanName quita bordes leídos como signos', ['David015“wis', '3rn1n3n一', '| Croselle'].map(cleanName).join() === 'David015,3rn1n3n,Croselle');
const zones = [{ zone: '3', towers: [{ id: 'a', name: '허무한' }, { id: 'b', name: 'Ayasakural', alts: ['Ayasakural', 'Ayasakura1'] }] }, { zone: '1', towers: [{ id: 'c', name: '浅浅蓝' }] }];
ok('defensor CJK -> su torre', matchTower(['浅浅蓝'], zones)?.towerId === 'c');
ok('coincide con una lectura alternativa de la torre', matchTower(['Ayasakura1'], zones)?.towerId === 'b');
ok('sin coincidencia -> null (se elige a mano)', matchTower(['Desconocido'], zones) === null);

// borde de ventana del cliente de PC (imágenes sintéticas: "juego" con ruido de color, barra de título pareja)
function img(W, H, { bar = 0, barColor = [243, 243, 243], border = 0, borderColor = [80, 80, 80], game = (x, y) => [(x * 7 + y * 13) % 200 + 20, (x * 3) % 180 + 40, (y * 5) % 160 + 60] } = {}) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = game(x, y);
    if (y < bar) c = (x > 10 && x < 90 && y > 8 && y < bar - 8 && x % 3 === 0) || (x > W - 140 && x % 45 < 12 && y === bar >> 1) ? [0, 0, 0] : barColor; // título y botones
    else if (x < border || x >= W - border || y >= H - border) c = borderColor;
    px.set([...c, 255], (y * W + x) * 4);
  }
  return px;
}
const eq = (r, x, y, w, h) => r.x === x && r.y === y && r.w === w && r.h === h;
ok('celular: queda entera', eq(gameRect(img(800, 360), 800, 360), 0, 0, 800, 360));
ok('PC barra clara: se quita', eq(gameRect(img(800, 425, { bar: 24 }), 800, 425), 0, 24, 800, 401));
ok('PC barra oscura + bordes de 1px', eq(gameRect(img(800, 425, { bar: 30, barColor: [32, 32, 32], border: 1, borderColor: [60, 60, 60] }), 800, 425), 1, 30, 798, 394));
ok('juego con arriba oscuro parejo y saturado: no se toca', eq(gameRect(img(800, 360, { game: (x, y) => y < 40 ? [10, 30, 70] : [(x * 7) % 200, 90, (y * 3) % 200] }), 800, 360), 0, 0, 800, 360));
ok('fondo gris parejo que no termina (no es barra): no se toca', gameRect(img(800, 360, { game: () => [120, 120, 120] }), 800, 360).y === 0);

// pantalla de torre: vida y tipo de estructura
ok('vida 260/800', (m => m && m[1] === '260' && m[2] === '800')(TOWER_HP_RE.exec('Defense 260/800')));
ok('vida -> estructura', [200, 420, 800].map(structureForHp).join() === 'tower,fort,main');
const zz = { '3': { towers: [{ id: 's', name: '허무한', stronghold: true, code: 'Cmain' }, { id: 't', name: '허무한', code: 'C2' }] } };
ok('misma persona en bastión y torre: decide la vida', lookupTower(zz, ['허무한'], 800)?.tower.code === 'Cmain' && lookupTower(zz, ['허무한'], 200)?.tower.code === 'C2');
ok('sin coincidencia -> null', lookupTower(zz, ['Nadie'], 200) === null);
process.exit(fail ? 1 : 0);
