// El bastión se ubica por su candado, no por una posición fija: node test/stronghold-lock.test.mjs
import fs from 'node:fs';
import { findStrongholdLock, keepTowerIds } from '../js/intel-core.js';
let bad = 0; const ok = (n, c, x = '') => { console.log(c ? '✔' : '✘', n, c ? '' : x); if (!c) bad++; };
const L = JSON.parse(fs.readFileSync(new URL('./fixtures/stronghold-lock.json', import.meta.url), 'utf8')), lock = Buffer.from(L.gray, 'base64');

/** Mapa de mentira con ruido (siempre el mismo) y, si se pide, el candado centrado en (cx, cy). */
function map(W, H, cx, cy) {
  const px = new Uint8Array(W * H * 3); let s = 7;
  for (let i = 0; i < px.length; i += 3) { s = (s * 1103515245 + 12345) & 0x7fffffff; px[i] = px[i + 1] = px[i + 2] = 60 + (s >> 16) % 120; }
  if (cx != null) for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = ((cy - L.h / 2 + y) * W + cx - L.w / 2 + x) * 3; px[i] = px[i + 1] = px[i + 2] = lock[y * L.w + x];
  }
  return px;
}
const W = 1200, H = 650;
for (const [fx, fy] of [[0.5385, 0.508], [0.539, 0.46], [0.584, 0.447]]) {
  const cx = Math.round(W * fx), cy = Math.round(H * fy), r = findStrongholdLock(map(W, H, cx, cy), W, H, 3, L.d);
  ok(`candado en ${fx}, ${fy}`, r && Math.hypot(r.x - cx, r.y - cy) <= 4, JSON.stringify(r));
}
ok('sin candado devuelve null', findStrongholdLock(map(W, H), W, H, 3, L.d) === null);

// al volver a subir el mapa, el bastión sigue siendo la misma torre (con sus duelos) aunque cambien nombre y posición
const kept = keepTowerIds([{ name: 'Nocturner', x: 0.55, y: 0.45, stronghold: true }, { name: 'ekzeter', x: 0.2, y: 0.3 }],
  [{ id: 'e', name: 'ekzeter', x: 0.2, y: 0.3 }, { id: 'main', name: '上', x: 0.5175, y: 0.508, stronghold: true }]);
ok('el bastión conserva su id', kept[0].id === 'main' && kept[0].name === 'Nocturner' && kept[1].id === 'e', JSON.stringify(kept));
process.exit(bad ? 1 : 0);
