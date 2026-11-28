import { JSDOM } from 'jsdom';
import fs from 'fs';
const html = fs.readFileSync('../index.html', 'utf8').replace(/<script[^>]*src="js\/app.js"[^>]*><\/script>/, '');
const dom = new JSDOM(html, { url: 'http://localhost/gw/', pretendToBeVisual: true });
const w = dom.window;
const mk = (n, ow, od, ol, dw, dd, dl, weeks, extra = {}) => ({ name: n, rank: 20, ow, od, ol, dw, dd, dl, weeks, ...extra });
const names = ['Alpha1','Beta2','Gamma3','Delta4','Eps5','Zeta6','Eta7','Theta8'];
const players = Object.fromEntries(names.map((n,i)=>['p'+i,{name:n,aliases:[],active:true}]));
const s1 = { date:'2026-11-14', season:'Temporada 1', weekNo:3, possibleAttacks:27, entries:{
  p0:mk('Alpha1',27,0,0,5,5,10,3), p1:mk('Beta2',20,4,3,2,1,6,3), p2:mk('Gamma3',15,5,7,1,2,9,3), p3:mk('Delta4',22,2,1,3,3,3,3,{undone:2}), p4:mk('Eps5',10,5,2,0,0,2,3), p5:mk('Zeta6',18,3,0,4,1,7,3) } };
const s2 = { date:'2026-11-21', season:'Temporada 1', weekNo:4, possibleAttacks:9, entries:{
  p0:mk('Alpha1',36,0,0,9,17,34,1), p1:mk('Beta2',27,5,4,3,1,9,1), p2:mk('Gamma3',20,6,9,2,3,12,1), p3:mk('Delta4',30,3,2,5,4,5,1), p5:mk('Zeta6',24,4,0,6,2,9,1), p6:mk('Eta7',4,2,0,3,1,2,1,{undone:0}), p7:mk('Theta8',3,3,0,3,1,0,1,{undone:0}) } };
const db = { clans: { c1: { name:'Clan Prueba', settings:{attacksPerWeek:9}, players, snapshots:{[s1.date]:s1,[s2.date]:s2}, members:{local:{role:'owner'}} } } };
w.localStorage.setItem('gwt', JSON.stringify(db)); w.localStorage.setItem('gwt.clan','c1');
if (process.env.LANGSET) w.localStorage.setItem('gwt.lang', process.env.LANGSET);
for (const k of ['window','document','localStorage','location','history','MutationObserver','HTMLElement','Node','alert','confirm','getComputedStyle'])
  if (k === 'window') globalThis.window = w; else try { globalThis[k] = w[k] ?? (()=>true); } catch {}
Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true });
w.alert = w.confirm = () => true; globalThis.confirm = () => true; globalThis.alert = m => console.log('ALERT', m);
const errors = [];
w.addEventListener('error', e => errors.push(String(e.error || e.message)));
process.on('unhandledRejection', e => { errors.push('REJ ' + e?.stack?.split('\n').slice(0,3).join(' | ')); });
await import('./.tmp-js/app.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(300);
const doc = w.document;
const texts = new Set(); const attrs = new Set();
function collect() {
  const wk = doc.createTreeWalker(doc.body, 0x1|0x4); let n = wk.currentNode;
  const visit = x => { if (x.nodeType===3) { const s=x.data.trim(); if (s && !/^(SCRIPT|STYLE)$/.test(x.parentNode.nodeName)) texts.add(x.data.replace(/^\s+|\s+$/g,'')); } else if (x.nodeType===1) for (const a of ['placeholder','title']) if (x.getAttribute(a)) attrs.add(x.getAttribute(a)); };
  visit(n); while ((n = wk.nextNode())) visit(n);
}
export { w, doc, sleep, collect, texts, attrs, errors };
if (process.argv[2] === 'collect') {
  for (const tab of ['season','weeks','players','clan','upload']) { doc.querySelector(`[data-tab=${tab}]`).click(); await sleep(300); collect(); }
  console.log(JSON.stringify({ errors, texts: [...texts], attrs: [...attrs] }, null, 0));
  process.exit(0);
}
