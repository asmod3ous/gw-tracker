import { computeRow } from '../js/stats.js';
import { computeKpis } from '../js/dashboard.js';
const D = `4darkzero21 36 0 0 0 9 17 34
허무한 35 1 0 0 4 15 33
Rompe94 34 2 0 0 3 18 30
RNGisFate 34 2 0 0 1 5 7
Igna 33 3 0 0 0 5 6
Nai21 31 5 0 0 0 7 14
Ivich 31 5 0 0 1 2 7
Taiga195 31 5 0 0 11 41 40
BlackZombie 31 4 1 0 6 11 33
Yuen26 30 6 0 0 4 7 24
Eno0ch 28 8 0 0 4 3 3
HellKerbecs 29 6 1 0 1 10 8
Octavus06 27 9 0 0 1 7 9
David015 27 6 1 2 4 1 2
Welfort 28 4 1 3 3 5 6
REINOR379 24 11 1 0 2 2 8
DIABELL 27 2 0 7 4 26 61
JinMori85 22 11 3 0 4 7 12
Vera18 24 7 0 5 1 6 12
EduarwxD 20 12 3 1 1 5 16
3rn1n3n 20 10 4 2 1 2 19
FurudoNate 20 10 3 3 0 3 3
Clow21 18 12 4 2 0 8 10
PRICEKIKI 20 8 0 8 2 7 10
Croselle 21 5 1 9 7 22 47
DeanSquirrel 22 2 0 12 6 14 33
CARZYZ4 15 9 5 7 0 1 5
Izure13 11 14 6 5 3 3 21
Ayasakura1 4 2 0 0 1 2 1
MonoChico1 3 3 0 0 1 0 0`.split('\n').map(l => { const p = l.split(' '); const n = p[0]; const [ow,od,ol,u,dw,dd,dl] = p.slice(1).map(Number); return computeRow({name:n,ow,od,ol,dw,dd,dl,weeks:4}, ow+od+ol+u); });
const k = computeKpis(D);
const f = r => `${r.name} ${r.mvp?.toFixed(1) ?? ''}`;
console.log('MVP top5:', k.mvpList.map(f).join(' | '));
console.log('Mejor ataque:', k.atkList.map(r=>r.name+' '+r.atkScore.toFixed(1)).join(' | '));
console.log('Mejor defensa:', k.defList.map(r=>r.name+' '+r.defScore.toFixed(1)).join(' | '));
const all = D.map(r=>r); 
console.log('Mono/Aya elegibles?', k.mvpList.some(r=>/Mono|Aya/.test(r.name)), 'maxAtk', k.maxAtk, 'maxDef', k.maxDef);
