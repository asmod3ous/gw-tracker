// Idioma de la interfaz (es / en). La app se escribe en español; en inglés se traduce el DOM
// con el diccionario de i18n-en.js (textos exactos + patrones para frases con números).
import { EN, PATTERNS } from './i18n-en.js';

const LS = 'gwt.lang';
let lang = (typeof localStorage !== 'undefined' && localStorage.getItem(LS)) || (String(globalThis.navigator?.language || 'es').startsWith('es') ? 'es' : 'en');
export const getLang = () => lang;

/** Traduce un texto en español (con {param}) al idioma activo. */
export function t(es, params) {
  let s = lang === 'en' ? translateText(es) : es;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '');
  return s;
}

export function translateText(src) {
  const m = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
  let core = m[2];
  if (!core) return src;
  const arrow = core.match(/^(.+?) ([▲▼])$/); // cabeceras de tabla ordenadas
  if (arrow) { const r = translateText(arrow[1]); return m[1] + r + ' ' + arrow[2] + m[3]; }
  let out = EN[core];
  if (out == null) for (const [re, fn] of PATTERNS) { const r = core.match(re); if (r) { out = fn(...r.slice(1)); break; } }
  return out == null ? src : m[1] + out + m[3];
}

const ATTRS = ['placeholder', 'title'];
const textRec = new WeakMap();   // nodo de texto -> {src, out}
const attrRec = new WeakMap();   // elemento -> {attr: {src, out}}

function doText(node) {
  const rec = textRec.get(node);
  if (rec && node.data === rec.out) return;
  const src = node.data, out = translateText(src);
  textRec.set(node, { src, out });
  if (out !== src) node.data = out;
}
function doEl(el) {
  for (const a of ATTRS) {
    if (!el.hasAttribute?.(a)) continue;
    const recs = attrRec.get(el) || {}; const cur = el.getAttribute(a);
    if (recs[a] && cur === recs[a].out) continue;
    const out = translateText(cur);
    recs[a] = { src: cur, out }; attrRec.set(el, recs);
    if (out !== cur) el.setAttribute(a, out);
  }
}
function walk(root, fn) {
  const doc = root.ownerDocument || root;
  const w = doc.createTreeWalker(root, 0x1 | 0x4); // elementos y texto
  let n = w.currentNode;
  const visit = x => { if (x.nodeType === 3) { if (!/^(SCRIPT|STYLE)$/.test(x.parentNode?.nodeName)) fn.text(x); } else if (x.nodeType === 1) fn.el(x); };
  visit(n);
  while ((n = w.nextNode())) visit(n);
}
/** Aplica el idioma actual a todo el documento. */
export function applyLang(root = document.body) {
  if (lang === 'en') walk(root, { text: doText, el: doEl });
  else walk(root, {
    text: n => { const r = textRec.get(n); if (r && n.data === r.out) n.data = r.src; textRec.delete(n); },
    el: e => { const rs = attrRec.get(e); if (rs) for (const a in rs) if (e.getAttribute(a) === rs[a].out) e.setAttribute(a, rs[a].src); attrRec.delete(e); },
  });
  document.documentElement.lang = lang;
}
export function setLang(l) { lang = l; try { localStorage.setItem(LS, l); } catch {} }

let obs = null;
/** Traduce automáticamente lo que la app vaya dibujando mientras el idioma sea inglés. */
export function observeLang() {
  if (obs || typeof MutationObserver === 'undefined') return;
  obs = new MutationObserver(muts => {
    if (lang !== 'en') return;
    for (const m of muts) {
      if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doEl(m.target);
      else for (const n of m.addedNodes) walk(n, { text: doText, el: doEl });
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  applyLang();
}

/** Pantalla de carga: Ras corriendo (en vez del texto "Cargando…"). */
export const loadingHtml = () => `<div class="loading"><img src="img/ras-loading.gif" alt="${t('Cargando…')}"></div>`;
