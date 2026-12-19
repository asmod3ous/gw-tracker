// Capturas reenviadas por WhatsApp (~1280 px): el OCR pega el número a la palabra y lee mal la primera letra.
// node test/parser-glued.test.mjs (sin dependencias)
import { parseNumWord, parseStatCell, parseScreenshot, normalizeName } from '../js/parser.js';
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
const v = t => { const s = parseNumWord(t); return s && `${s.kind}${s.value}`; };
ok('"20raw(s)" = 2 empates (la D leída como 0)', v('© 20raw(s)') === 'd2');
ok('"110rawls)" = 11 empates', v('© 110rawls)') === 'd11');
ok('"2105565" = 2 derrotas ("Losses" leído como dígitos)', v('MN 2105565') === 'l2');
ok('"0105565" = 0 derrotas', v('그 0105565') === 'l0');
ok('"0losses" / "1losses" = 0 / 1 derrotas', v('*¢ 0losses') === 'l0' && v('MN 1losses') === 'l1');
ok('sin cambios en lecturas normales', v('®Y 18 Losses') === 'l18' && v('M11 Losses') === 'l11' && v('® 11Losses') === 'l11' && v('© 15Draw(s)') === 'd15' && v('®¥ 121 Losses') === 'l121' && v('N54 Wins') === 'w54');
const c = parseStatCell('0 Losses\nMW 46 Wins\n© 13Drawls)\n» 2105565');
ok('recorte que alcanza la fila de arriba: usa las 3 líneas seguidas W/D/L', c.w === 46 && c.d === 13 && c.l === 2);
ok('"rn" y "m" se comparan igual en nombres', normalizeName('3rn1n3n') === normalizeName('3m1n3n'));
// "J S.Rank.20": caja del rango con un trozo de avatar (más alta y a la izquierda) y una fila sin rango leído
const L = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 }, confidence: 90 });
const stats = y => [L('31 Wins', 1650, y - 120, 1800, y - 85), L('3 Draw(s)', 1650, y - 50, 1800, y - 15), L('2 Losses', 1650, y + 20, 1800, y + 55),
  L('2 Wins', 2150, y - 120, 2300, y - 85), L('4 Draw(s)', 2150, y - 50, 2300, y - 15), L('14 Losses', 2150, y + 20, 2300, y + 55)];
const lines = [L('Participants', 860, 308, 1059, 347), L('Offense', 1700, 308, 1850, 347), L('Defense', 2200, 308, 2350, 347),
  L('REINOR379', 1090, 477, 1301, 514), L('S.Rank.20', 1094, 529, 1296, 566), ...stats(520),
  L('BlackZombie', 1089, 731, 1327, 769), L('J S.Rank.20', 1017, 760, 1296, 822), ...stats(775),
  L('FurudoNate', 1089, 986, 1302, 1024), ...stats(1030),
  L('Nai21', 1089, 1242, 1192, 1279), L('S.Rank.20', 1093, 1294, 1296, 1332), ...stats(1285)];
const r = parseScreenshot(lines, 3494, 1570);
ok('4 filas: la que no tiene "S.Rank" leído no se pierde', r.rows.map(x => x.name).join() === 'REINOR379,BlackZombie,FurudoNate,Nai21');
ok('fila sin rango: rango vacío para escribirlo en la revisión', r.rows[2].rank === null && r.rows[2].off.w === 31);
ok('rango pegado al avatar: recorte de la fila con la altura normal', r.rows[1].regions.off.h < r.rows[0].regions.off.h * 1.2);
