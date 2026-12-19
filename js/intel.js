// Pestaña "Info enemiga": por cada GW (clan rival + número) se suben las capturas del mapa de las 3 zonas
// y las pantallas de duelo; cada duelo se asocia a la torre del rival que corresponde y después se consulta
// qué torres ya tienen info.
import { t, getLang } from './i18n.js';
import { matchTower } from './intel-core.js';
import { similarity, minScore } from './match.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => Math.random().toString(36).slice(2, 9);
const ZONES = ['1', '2', '3'];
const zoneLabel = z => t('Zona {z}', { z });
const fmtDate = ms => ms ? new Date(ms).toISOString().slice(0, 10) : '';

/** Estado de la pestaña (vive mientras la app esté abierta). */
const S = { clanId: null, gwars: [], gid: null, zones: {}, reports: [], pending: null, edit: null, open: null , images: {} };

/**
 * Reutiliza los ids de las torres anteriores (para no perder los duelos ya asociados): primero por nombre (o por
 * alguna de sus lecturas alternativas) y, si no, por posición en el mapa, porque las torres no se mueven. Así se
 * puede volver a subir un mapa leído con nombres malos y los duelos siguen en su torre.
 */
export function keepTowerIds(newTowers, oldTowers = []) {
  const used = new Set();
  const byName = newTowers.map(tw => {
    let best = null, score = 0;
    for (const o of oldTowers) {
      if (used.has(o.id) || !tw.name) continue;
      for (const on of [o.name, ...(o.alts || [])]) for (const nn of [tw.name, ...(tw.alts || [])]) {
        if (!on || !nn) continue;
        const s = similarity(nn, on);
        if (s >= minScore(on) && s > score) { best = o; score = s; }
      }
    }
    if (best) used.add(best.id);
    return best;
  });
  return newTowers.map((tw, i) => {
    let best = byName[i];
    if (!best && tw.x != null) {
      let d = 0.03; // ~3% del ancho/alto de la captura
      for (const o of oldTowers) {
        if (used.has(o.id) || o.x == null || !!o.stronghold !== !!tw.stronghold) continue;
        const dd = Math.hypot(o.x - tw.x, o.y - tw.y);
        if (dd < d) { d = dd; best = o; }
      }
      if (best) used.add(best.id);
    }
    return { id: best?.id || tw.id || rid(), name: tw.name || '', x: tw.x, y: tw.y, ...(tw.alts?.length ? { alts: tw.alts.slice(0, 4) } : {}), ...(tw.stronghold ? { stronghold: true } : {}) };
  });
}

export async function renderIntel(ctx) {
  const { main, store, clan, canEdit, isOwner, uid } = ctx;
  if (S.clanId !== clan.id) Object.assign(S, { clanId: clan.id, gwars: [], gid: null, zones: {}, reports: [], pending: null, edit: null, open: null, images: {}, loaded: false });
  if (!S.loaded) {
    main().innerHTML = `<p class="muted">${t('Cargando…')}</p>`;
    S.gwars = (await store.listGwars(clan.id)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    S.loaded = true;
    if (!S.gid && S.gwars[0]) await loadGw(ctx, S.gwars[0].id);
  }
  draw(ctx);
}

async function loadGw(ctx, gid) {
  S.gid = gid; S.pending = null; S.edit = null; S.open = null;
  if (!gid) { S.zones = {}; S.reports = []; return; }
  [S.zones, S.reports] = await Promise.all([ctx.store.getZones(ctx.clan.id, gid), ctx.store.listReports(ctx.clan.id, gid)]);
}

const gwTitle = g => `GW ${g.number} · ${g.enemy}`;
const reportsOf = (z, id) => S.reports.filter(r => r.zone === z && r.towerId === id);

const shareUrl = code => `${location.origin}${location.pathname}?g=${code}`;
const fmtTime = ms => new Date(ms).toLocaleString(getLang() === 'es' ? 'es' : 'en', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const activeShare = g => g?.share && g.share.expiresAt > Date.now() ? g.share : null;

function shareHtml(gw) {
  const sh = activeShare(gw);
  if (!sh) return `<div class="row share"><button id="shOn">${t('Compartir link público (24 h)')}</button>
    <span class="muted small">${t('Cualquiera con el link ve los mapas y las capturas de esta GW, sin login. El link no lleva nombres y vence solo.')}</span></div>`;
  return `<div class="row share"><b>${t('Link público')}</b><input id="shUrl" readonly value="${esc(shareUrl(sh.code))}" style="width:340px">
    <button id="shCopy">${t('Copiar')}</button><span class="muted small">${t('vence {d}', { d: fmtTime(sh.expiresAt) })}</span>
    <button id="shNew" title="${t('Crea un link nuevo por 24 h; el anterior deja de funcionar')}">${t('Nuevo link (24 h)')}</button><button id="shOff" class="danger">${t('Dejar de compartir')}</button></div>`;
}

function draw(ctx) {
  if (S.public) return drawPublic(ctx);
  const { main, canEdit } = ctx;
  const gw = S.gwars.find(g => g.id === S.gid);
  const head = `<div class="card"><div class="row">
      <h2 style="margin:0">Info enemiga</h2>
      ${S.gwars.length ? `<select id="gwSel">${S.gwars.map(g => `<option value="${esc(g.id)}" ${g.id === S.gid ? 'selected' : ''}>${esc(gwTitle(g))}</option>`).join('')}</select>` : ''}
      ${canEdit() ? '<button id="gwNew">Nueva GW</button>' : ''}
      ${gw && canEdit() ? '<button id="gwEdit">Editar GW</button>' : ''}
      ${gw && ctx.isOwner() ? '<button id="gwDel" class="danger">Borrar GW</button>' : ''}
    </div>
    <p class="muted">Por cada GW sube las capturas del mapa de las 3 zonas (la barra de abajo a la derecha indica la zona) y las pantallas de los duelos. Cada duelo se asocia solo a la torre del rival que corresponde; así ves qué torres ya tienen info.</p>
    ${gw && canEdit() ? shareHtml(gw) : ''}
    <div id="gwForm"></div></div>`;
  if (!gw) {
    main().innerHTML = head + (S.gwars.length ? '' : `<div class="card"><p>${canEdit() ? t('Todavía no hay GW. Crea una con el nombre del clan rival y el número de GW.') : t('Todavía no hay GW registradas.')}</p></div>`);
    bindHead(ctx);
    if (!S.gwars.length && canEdit()) showGwForm(ctx);
    return;
  }
  const withInfo = z => (S.zones[z]?.towers || []).filter(tw => reportsOf(z, tw.id).length).length;
  const summary = `<div class="strip">${ZONES.map(z => {
    const n = S.zones[z]?.towers?.length || 0;
    return `<div><b>${n ? `${withInfo(z)}/${n}` : '–'}</b><span>${esc(zoneLabel(z))} · ${n ? t('torres con info') : t('sin mapa')}</span></div>`;
  }).join('')}<div><b>${S.reports.length}</b><span>${t('capturas de duelos')}</span></div></div>`;
  const upload = `<div class="card"><h3 style="margin-top:0">Subir capturas</h3>
    <p class="muted">${t(canEdit() ? 'Mapas de zona y pantallas de duelo, mezcladas: la app reconoce cuál es cuál.' : 'Pantallas de duelo (VS): se asocian a la torre del rival según el nombre.')} ${t('También puedes pegar con Ctrl+V.')}</p>
    <label class="drop" id="iDrop">Arrastra aquí las imágenes o haz clic para elegirlas<input type="file" id="iFile" accept="image/*" multiple hidden></label>
    <div class="row" style="margin-top:8px"><span id="iStatus" class="muted"></span></div></div>`;
  main().innerHTML = head + summary + (S.pending ? pendingHtml(ctx) : upload) + (S.edit ? editHtml() : '') + `<div class="grid3 zones">${ZONES.map(z => zoneHtml(ctx, z)).join('')}</div>` + `<div id="lightbox" class="lightbox" hidden></div>`;
  bindHead(ctx);
  if (S.pending) bindPending(ctx); else bindUpload(ctx);
  if (S.edit) bindEdit(ctx);
  bindZones(ctx);
}

function bindShare(ctx) {
  const gw = S.gwars.find(g => g.id === S.gid);
  const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { console.error(e); alert(e.message); } draw(ctx); };
  $('#shOn')?.addEventListener('click', e => run(e.target, async () => { gw.share = await ctx.store.shareGwar(ctx.clan.id, gw.id); }));
  $('#shNew')?.addEventListener('click', e => run(e.target, async () => { gw.share = await ctx.store.shareGwar(ctx.clan.id, gw.id); }));
  $('#shOff')?.addEventListener('click', e => run(e.target, async () => { await ctx.store.unshareGwar(ctx.clan.id, gw.id); gw.share = null; }));
  $('#shCopy')?.addEventListener('click', async () => {
    const inp = $('#shUrl');
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand?.('copy'); }
    $('#shCopy').textContent = t('Copiado');
  });
}

function bindHead(ctx) {
  bindShare(ctx);
  $('#gwSel')?.addEventListener('change', async e => { await loadGw(ctx, e.target.value); draw(ctx); });
  $('#gwNew')?.addEventListener('click', () => showGwForm(ctx));
  $('#gwEdit')?.addEventListener('click', () => showGwForm(ctx, S.gwars.find(g => g.id === S.gid)));
  $('#gwDel')?.addEventListener('click', async () => {
    const g = S.gwars.find(x => x.id === S.gid);
    if (!confirm(t('¿Borrar la GW “{n}” con sus mapas y capturas? No se puede deshacer.', { n: gwTitle(g) }))) return;
    await ctx.store.deleteGwar(ctx.clan.id, g.id);
    S.gwars = S.gwars.filter(x => x.id !== g.id);
    await loadGw(ctx, S.gwars[0]?.id || null); draw(ctx);
  });
}

function showGwForm(ctx, g = null) {
  const next = g ? g.number : Math.max(0, ...S.gwars.map(x => x.number || 0)) + 1;
  $('#gwForm').innerHTML = `<div class="row" style="margin-top:8px">
    <label class="f">Clan rival<input id="gwEnemy" maxlength="40" value="${esc(g?.enemy || '')}" placeholder="Nombre del clan rival"></label>
    <label class="f">N° de GW<input id="gwNum" type="number" min="1" max="9999" value="${esc(next)}" style="width:80px"></label>
    <button class="primary" id="gwSave">${g ? t('Guardar') : t('Crear GW')}</button><button id="gwCancel">Cancelar</button>
    <span id="gwMsg" class="err-msg"></span></div>`;
  $('#gwCancel').onclick = () => { $('#gwForm').innerHTML = ''; };
  $('#gwSave').onclick = async () => {
    const enemy = $('#gwEnemy').value.trim(), number = parseInt($('#gwNum').value, 10);
    if (!enemy) { $('#gwMsg').textContent = t('Escribe el nombre del clan rival.'); return; }
    if (!(number >= 1 && number <= 9999)) { $('#gwMsg').textContent = t('El número de GW debe ser entre 1 y 9999.'); return; }
    $('#gwSave').disabled = true;
    try {
      const id = await ctx.store.saveGwar(ctx.clan.id, { id: g?.id, enemy, number });
      if (g) Object.assign(g, { enemy, number }); else S.gwars.unshift({ id, enemy, number, createdAt: Date.now() });
      if (!g) await loadGw(ctx, id);
      draw(ctx);
    } catch (e) { console.error(e); $('#gwMsg').textContent = e.message; $('#gwSave').disabled = false; }
  };
}

// ---------- subida ----------
function bindUpload(ctx) {
  const drop = $('#iDrop');
  const go = async list => {
    const files = [...list].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    const { readAny } = await import('./intel-ocr.js');
    const items = [], skipped = [];
    for (let i = 0; i < files.length; i++) {
      const st = m => { $('#iStatus').textContent = t('Imagen {i}/{n}:', { i: i + 1, n: files.length }) + ' ' + t(m); };
      try {
        const r = await readAny(files[i], st);
        if (r.kind === 'map' && !ctx.canEdit()) { skipped.push(files[i].name || 'imagen'); continue; }
        if (r.kind === 'map') items.push({ kind: 'map', zone: r.zone || '', image: r.image, towers: r.towers.map(tw => ({ ...tw, id: rid() })), file: files[i].name || '' });
        else {
          const it = { kind: 'duel', defender: r.defender || '', alts: r.defenderAlts || [], attacker: r.attacker || '', image: r.image, notes: '', file: files[i].name || '' };
          const m = matchTower(defenderReads(it), ZONES.map(z => ({ zone: z, towers: S.zones[z]?.towers || [] })));
          items.push({ ...it, zone: m?.zone || '', towerId: m?.towerId || '', auto: !!m, weak: !!m?.weak });
        }
      } catch (e) {
        console.error(e);
        $('#iStatus').innerHTML = `<span class="err-msg">${esc(files[i].name || '')}: ${esc(e.message)}</span>`;
        return;
      }
    }
    // los mapas primero: así los duelos de esta misma carga pueden asociarse a sus torres
    items.sort((a, b) => (a.kind === 'map' ? 0 : 1) - (b.kind === 'map' ? 0 : 1));
    S.pending = { items, skipped };
    rematchDuels();
    draw(ctx);
  };
  $('#iFile').onchange = e => go(e.target.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); go(e.dataTransfer.files); };
  document.onpaste = e => { if (ctx.state.tab === 'intel' && !S.pending) go([...e.clipboardData.files]); };
}

/** Torres conocidas para asociar: las guardadas y las de los mapas pendientes (que reemplazan su zona). */
function towersByZone() {
  const out = Object.fromEntries(ZONES.map(z => [z, S.zones[z]?.towers || []]));
  for (const it of S.pending?.items || []) if (it.kind === 'map' && it.zone) out[it.zone] = it.towers;
  return out;
}
/** Lecturas del defensor (izquierda) para buscar su torre: la escrita/elegida primero y luego las alternativas del OCR. */
const defenderReads = it => [...new Set([it.defender, ...(it.edited ? [] : it.alts || [])].filter(Boolean))];
function rematchDuels() {
  const tz = towersByZone();
  for (const it of S.pending.items) {
    if (it.kind !== 'duel' || it.manual) continue;
    const m = matchTower(defenderReads(it), ZONES.map(z => ({ zone: z, towers: tz[z] })));
    it.zone = m?.zone || ''; it.towerId = m?.towerId || ''; it.auto = !!m; it.weak = !!m?.weak;
  }
}

function towerOptions(sel) {
  const tz = towersByZone();
  return `<option value="">${t('Elegir torre…')}</option>` + ZONES.filter(z => tz[z].length).map(z => `<optgroup label="${esc(zoneLabel(z))}">${
    tz[z].map(tw => `<option value="${z}|${esc(tw.id)}" ${sel === z + '|' + tw.id ? 'selected' : ''}>${esc(tw.name || '?')}${tw.stronghold ? ' ★' : ''}</option>`).join('')}</optgroup>`).join('');
}

/** Otras lecturas del OCR como sugerencias del campo (al hacer clic se pueden elegir). Devuelve ` list="id">…<datalist…` */
function altList(id, alts = [], cur = '') {
  const opts = (alts || []).filter(a => a && a !== cur);
  return opts.length ? ` list="${id}"><datalist id="${id}">${opts.map(a => `<option value="${esc(a)}">`).join('')}</datalist` : '';
}

function mapEditor(it, idx) {
  return `<div class="mapwrap" data-map="${idx}"><img src="${it.image}" alt="">
    ${it.towers.map((tw, j) => `<span class="mk ${tw.stronghold ? 'sh' : ''}" style="left:${tw.x * 100}%;top:${tw.y * 100}%">${j + 1}</span>`).join('')}</div>
    <p class="muted small">Haz clic en el mapa para agregar una torre que no se detectó.</p>
    <div class="towers">${it.towers.map((tw, j) => `<div class="row tw"><span class="mk-n">${j + 1}</span>
      <input data-map="${idx}" data-tw="${j}" value="${esc(tw.name)}" maxlength="24" placeholder="Nombre" class="${!tw.name || (tw.conf != null && tw.conf < 70) ? 'dubious' : ''}"${altList(`dl-${idx}-${j}`, tw.alts, tw.name)}>
      ${tw.stronghold ? `<span class="badge">${t('bastión')}</span>` : ''}
      <button data-del-map="${idx}" data-tw="${j}" title="Quitar torre">✕</button></div>`).join('')}</div>`;
}

function pendingHtml(ctx) {
  const P = S.pending;
  const maps = P.items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'map');
  const duels = P.items.map((it, i) => [it, i]).filter(([it]) => it.kind === 'duel');
  return `<div class="card"><h3 style="margin-top:0">Revisar antes de guardar</h3>
    ${P.skipped.length ? `<p class="err-msg">${t('Solo dueños y editores pueden subir mapas; se ignoraron: ')}${esc(P.skipped.join(', '))}</p>` : ''}
    ${maps.map(([it, i]) => `<div class="pend"><div class="row"><b>${t('Mapa')}</b>
      <select data-zone="${i}">${['', ...ZONES].map(z => `<option value="${z}" ${it.zone === z ? 'selected' : ''}>${z ? esc(zoneLabel(z)) : t('¿Zona?')}</option>`).join('')}</select>
      ${it.zone && S.zones[it.zone] ? `<span class="badge warn">${t('reemplaza el mapa guardado')}</span>` : ''}
      <span class="muted">${esc(it.file)} · ${t('{n} torres', { n: it.towers.length })}</span><button data-drop="${i}">${t('Descartar')}</button></div>
      ${mapEditor(it, i)}</div>`).join('')}
    ${duels.length ? `<div class="tablewrap"><table><thead><tr><th class="l">${t('Captura')}</th><th class="l">${t('Defensor (rival)')}</th><th class="l">${t('Torre')}</th><th class="l">${t('Notas')}</th><th></th></tr></thead><tbody>
      ${duels.map(([it, i]) => `<tr class="${it.zone ? '' : 'flag'}"><td class="l"><img class="thumb" src="${it.image}" alt="" data-zoom="${i}"></td>
        <td class="l"><input data-def="${i}" value="${esc(it.defender)}" maxlength="24" placeholder="${t('Nombre del defensor')}" style="width:150px" title="${t('Defensor (izquierda en la pantalla del duelo)')}"${altList(`dl-def-${i}`, it.alts, it.defender)}>
          <div class="muted small">${t('atacante')}: ${esc(it.attacker || '–')}</div></td>
        <td class="l"><select data-tower="${i}">${towerOptions(it.zone ? it.zone + '|' + it.towerId : '')}</select>
          ${it.zone ? (it.auto && !it.manual ? (it.weak ? `<span class="badge warn" title="${t('El nombre se parece solo en parte: revisa que sea la torre correcta')}">${t('probable')}</span>` : `<span class="badge ok">${t('automático')}</span>`) : '') : `<span class="badge warn">${t('elige la torre')}</span>`}</td>
        <td class="l"><input data-notes="${i}" value="${esc(it.notes)}" maxlength="300" placeholder="${t('Opcional: héroes, velocidad, etc.')}" style="width:220px"></td>
        <td><button data-drop="${i}">${t('Descartar')}</button></td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="row" style="margin-top:12px"><button class="primary" id="iSave">${t('Guardar')}</button><button id="iCancel">${t('Cancelar')}</button><span id="iMsg" class="err-msg"></span></div></div>`;
}

function bindMapEditor(root, getItem, redraw) {
  root.querySelectorAll('.mapwrap[data-map]').forEach(w => w.addEventListener('click', e => {
    if (e.target.closest('.mk')) return;
    const it = getItem(w.dataset.map); const r = w.getBoundingClientRect();
    if (!r.width) return;
    it.towers.push({ id: rid(), name: '', x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) });
    redraw();
  }));
  root.querySelectorAll('input[data-tw]').forEach(inp => inp.addEventListener('change', () => { getItem(inp.dataset.map).towers[inp.dataset.tw].name = inp.value.trim(); }));
  root.querySelectorAll('[data-del-map]').forEach(b => b.addEventListener('click', () => { getItem(b.dataset.delMap).towers.splice(+b.dataset.tw, 1); redraw(); }));
}

function bindPending(ctx) {
  const P = S.pending, root = $('#main');
  bindMapEditor(root, i => P.items[i], () => { rematchDuels(); draw(ctx); });
  // si hay duelos en la misma carga, un nombre corregido puede cambiar su torre
  if (P.items.some(it => it.kind === 'duel')) root.querySelectorAll('input[data-tw]').forEach(inp => inp.addEventListener('change', () => { rematchDuels(); draw(ctx); }));
  root.querySelectorAll('[data-zone]').forEach(s => s.addEventListener('change', () => { P.items[s.dataset.zone].zone = s.value; rematchDuels(); draw(ctx); }));
  root.querySelectorAll('[data-tower]').forEach(s => s.addEventListener('change', () => {
    const it = P.items[s.dataset.tower]; [it.zone, it.towerId] = s.value ? s.value.split('|') : ['', '']; it.manual = true; draw(ctx);
  }));
  // corregir el nombre del defensor vuelve a buscar su torre (si no se eligió a mano)
  root.querySelectorAll('[data-def]').forEach(inp => inp.addEventListener('change', () => {
    const it = P.items[inp.dataset.def]; it.defender = inp.value.trim(); it.edited = true; rematchDuels(); draw(ctx);
  }));
  root.querySelectorAll('[data-notes]').forEach(inp => inp.addEventListener('change', () => { P.items[inp.dataset.notes].notes = inp.value.trim(); }));
  root.querySelectorAll('[data-drop]').forEach(b => b.addEventListener('click', () => { P.items.splice(+b.dataset.drop, 1); if (!P.items.length) S.pending = null; else rematchDuels(); draw(ctx); }));
  root.querySelectorAll('[data-zoom]').forEach(im => im.addEventListener('click', () => zoom(P.items[im.dataset.zoom].image)));
  $('#iCancel').onclick = () => { S.pending = null; draw(ctx); };
  $('#iSave').onclick = async () => {
    const maps = P.items.filter(it => it.kind === 'map'), duels = P.items.filter(it => it.kind === 'duel');
    const zs = maps.map(m => m.zone);
    if (zs.some(z => !z)) { $('#iMsg').textContent = t('Elige la zona de cada mapa.'); return; }
    if (new Set(zs).size !== zs.length) { $('#iMsg').textContent = t('Hay dos mapas para la misma zona: descarta uno.'); return; }
    if (duels.some(d => !d.zone) && !confirm(t('Hay capturas de duelo sin torre: se guardarán sin asociar. ¿Seguir?'))) return;
    $('#iSave').disabled = true;
    try {
      for (const m of maps) {
        const old = S.zones[m.zone]?.towers || [];
        const towers = keepTowerIds(m.towers, old);
        // los duelos de esta carga apuntaban a los ids provisorios del mapa: tradúcelos
        const idMap = Object.fromEntries(m.towers.map((tw, j) => [tw.id, towers[j].id]));
        for (const d of duels) if (d.zone === m.zone && idMap[d.towerId]) d.towerId = idMap[d.towerId];
        await ctx.store.saveZone(ctx.clan.id, S.gid, m.zone, { image: m.image, towers });
      }
      for (const d of duels) {
        const tw = (towersByZone()[d.zone] || []).find(x => x.id === d.towerId);
        await ctx.store.addReport(ctx.clan.id, S.gid, { zone: d.zone, towerId: d.towerId, name: tw?.name || '', read: [d.defender, d.attacker].map(x => x || '').slice(0, 2), notes: d.notes }, d.image);
      }
      await loadGw(ctx, S.gid);
      draw(ctx);
    } catch (e) { console.error(e); $('#iMsg').textContent = e.message; $('#iSave').disabled = false; }
  };
}

// ---------- edición de un mapa guardado ----------
function editHtml() {
  const z = S.edit.zone;
  return `<div class="card"><h3 style="margin-top:0">${t('Editar torres')} · ${esc(zoneLabel(z))}</h3>${mapEditor(S.edit, 'edit')}
    <div class="row" style="margin-top:12px"><button class="primary" id="eSave">${t('Guardar')}</button><button id="eCancel">${t('Cancelar')}</button><span id="eMsg" class="err-msg"></span></div></div>`;
}
function bindEdit(ctx) {
  bindMapEditor($('#main'), () => S.edit, () => draw(ctx));
  $('#eCancel').onclick = () => { S.edit = null; draw(ctx); };
  $('#eSave').onclick = async () => {
    $('#eSave').disabled = true;
    try {
      const towers = S.edit.towers.map(tw => ({ id: tw.id, name: tw.name || '', x: tw.x, y: tw.y, ...(tw.alts?.length ? { alts: tw.alts.slice(0, 4) } : {}), ...(tw.stronghold ? { stronghold: true } : {}) }));
      await ctx.store.saveZone(ctx.clan.id, S.gid, S.edit.zone, { image: S.edit.image, towers });
      S.zones[S.edit.zone] = { image: S.edit.image, towers }; S.edit = null; draw(ctx);
    } catch (e) { console.error(e); $('#eMsg').textContent = e.message; $('#eSave').disabled = false; }
  };
}

// ---------- consulta por zona ----------
function zoneHtml(ctx, z) {
  const zd = S.zones[z];
  const orphan = S.reports.filter(r => r.zone === z && !(zd?.towers || []).some(tw => tw.id === r.towerId));
  if (!zd) return `<div class="card"><h3>${esc(zoneLabel(z))}</h3><p class="muted">${t('Sin mapa todavía.')}</p>${orphanHtml(ctx, orphan)}</div>`;
  const towers = [...zd.towers].map((tw, j) => ({ ...tw, j })).sort((a, b) => (b.stronghold ? 1 : 0) - (a.stronghold ? 1 : 0) || a.y - b.y || a.x - b.x);
  return `<div class="card"><div class="row"><h3 style="margin:0">${esc(zoneLabel(z))}</h3>
      <span class="muted">${t('{a}/{b} con info', { a: zd.towers.filter(tw => reportsOf(z, tw.id).length).length, b: zd.towers.length })}</span>
      ${ctx.canEdit() ? `<button data-edit-zone="${z}">${t('Editar torres')}</button>` : ''}</div>
    <div class="mapwrap view"><img src="${zd.image}" alt="">
      ${zd.towers.map(tw => { const n = reportsOf(z, tw.id).length; return `<span class="mk ${n ? 'has' : 'none'} ${tw.stronghold ? 'sh' : ''}" data-open="${z}|${esc(tw.id)}" title="${esc(tw.name)}" style="left:${tw.x * 100}%;top:${tw.y * 100}%">${n || ''}</span>`; }).join('')}</div>
    <table class="tw-list"><tbody>${towers.map(tw => {
      const reps = reportsOf(z, tw.id), key = z + '|' + tw.id, open = S.open === key;
      return `<tr class="${reps.length ? '' : 'muted'}" data-open="${key}" style="cursor:pointer"><td class="l">${reps.length ? '✅' : '⬜'} ${esc(tw.name || '?')}${tw.stronghold ? ` <span class="badge">${t('bastión')}</span>` : ''}</td><td>${reps.length ? t('{n} captura(s)', { n: reps.length }) : t('sin info')}</td></tr>
        ${open ? `<tr><td colspan="2" class="l">${reportsHtml(ctx, reps)}</td></tr>` : ''}`;
    }).join('')}</tbody></table>${orphanHtml(ctx, orphan)}</div>`;
}
function orphanHtml(ctx, reps) {
  return reps.length ? `<p class="muted">${t('Capturas sin torre asignada:')}</p>${reportsHtml(ctx, reps)}` : '';
}
function reportsHtml(ctx, reps) {
  if (!reps.length) return `<span class="muted">${t('Sin capturas.')}</span>`;
  return reps.map(r => {
    const mine = r.createdBy === ctx.uid();
    return `<div class="rep"><span class="repimg" data-rimg="${esc(r.id)}">${S.images[r.id] ? `<img class="thumb" src="${S.images[r.id]}" data-zoom-r="${esc(r.id)}" alt="">` : `<button data-load="${esc(r.id)}">${t('Ver captura')}</button>`}</span>
      <div><div>${esc(r.read?.[0] || r.name || '')}${r.read?.[1] ? ` <span class="muted small">${t('vs')} ${esc(r.read[1])}</span>` : ''}</div><div class="muted small">${S.public ? '' : esc(r.nick || '') + ' '}${fmtDate(r.createdAt)}</div>${r.notes ? `<div>${esc(r.notes)}</div>` : ''}
      ${ctx.canEdit() || mine ? `<select data-move="${esc(r.id)}">${towerOptions(r.zone + '|' + r.towerId)}</select> <button class="danger" data-rdel="${esc(r.id)}">${t('Borrar')}</button>` : ''}</div></div>`;
  }).join('');
}

function bindZones(ctx) {
  const root = $('#main');
  root.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', async e => {
    const key = el.dataset.open;
    S.open = S.open === key ? null : key;
    draw(ctx);
    // abrir la torre carga sus capturas
    if (S.open) {
      const [z, id] = key.split('|');
      const miss = reportsOf(z, id).filter(r => !S.images[r.id]);
      if (miss.length) { await Promise.all(miss.map(async r => { S.images[r.id] = await ctx.store.getReportImage(ctx.clan.id, S.gid, r.id); })); draw(ctx); }
    }
  }));
  root.querySelectorAll('[data-edit-zone]').forEach(b => b.addEventListener('click', () => {
    const z = b.dataset.editZone, zd = S.zones[z];
    S.edit = { zone: z, image: zd.image, towers: zd.towers.map(tw => ({ ...tw })) }; draw(ctx);
    $('#main .card:has(#eSave)')?.scrollIntoView?.();
  }));
  root.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', async () => {
    S.images[b.dataset.load] = await ctx.store.getReportImage(ctx.clan.id, S.gid, b.dataset.load); draw(ctx);
  }));
  root.querySelectorAll('[data-zoom-r]').forEach(im => im.addEventListener('click', () => zoom(S.images[im.dataset.zoomR])));
  root.querySelectorAll('[data-move]').forEach(s => s.addEventListener('change', async () => {
    const r = S.reports.find(x => x.id === s.dataset.move); if (!s.value) return;
    const [zone, towerId] = s.value.split('|');
    const name = (S.zones[zone]?.towers || []).find(tw => tw.id === towerId)?.name || '';
    await ctx.store.updateReport(ctx.clan.id, S.gid, r.id, { zone, towerId, name });
    Object.assign(r, { zone, towerId, name }); S.open = zone + '|' + towerId; draw(ctx);
  }));
  root.querySelectorAll('[data-rdel]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm(t('¿Borrar esta captura?'))) return;
    await ctx.store.deleteReport(ctx.clan.id, S.gid, b.dataset.rdel);
    S.reports = S.reports.filter(x => x.id !== b.dataset.rdel); draw(ctx);
  }));
}

function zoom(src) {
  const lb = $('#lightbox'); if (!lb || !src) return;
  lb.innerHTML = `<img src="${src}" alt="">`; lb.hidden = false;
  lb.onclick = () => { lb.hidden = true; lb.innerHTML = ''; };
}

// ---------- página pública (link compartido, solo lectura, sin login) ----------
/** Muestra la GW de un link público ?g=código. */
export async function renderSharedIntel({ main, store, code }) {
  main().innerHTML = `<p class="muted">${t('Cargando…')}</p>`;
  const sh = await store.getShared(code).catch(e => { console.error(e); return null; });
  if (!sh || sh.expired) {
    main().innerHTML = `<div class="card"><h2>${t('Link no disponible')}</h2><p>${t(sh?.expired ? 'Este link venció. Pide uno nuevo a quien lo compartió.' : 'Este link no existe o se dejó de compartir.')}</p></div>`;
    return;
  }
  const ctx = { main, store, clan: { id: sh.clanId }, canEdit: () => false, isOwner: () => false, uid: () => null, state: { tab: 'intel' } };
  Object.assign(S, { public: true, clanId: sh.clanId, gwars: [sh.gw], gid: sh.gid, expiresAt: sh.expiresAt, pending: null, edit: null, open: null, images: {}, loaded: true });
  [S.zones, S.reports] = await Promise.all([store.getZones(sh.clanId, sh.gid), store.listReports(sh.clanId, sh.gid)]);
  draw(ctx);
}

function drawPublic(ctx) {
  const gw = S.gwars[0];
  const withInfo = z => (S.zones[z]?.towers || []).filter(tw => reportsOf(z, tw.id).length).length;
  ctx.main().innerHTML = `<div class="card"><h2 style="margin:0">${esc(gwTitle(gw))}</h2>
      <p class="muted">${t('Info enemiga · solo lectura · el link vence {d}', { d: fmtTime(S.expiresAt) })}</p></div>
    <div class="strip">${ZONES.map(z => { const n = S.zones[z]?.towers?.length || 0;
      return `<div><b>${n ? `${withInfo(z)}/${n}` : '–'}</b><span>${esc(zoneLabel(z))} · ${n ? t('torres con info') : t('sin mapa')}</span></div>`; }).join('')}</div>
    <div class="grid3 zones">${ZONES.map(z => zoneHtml(ctx, z)).join('')}</div><div id="lightbox" class="lightbox" hidden></div>`;
  bindZones(ctx);
}
