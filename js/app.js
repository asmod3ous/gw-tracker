import { createStore, clanKey } from './store.js';
import { mergeRows, normalizeName } from './parser.js';
import { matchPlayer, similarity, minScore } from './match.js';
import { computeKpis, MVP_WEIGHTS, MIN_VOLUME, MIN_DEF_VOLUME, SMOOTH_K, BEST_VOL } from './dashboard.js';
import { renderIntel, renderSharedIntel } from './intel.js';
import { seasonTableImage, kpiCardImage, downloadCanvas, copyCanvas, canCopyImage, canShareFiles, shareCanvas, fileSlug } from './share-image.js';
import { t, getLang, setLang, applyLang, observeLang, loadingHtml } from './i18n.js';
import { KEYS, PER_WEEK, sortSnapshots, seasonTable, weekTable, worstPlayer, lastSaturday, toCsv, previousSnapshot, defaultWeeks, guessWeekNo, retiredIn, entryWeeks, suggestWeeks, entryUndone, trimIconDigits, nextWeekNo, weeksBetween, reweekSnapshot, sameStatsGroups, mergePlayerSnapshots, topAttacks, suggestWeekNo, recalcSeason, defaultJoinWeek, joinWeekOf } from './stats.js';

// ---------- utilidades de UI ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = v => v == null ? '–' : (v * 100).toFixed(1).replace('.', getLang() === 'es' ? ',' : '.') + '%';
const main = () => $('#main');
function heat(v) { // rojo -> blanco -> verde, como la planilla
  if (v == null) return '';
  const t = Math.max(0, Math.min(1, v));
  const [r, g, b] = t < 0.5 ? [229, 83 + (t * 2) * 120, 75 + (t * 2) * 80] : [229 - (t - 0.5) * 2 * 166, 203 - (t - 0.5) * 2 * 18, 155 - (t - 0.5) * 2 * 75];
  return `background:rgba(${r | 0},${g | 0},${b | 0},.35)`;
}
const STAT_LABEL = { ow: 'W', od: 'D', ol: 'L', dw: 'W', dd: 'D', dl: 'L' };

// ---------- estado ----------
const state = { pre: null, comms: [], nick: null, glob: { admin: false, viewer: false }, allClans: [], store: null, user: null, clans: [], clan: null, players: [], snapshots: [], tab: 'season', review: null };

async function boot() {
  const sel = $('#lang'); sel.value = getLang();
  sel.onchange = () => { setLang(sel.value); renderWho?.(); if (state.user && state.clan) render(); applyLang(); };
  observeLang();
  state.store = await createStore();
  if (new URLSearchParams(location.search).has('public')) return renderPublic();
  const shared = new URLSearchParams(location.search).get('g');
  if (shared) { // link público de una GW (Info enemiga): solo lectura, sin login
    $('#tabs').hidden = true; $('#btnAuth').hidden = true; $('#clanSelect').hidden = true;
    return renderSharedIntel({ main, store: state.store, code: shared.replace(/[^A-Za-z0-9]/g, '').slice(0, 10) });
  }
  $('#mode').textContent = state.store.mode === 'local' ? 'Modo local (sin Firebase)' : '';
  state.store.onAuth(async user => {
    state.user = user;
    renderAuth();
    if (!user) return renderLogin();
    // mientras se lee el perfil y la lista de clanes, ya se van pidiendo los datos del último clan abierto
    const last = localStorage.getItem('gwt.clan');
    state.pre = last ? { id: last, p: fetchClan(last).catch(e => { console.error(e); return null; }) } : null;
    if (state.store.mode === 'firebase') {
      [state.nick, state.glob] = await Promise.all([
        state.store.registerProfile().catch(e => { console.error(e); return null; }), state.store.globalRole()]);
      renderDiag();
      if (!state.nick) return renderNickGate(); // el nick es obligatorio antes de entrar o pedir unirse a un clan
    }
    await loadClans();
  });
  $('#tabs').addEventListener('click', e => {
    const t = e.target.closest('button[data-tab]'); if (!t) return;
    state.tab = t.dataset.tab;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b === t));
    render();
  });
  $('#clanSelect').addEventListener('change', e => e.target.value === '__new' ? renderNoClan() : openClan(e.target.value));
}

const NICK_RE = /^[\p{L}\p{N}_.\- ]{2,20}$/u;
function nickError(n) {
  if (!n || n.includes('@') || !NICK_RE.test(n)) return 'Usa de 2 a 20 caracteres: letras, números, espacio, punto, guion o guion bajo (sin @).';
  return null;
}
/** Pantalla obligatoria: elegir un nick antes de usar la app. Es lo único que verán otros miembros. */
function renderNickGate() {
  $('#tabs').hidden = true; $('#clanSelect').hidden = true;
  main().innerHTML = `<div class="card" style="max-width:520px;margin:24px auto"><h2>Elige tu nick</h2>
    <p>Este nick es lo <b>único</b> que verán los demás miembros de tu clan. Tu nombre real y tu correo de Google son privados y no se muestran a otros miembros, dueños ni editores.</p>
    <div class="row"><input id="nickInput" maxlength="20" placeholder="Tu nick en el juego" autofocus><button class="primary" id="nickSave">Continuar</button></div>
    <p id="nickMsg" class="err-msg"></p></div>`;
  const go = async () => {
    const n = $('#nickInput').value.trim(), err = nickError(n);
    if (err) { $('#nickMsg').textContent = t(err); return; }
    $('#nickSave').disabled = true;
    try { await state.store.setNick(n); state.nick = n; renderWho(); await loadClans(); }
    catch (e) { console.error(e); $('#nickMsg').textContent = e.message; $('#nickSave').disabled = false; }
  };
  $('#nickSave').onclick = go;
  $('#nickInput').onkeydown = e => { if (e.key === 'Enter') go(); };
}

function renderDiag() {
  const g = state.glob, el = $('#diag');
  if (!el) return;
  if (state.store.mode !== 'firebase' || !state.user) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<summary>Diagnóstico de cuenta</summary><pre>proyecto: ${esc(g.project)}
correo: ${esc(g.email || state.user.email)}
UID de la app: ${esc(g.uid || state.user.uid)}
documento leído: ${esc(g.path)}
leído desde el servidor: ${g.fromServer ? 'sí' : 'no'}
admins existe: ${g.admin ? 'SÍ' : 'no'}
lector global: ${g.viewer ? 'sí' : 'no'}
error: ${esc(g.error || 'ninguno')}</pre>
<button id="diagRetry">Volver a comprobar</button>`;
  $('#diagRetry').onclick = async () => { state.store._g = null; state.glob = await state.store.globalRole(); renderWho(); renderDiag(); document.querySelector('#tabs [data-tab=admin]').hidden = !state.glob.admin; };
}
const ROLE_NAMES = { owner: 'Dueño', editor: 'Editor', viewer: 'Lector', pending: 'Pendiente' };
function renderWho() {
  if (state.store.mode === 'local') return;
  const g = state.glob;
  const acct = g.error ? ['Usuario (no pude leer tu rol: ' + g.error + '; ¿reglas sin publicar?)', 'bad']
    : g.admin ? ['Admin global', 'ok'] : g.viewer ? ['Lector global', 'warn'] : ['Usuario', ''];
  const c = state.clan;
  const mine = c && !state.clans.find(x => x.id === c.id)?.global;
  const clanRole = c ? (mine ? ROLE_NAMES[c.role] : 'solo lectura (acceso global)') : '';
  $('#user').title = 'UID: ' + (state.user?.uid || '');
  $('#user').innerHTML = `${esc(state.nick || '')} <span class="badge ${acct[1]}">${acct[0]}</span>` +
    (c ? ` <span class="badge">${esc(c.name)}: ${esc(clanRole)}</span>` : '');
}

function renderAuth() {
  const b = $('#btnAuth');
  if (state.store.mode === 'local') { b.hidden = true; return; }
  b.hidden = false;
  if (state.user) renderWho(); else $('#user').textContent = '';
  b.textContent = state.user ? 'Salir' : 'Entrar';
  b.onclick = () => state.user ? state.store.signOut() : state.store.signIn();
}

function renderLogin() {
  $('#tabs').hidden = true; $('#clanSelect').hidden = true;
  main().innerHTML = `<div class="card"><h2>Bienvenido</h2><p>Entra con tu cuenta de Google para ver o administrar tu clan.</p>
    <button class="primary" id="login">Entrar con Google</button></div>`;
  $('#login').onclick = () => state.store.signIn().catch(err => alert(err.message));
}

async function loadClans() {
  // todo en paralelo: cada lectura secuencial era un viaje más a Firebase con la pantalla en "Cargando…"
  const fb = state.store.mode === 'firebase';
  const [mine, all, comms] = await Promise.all([
    state.store.myClans(),
    state.glob.admin || state.glob.viewer ? state.store.listAllClans() : [],
    fb ? state.store.myCommunities().catch(e => { console.error(e); return []; }) : [],
  ]);
  if (fb) state.store.syncNick(mine).catch(console.error); // mantenimiento: no hace falta esperarlo
  state.comms = comms;
  // admins de comunidad: ven en solo lectura los clanes de su comunidad
  const commClans = state.glob.admin ? [] : await Promise.all(comms.map(cm => state.store.listCommunityClans(cm.id).catch(() => [])));
  state.clans = [...mine];
  for (const list of [all, ...commClans]) {
    const have = new Set(state.clans.map(c => c.id));
    state.clans.push(...list.filter(c => !have.has(c.id)).map(c => ({ ...c, role: 'viewer', global: true })));
  }
  document.querySelector('#tabs [data-tab=admin]').hidden = !state.glob.admin;
  document.querySelector('#tabs [data-tab=community]').hidden = !(state.glob.admin || state.comms.length);
  const join = new URLSearchParams(location.search).get('join');
  if (join && !state.clans.some(c => c.id === join)) return renderNoClan(join);
  const sel = $('#clanSelect');
  sel.innerHTML = state.clans.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') + '<option value="__new">+ Crear o unirse…</option>';
  sel.hidden = !state.clans.length;
  const last = localStorage.getItem('gwt.clan');
  const pick = state.clans.find(c => c.id === (join || last)) || state.clans[0];
  if (!pick) return renderNoClan();
  sel.value = pick.id;
  await openClan(pick.id);
}

function renderNoClan(code = '') {
  $('#tabs').hidden = true;
  main().innerHTML = `<div class="grid2">
    <div class="card"><h2>Crear clan</h2><p class="muted">Serás el dueño y podrás invitar a otros. Cada usuario puede crear un solo clan y no puede repetirse el nombre de otro clan.</p>
      <div class="row"><input id="newName" placeholder="Nombre del clan" maxlength="60"><button class="primary" id="create">Crear</button></div>
      <p class="muted">Si tu clan ya existe en la app, no lo crees de nuevo: pide el código al dueño y únete.</p><p id="createMsg" class="err-msg"></p></div>
    <div class="card"><h2>Unirme a un clan</h2><p class="muted">Pega el código que te pasó el dueño. Quedarás pendiente hasta que te acepte.</p>
      <div class="row"><input id="code" placeholder="Código del clan" value="${esc(code)}"><button id="join">Solicitar</button></div>
      <p id="joinMsg"></p></div></div>`;
  $('#create').onclick = async () => {
    const n = $('#newName').value.trim(); if (!n) return;
    const btn = $('#create'), msg = $('#createMsg');
    // evita clanes repetidos: compara sin mayúsculas ni tildes contra los clanes que ya ves
    const dup = state.clans.find(c => clanKey(c.name) === clanKey(n));
    if (dup) { msg.textContent = t('Ya existe el clan “{n}” en tu lista. Ábrelo desde el selector de arriba en vez de crear otro.', { n: dup.name }); return; }
    btn.disabled = true; msg.textContent = '';
    try {
      const id = await state.store.createClan(n);
      localStorage.setItem('gwt.clan', id);
      await loadClans();
    } catch (e) { console.error(e); msg.textContent = e.message; btn.disabled = false; }
  };
  $('#join').onclick = async () => {
    try {
      const role = await state.store.joinClan($('#code').value.trim());
      history.replaceState(null, '', location.pathname);
      if (['owner', 'editor', 'viewer'].includes(role)) { localStorage.setItem('gwt.clan', $('#code').value.trim()); return loadClans(); }
      $('#joinMsg').textContent = 'Solicitud enviada. Avisa al dueño del clan para que te acepte.';
    } catch (e) { $('#joinMsg').innerHTML = `<span class="err-msg">${esc(e.message)}</span>`; }
  };
}

/** Clan, jugadores y registros en paralelo. Jugadores/registros quedan en null si las reglas no dejan leerlos (solicitud pendiente). */
function fetchClan(id) {
  const s = state.store;
  return Promise.all([s.getClan(id), s.listPlayers(id).catch(() => null), s.listSnapshots(id).catch(() => null)]);
}

async function openClan(id) {
  localStorage.setItem('gwt.clan', id);
  const pre = state.pre?.id === id ? await state.pre.p : null;
  state.pre = null;
  const [clan, players, snapshots] = pre || await fetchClan(id);
  state.clan = clan;
  if (!['owner', 'editor', 'viewer'].includes(state.clan?.role)) {
    $('#tabs').hidden = true;
    main().innerHTML = `<div class="card"><h2>${esc(state.clan?.name || 'Clan')}</h2><p>Tu solicitud está pendiente. El dueño del clan debe aceptarte en la pestaña <b>Clan</b>. Cuando lo haga, verás el dashboard y las tablas de tu clan.</p><button id="retry">Volver a comprobar</button></div>`;
    $('#retry').onclick = () => loadClans();
    return;
  }
  if (players && snapshots) { state.players = players; state.snapshots = sortSnapshots(snapshots); }
  else await reloadData();
  $('#tabs').hidden = false;
  document.querySelector('#tabs [data-tab=upload]').hidden = !canEdit();
  renderWho();
  // al abrir un clan: tabla de temporada si ya hay datos; si no, a cargar capturas (solo quien puede editar)
  state.review = null;
  state.tab = state.snapshots.length || !canEdit() ? 'season' : 'upload';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  render();
}

async function reloadData() {
  const [players, snapshots] = await Promise.all([state.store.listPlayers(state.clan.id), state.store.listSnapshots(state.clan.id)]);
  state.players = players;
  state.snapshots = sortSnapshots(snapshots);
}
const canEdit = () => ['owner', 'editor'].includes(state.clan?.role);
const perWeek = () => state.clan?.settings?.attacksPerWeek ?? PER_WEEK;
const isOwner = () => state.clan?.role === 'owner';
const canManageRoles = () => isOwner() || !!state.clan?.manager;
const playerMap = () => Object.fromEntries(state.players.map(p => [p.id, p]));
const latestSnap = () => state.snapshots[state.snapshots.length - 1] || null;

function render() {
  ({ upload: renderUpload, season: renderSeason, weeks: renderWeeks, players: renderPlayers, clan: renderClan, community: renderCommunity, admin: renderAdmin, intel: renderIntelTab })[state.tab]();
}
function renderIntelTab() {
  return renderIntel({ main, state, store: state.store, clan: state.clan, canEdit, isOwner, uid: () => state.user?.uid || 'local' })
    .catch(e => { console.error(e); main().innerHTML = `<div class="card err-msg">${esc(e.message)}</div>`; });
}

// ---------- Cargar capturas ----------
function renderUpload() {
  if (state.review) return renderReview();
  main().innerHTML = `<div class="card">
    <h2>Cargar capturas de "Current Season"</h2>
    <p class="muted">En el juego: Guild War → registro → pestaña <b>Current Season</b>. Toma capturas haciendo scroll hasta ver a todos (no importa si se repiten jugadores entre fotos). También puedes pegar con Ctrl+V.</p>
    <label class="drop" id="drop">Arrastra aquí las imágenes o haz clic para elegirlas
      <input type="file" id="file" accept="image/*" multiple hidden></label>
    <div class="files" id="files"></div>
    <div class="row" style="margin-top:12px"><button class="primary" id="go" disabled>Leer capturas</button><span id="status" class="muted"></span></div>
  </div>`;
  const files = [];
  const add = list => { for (const f of list) if (f.type.startsWith('image/')) files.push(f); show(); };
  const show = () => {
    $('#files').innerHTML = files.map((f, i) => `<span class="f" id="f${i}">${esc(f.name || 'pegada ' + (i + 1))}</span>`).join('');
    $('#go').disabled = !files.length;
  };
  const drop = $('#drop');
  $('#file').onchange = e => add(e.target.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); };
  document.onpaste = e => { if (state.tab === 'upload' && !state.review) add([...e.clipboardData.files]); };
  $('#go').onclick = async () => {
    $('#go').disabled = true;
    const { readScreenshot } = await import('./ocr.js');
    const lists = [], warnings = [], diags = [];
    for (let i = 0; i < files.length; i++) {
      const el = $('#f' + i);
      const st = m => { $('#status').textContent = `Imagen ${i + 1}/${files.length}: ${m}`; };
      try {
        el.textContent += ' · leyendo…';
        const r = await readScreenshot(files[i], st);
        el.textContent = `${files[i].name || 'pegada'} · ${r.rows.length} jugadores`;
        lists.push(r.rows); diags.push(r.diag);
        r.warnings.forEach(w => warnings.push(`${files[i].name}: ${w}`));
      } catch (err) {
        console.error(err);
        diags.push({ file: files[i].name || '', error: String(err?.message || err) });
        el.innerHTML += ` <span class="err-msg">error: ${esc(err.message)}</span>`;
      }
    }
    $('#status').textContent = '';
    if (!lists.length) { // todas fallaron: se quedan los mensajes de error y el botón de diagnóstico
      $('#status').innerHTML = `<span class="err-msg">${t('No se pudo leer ninguna imagen.')}</span> <button id="diagBtn">${t('Copiar diagnóstico del OCR')}</button>`;
      $('#diagBtn').onclick = () => copyDiag(diags);
      $('#go').disabled = false; return;
    }
    buildReview(lists, warnings);
    state.review.diags = diags;
    renderReview();
  };
}

/** Copia al portapapeles un diagnóstico del OCR (tamaños, escala, texto leído por celda; sin datos personales). */
async function copyDiag(diags) {
  const { browserInfo } = await import('./ocr.js');
  const text = JSON.stringify({ app: 'gw-tracker', when: new Date().toISOString(), browser: browserInfo(), images: diags }, null, 1);
  try { await navigator.clipboard.writeText(text); alert(t('Diagnóstico copiado. Pégalo en el chat para que lo revisemos.')); }
  catch { prompt(t('Copia este diagnóstico:'), text); }
}

function buildReview(lists, warnings) {
  const players = state.players;
  // emparejar cada lectura con un jugador conocido, y unir duplicados entre capturas
  for (const list of lists) for (const r of list) r.match = matchPlayer(r.name, players);
  // 1) la misma lectura en varias capturas (mismo nombre normalizado) es la misma fila
  let rows = mergeRows(lists, r => normalizeName(r.name) ? 'n:' + normalizeName(r.name) : '');
  // 2) dos lecturas distintas que apuntan al mismo jugador: si los números cuadran es la misma persona leída
  //    distinto (se unen); si no, son dos personas y la más dudosa queda sin asignar para revisarla.
  rows = resolveCollisions(rows);
  // 3) nombres nuevos casi iguales con los mismos números = misma persona leída distinto
  const out = [];
  for (const r of rows) {
    const dup = out.find(o => !o.match.player && !r.match.player && similarity(o.name, r.name) >= 0.6 && KEYS.every(k => val(o, k) === val(r, k)));
    if (dup) { dup.seen = (dup.seen || 1) + 1; continue; }
    out.push(r);
  }
  const last = latestSnap();
  const settings = state.clan.settings || {};
  const items = out.map(r => ({
    thumb: r.thumb, ocrName: r.name, name: r.match.player?.name || r.name,
    playerId: r.match.player?.id || '', score: r.match.score, exact: r.match.exact,
    ambiguous: r.match.ambiguous?.name || null,
    rank: r.rank, seen: r.seen || 1, ocrIssues: r.issues,
    ow: r.off.w, od: r.off.d, ol: r.off.l, dw: r.def.w, dd: r.def.d, dl: r.def.l,
  }));
  // ¿temporada nueva? si la mayoría de los conocidos bajan respecto del último snapshot
  let season = last?.season || t('Temporada 1'), newSeason = false;
  if (last) {
    const known = items.filter(i => last.entries[i.playerId]);
    const drops = known.filter(i => KEYS.some(k => (i[k] ?? 0) < (last.entries[i.playerId][k] ?? 0)));
    if (known.length && drops.length / known.length > 0.5) { newSeason = true; season = nextSeasonName(last.season); }
  }
  const maxAtk = topAttacks(items.map(i => (i.ow ?? 0) + (i.od ?? 0) + (i.ol ?? 0)));
  const sameSeasonPrev = last && !newSeason;
  const perWeek = settings.attacksPerWeek ?? PER_WEEK;
  const weekByData = guessWeekNo(maxAtk, perWeek);
  // semana de la temporada: la siguiente a la última cargada, o (si es la primera carga) estimada por el máximo de ataques
  // (si pasó más de una semana desde la última carga, se cuentan por la fecha: no se pierde el correlativo)
  const date = lastSaturday();
  // con registro anterior: la semana que dicen los ataques (63 ÷ 9 = 7) aunque se hayan saltado cargas; si no, la fecha
  const weekNo = sameSeasonPrev ? suggestWeekNo(last, date, weekByData) : weekByData;
  state.review = { items, warnings, newSeason, date, season, weekNo, weekByData, maxAtk, weekGuessed: !sameSeasonPrev, weekManual: false, perWeek };
  fixImplausible(items);
}
/** ¿Los números de dos lecturas son compatibles (difieren como mucho en una casilla)? */
function compatibleRows(a, b) {
  let diff = 0;
  for (const s of ['off', 'def']) for (const x of ['w', 'd', 'l']) if (a[s][x] != null && b[s][x] != null && a[s][x] !== b[s][x]) diff++;
  return diff <= 1;
}
/** Resuelve filas que el emparejamiento difuso mandó al mismo jugador (ver buildReview). */
function resolveCollisions(rows) {
  const byPlayer = new Map();
  for (const r of rows) if (r.match.player) byPlayer.set(r.match.player.id, [...(byPlayer.get(r.match.player.id) || []), r]);
  const drop = new Set();
  for (const group of byPlayer.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (b.match.exact - a.match.exact) || (b.match.score - a.match.score) || ((b.seen || 1) - (a.seen || 1)));
    const keep = group[0];
    for (const r of group.slice(1)) {
      if (compatibleRows(keep, r)) {
        const differs = ['off', 'def'].some(s => ['w', 'd', 'l'].some(x => r[s][x] != null && keep[s][x] != null && keep[s][x] !== r[s][x]));
        for (const s of ['off', 'def']) for (const x of ['w', 'd', 'l']) if (keep[s][x] == null) keep[s][x] = r[s][x];
        if (differs && !keep.issues.includes('Lecturas distintas entre capturas')) keep.issues = [...keep.issues, 'Lecturas distintas entre capturas'];
        keep.seen = (keep.seen || 1) + (r.seen || 1);
        drop.add(r);
      } else {
        const who = r.match.player.name;
        r.match = { player: null, score: r.match.score, exact: false, ambiguous: null };
        r.issues = [...r.issues, `Se parece a ${who}, pero ${who} ya está en otra fila con otros números: ¿es otro jugador? Elige en "Jugador"`];
      }
    }
  }
  return rows.filter(r => !drop.has(r));
}
const ATK = ['ow', 'od', 'ol'];
/** Ataques de la fila en este periodo (acumulado actual − acumulado del registro anterior). */
function atkDeltaOf(it, prev) {
  const p = it.rebase ? null : prev?.entries?.[it.playerId];
  return ATK.reduce((s, k) => s + (it[k] ?? 0) - (p ? (p[k] ?? 0) : 0), 0);
}
/**
 * Si una fila tiene más ataques que fichas, casi siempre es el ícono leído como dígitos ("806" en vez de "6").
 * Prueba quitar esos dígitos en W/D/L de ataque; si cuadra, corrige y lo deja anotado para revisar.
 */
function fixImplausible(items) {
  const prev = prevSnapForReview();
  for (const it of items) {
    // sin registro anterior el acumulado puede ser de toda la temporada (puede estar desde la semana 1): ese es el tope
    const poss = (prev && !prev.entries?.[it.playerId] ? state.review.weekNo : itemWeeks(it, prev)) * state.review.perWeek;
    const excess = atkDeltaOf(it, prev) - poss;
    if (excess <= 0) continue;
    const p = prev?.entries?.[it.playerId];
    const cands = ATK.filter(k => String(it[k] ?? '').length > 1).sort((a, b) => (it[b] ?? 0) - (it[a] ?? 0));
    for (const k of cands) {
      const before = p ? (p[k] ?? 0) : 0;
      const fixed = trimIconDigits(it[k], before, it[k] - excess);
      if (fixed == null) continue;
      it.ocrIssues = [...(it.ocrIssues || []), `Ataque ${k.slice(1).toUpperCase()}: el OCR leyó ${it[k]}, corregido a ${fixed} (ícono leído como número). Compara con la miniatura`];
      it[k] = fixed;
      break;
    }
  }
}
const val = (r, k) => ({ ow: r.off.w, od: r.off.d, ol: r.off.l, dw: r.def.w, dd: r.def.d, dl: r.def.l })[k];
function nextSeasonName(s) { const m = String(s).match(/^(.*?)(\d+)\s*$/); return m ? m[1] + (+m[2] + 1) : s + ' 2'; }

function prevSnapForReview() {
  const R = state.review;
  return previousSnapshot(state.snapshots, { date: R.date, season: R.season });
}
/** Semanas activas de una fila: la que puso el usuario, o las del intervalo desde el snapshot anterior. */
function itemWeeks(it, prev) { return autoWeeks(it, prev).weeks; }
/** No hechos automáticos de una fila de la revisión: fichas de sus semanas menos ataques hechos en el periodo. */
function autoUndone(it, prev) {
  return Math.max(0, state.review.perWeek * itemWeeks(it, prev) - atkDeltaOf(it, prev));
}
const itemUndone = (it, prev) => it.undone ?? autoUndone(it, prev);
const atkOfItem = it => ATK.reduce((s, k) => s + (it[k] ?? 0), 0);
/** Fila sin registro anterior (línea base o recién llegado): sus semanas salen de "Desde sem.". */
const isFresh = (it, prev) => !it.rebase && !prev?.entries?.[it.playerId];
/**
 * Semana de entrada de una fila sin registro anterior: la marcada a mano o, por defecto, el inicio del periodo
 * (lo que le falte cuenta como no hecho, nunca se supone que entró después). Si sus ataques no caben, la más
 * tardía que permiten. byAttacks = sugerencia "entró cuando sus ataques lo dicen", solo si se elige.
 */
function joinInfo(it, prev) {
  const R = state.review;
  const d = defaultJoinWeek(atkOfItem(it), R.weekNo, prev?.weekNo ?? 0, R.perWeek);
  const set = it.joinWeek != null && it.joinWeek !== '';
  const week = set ? Math.min(R.weekNo, Math.max(1, +it.joinWeek | 0)) : d.week;
  return { ...d, week, set };
}
/** Semanas: intervalo completo para quien ya estaba; desde su semana de entrada para quien no tiene registro anterior. */
function autoWeeks(it, prev) {
  const R = state.review;
  if (it.rebase) return { weeks: R.weekNo, suspect: false }; // base rehecha: toda la temporada
  if (!isFresh(it, prev)) return { weeks: defaultWeeks(R.weekNo, prev), suspect: false };
  const j = joinInfo(it, prev);
  return { weeks: R.weekNo - j.week + 1, suspect: !j.set && j.byAttacks > j.week };
}

function reviewIssues(it, prev) {
  const iss = [];
  for (const t of it.ocrIssues || []) iss.push(['warn', t]);
  if (!it.playerId) iss.push(['warn', 'Jugador nuevo']);
  else if (!it.exact) iss.push(['warn', `Parecido a ${playerMap()[it.playerId]?.name} (${Math.round(it.score * 100)}%)`]);
  if (it.playerId && it.ambiguous) iss.push(['warn', `También se parece a ${it.ambiguous}: confirma el jugador`]);
  if ([...(it.name || '')].length < 3) iss.push(['bad', 'Nombre muy corto: probablemente mal leído']);
  else if (/\s|[^\p{L}\p{N}_\-.]/u.test(it.name)) iss.push(['warn', 'El nombre tiene espacios o símbolos: revisa la lectura']);
  if (it.sameAs) iss.push(['warn', `Mismos números que ${it.sameAs}: ¿fila repetida o nombre cruzado? Compara con la miniatura`]);
  if (it.maybe) iss.push(['warn', it.maybeByNumbers ? `¿Es ${it.maybe}? Nombre mal leído o cambio de nick: estaba en el registro anterior, no aparece y sus números cuadran` : `¿Es ${it.maybe}? Estaba en el registro anterior y no aparece en esta carga`]);
  if (KEYS.some(k => it[k] == null || it[k] === '')) iss.push(['bad', 'Faltan números']);
  const p = prev?.entries?.[it.playerId];
  if (it.rebase) iss.push(['ok', `Su dato del ${prev?.date} estaba mal: esta carga es su nueva base (semanas 1 a ${state.review.weekNo})`]);
  else if (p && KEYS.some(k => (it[k] ?? 0) < (p[k] ?? 0))) iss.push(['bad', 'Baja vs semana anterior']);
  const atkDelta = atkDeltaOf(it, prev);
  const poss = itemWeeks(it, prev) * state.review.perWeek;
  const aw = autoWeeks(it, prev);
  if (isFresh(it, prev)) {
    const j = joinInfo(it, prev);
    if (j.set) iss.push(['ok', `Desde la semana ${j.week}`]);
    else if (j.forced) iss.push(['warn', `Sus ${atkDelta} ataques no caben en el periodo: está al menos desde la semana ${j.week}. Si estaba desde antes, cambia "Desde sem." (lo que falte cuenta como no hecho)`]);
    else if (aw.suspect && it.undone == null) iss.push(['warn', `Desde la semana ${j.week} le faltan ${autoUndone(it, prev)} ataques y cuentan como no hechos. Si entró después, marca su semana (según sus ataques, la ${j.byAttacks}); si en la miniatura tiene más, el OCR perdió un dígito`]);
    else if (prev) iss.push(['warn', `No estaba en el registro anterior: cuenta desde la semana ${j.week}`]);
  }
  if (!it.playerId && /[0OIl|1]/.test(it.name)) iss.push(['warn', 'Revisa el nombre: el OCR confunde 0/O y 1/l/I']);
  if (atkDelta > poss) iss.push(['bad', `Más ataques (${atkDelta}) que fichas (${poss}): revisa la semana`]);
  else if (itemUndone(it, prev) > 0) iss.push(['ok', `${itemUndone(it, prev)} no hechos (cuentan como derrota)`]);
  if (it.seen > 1) iss.push(['ok', `En ${it.seen} capturas`]);
  return iss;
}

function renderReview() {
  const R = state.review;
  const prev = prevSnapForReview();
  const pm = playerMap();
  const opts = sel => `<option value="">➕ Nuevo jugador</option>` + [...state.players].sort((a, b) => a.name.localeCompare(b.name))
    .map(p => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  const present = new Set(R.items.map(i => i.playerId).filter(Boolean));
  const missingIds = prev ? Object.keys(prev.entries).filter(pid => !present.has(pid)) : [];
  const missing = missingIds.map(pid => pm[pid]?.name || prev.entries[pid].name);
  // validaciones cruzadas entre filas
  for (const it of R.items) { it.sameAs = null; it.maybe = null; it.maybeId = null; it.maybeByNumbers = false; }
  for (const g of sameStatsGroups(R.items)) for (const it of g) it.sameAs = g.filter(x => x !== it).map(x => x.name).join(', ');
  // fila nueva: ¿es alguien que falta? por nombre parecido o, si no, por números (cambio de nick: los suyos no bajan
  // y los ataques nuevos caben en el periodo). Solo se sugiere si un único jugador cuadra.
  const interval = defaultWeeks(R.weekNo, prev);
  for (const it of R.items) if (!it.playerId && missingIds.length) {
    const best = missingIds.map((pid, k) => [pid, missing[k], similarity(it.name, missing[k])]).sort((a, b) => b[2] - a[2])[0];
    if (best[2] >= 0.5) { it.maybeId = best[0]; it.maybe = best[1]; continue; }
    const fits = missingIds.filter(pid => { const e = prev.entries[pid]; const d = atkOfItem(it) - ATK.reduce((s, k) => s + (e[k] ?? 0), 0);
      return KEYS.every(k => (it[k] ?? 0) >= (e[k] ?? 0)) && d <= interval * R.perWeek && atkOfItem(e) > 0; });
    if (fits.length === 1) { it.maybeId = fits[0]; it.maybe = pm[fits[0]]?.name || prev.entries[fits[0]].name; it.maybeByNumbers = true; }
  }
  const badPrev = prev ? R.items.filter(it => !it.rebase && prev.entries?.[it.playerId] && (atkDeltaOf(it, prev) > itemWeeks(it, prev) * R.perWeek || KEYS.some(k => (it[k] ?? 0) < (prev.entries[it.playerId][k] ?? 0)))) : [];
  const fewAtk = R.items.filter(it => it.undone == null && autoWeeks(it, prev).suspect).length;
  const newcomers = prev ? R.items.filter(it => !prev.entries?.[it.playerId]).length : 0;
  const dateGap = prev ? weeksBetween(prev.date, R.date) : null;
  // una tarjeta por fila: se lee bien en celular y en pantallas angostas (grilla que se acomoda al ancho)
  const cards = R.items.map((it, i) => {
    const iss = reviewIssues(it, prev);
    const p = prev?.entries?.[it.playerId];
    const cls = iss.some(x => x[0] === 'bad') ? 'err' : iss.some(x => x[0] === 'warn') ? 'flag' : '';
    if (R.onlyIssues && !cls) return '';
    const num = (k, lab) => `<label class="n"><span>${lab}</span><input type="number" inputmode="numeric" min="0" data-i="${i}" data-k="${k}" value="${it[k] ?? ''}">` +
      (p ? `<span class="prev" title="antes ${p[k] ?? 0}">Δ ${(it[k] ?? 0) - (p[k] ?? 0)} <i>antes ${p[k] ?? 0}</i></span>` : '') + `</label>`;
    const j = isFresh(it, prev) ? joinInfo(it, prev) : null;
    return `<article class="rc ${cls}">
      ${it.thumb ? `<img class="thumb" src="${it.thumb}" alt="">` : ''}
      <div class="rc-id">
        <label class="f">Nombre<input class="name" data-i="${i}" data-k="name" value="${esc(it.name)}"><span class="prev">OCR: ${esc(it.ocrName)}</span></label>
        <label class="f">Jugador<select data-i="${i}" data-k="playerId">${opts(it.playerId)}</select></label>
        <button class="danger del" data-del="${i}" title="Quitar fila" aria-label="Quitar fila">✕</button>
      </div>
      <div class="rc-nums">
        <div class="grp"><b>Ataque</b>${num('ow', 'W')}${num('od', 'D')}${num('ol', 'L')}</div>
        <div class="grp"><b>Defensa</b>${num('dw', 'W')}${num('dd', 'D')}${num('dl', 'L')}</div>
      </div>
      <div class="rc-meta">
        <label class="f">Rango<input type="number" inputmode="numeric" data-i="${i}" data-k="rank" value="${it.rank ?? ''}"></label>
        <label class="f">No hechos<input type="number" inputmode="numeric" min="0" max="60" data-i="${i}" data-k="undone" value="${it.undone ?? ''}" placeholder="${autoUndone(it, prev)}" ${autoWeeks(it, prev).suspect && it.undone == null ? 'class="dubious"' : ''} title="No hechos. Vacío = automático (${autoUndone(it, prev)})"></label>
        ${j ? `<label class="f join">Desde sem.<input type="number" inputmode="numeric" min="1" max="${R.weekNo}" data-i="${i}" data-k="joinWeek" value="${j.set ? j.week : ''}" placeholder="${j.week}" title="Semana en que entró al clan. Vacío = ${j.week}${j.forced ? ' (lo mínimo según sus ataques)' : ' (inicio del periodo: lo que falte cuenta como no hecho)'}"></label>` : ''}
      </div>
      <div class="rc-iss">${iss.map(([c, t]) => `<span class="badge ${c}">${esc(t)}</span>`).join('')}</div>
      <div class="rc-act">${p ? `<button class="sm" data-rebase="${i}" title="Si el registro anterior de este jugador estaba mal leído: no se borra, pero se ignora y esta carga cuenta como su acumulado de toda la temporada">${it.rebase ? 'Deshacer base nueva' : 'Registro anterior mal: usar esta como base'}</button>` : ''}${j && j.byAttacks !== j.week ? `<button data-join="${i}" title="Marca que entró cuando sus ataques lo indican: sin no hechos antes de esa semana">Entró en sem. ${j.byAttacks}</button>` : ''}${it.maybeId ? `<button data-assign="${i}">Es ${esc(it.maybe)}</button>` : ''}</div>
    </article>`;
  }).join('');
  const nIssues = R.items.filter(it => reviewIssues(it, prev).some(x => x[0] !== 'ok')).length;
  main().innerHTML = `<div class="card">
    <h2>Revisar antes de guardar</h2>
    ${R.warnings.map(w => `<p class="err-msg">${esc(w)}</p>`).join('')}
    ${R.items.some(i => KEYS.some(k => i[k] == null)) ? `<p class="err-msg">${t('Algunas filas no se leyeron bien. Compara con la miniatura de cada fila y escribe los números que falten.')} <button id="diagBtn">${t('Copiar diagnóstico del OCR')}</button></p>` : ''}
    ${R.newSeason ? `<p class="badge warn">La mayoría de los números bajaron: parece una temporada nueva.</p>` : ''}
    <div class="row">
      <label class="f">Fecha (sábado)<input type="date" id="rDate" value="${esc(R.date)}"></label>
      <label class="f">Temporada<input id="rSeason" value="${esc(R.season)}" maxlength="40"></label>
      <label class="f">Semana de la temporada<input type="number" id="rWeek" min="1" max="60" value="${R.weekNo}" style="width:90px"></label>
      <span class="muted">${prev ? `Comparando con ${esc(prev.date)} (semana ${prev.weekNo ?? '?'}). Esta carga suma ${R.weekNo - (prev.weekNo ?? 0)} semana(s).`
        : `Primera carga de la temporada: se guarda como <b>línea base acumulada</b> de las semanas 1 a ${R.weekNo}, sin diferencial semanal. Los ataques posibles son ${R.perWeek} × ${R.weekNo} = ${R.perWeek * R.weekNo}.`}</span>
    </div>
    ${R.weekGuessed ? `<p class="muted">Semana estimada con el máximo de ataques de las capturas (${R.maxAtk} ÷ ${R.perWeek}). Corrígela si no es la semana real.</p>` : ''}
    ${prev && !R.weekManual && !R.newSeason && R.weekNo === R.weekByData && R.weekNo !== nextWeekNo(prev, R.date) ? `<p class="muted">Semana según los ataques: quien hizo todos tiene ${R.maxAtk} (${R.maxAtk} ÷ ${R.perWeek} → semana ${R.weekNo}). Por la fecha sería la ${nextWeekNo(prev, R.date)}. Corrígela si no es la semana real.</p>` : ''}
    ${R.weekNo - (prev?.weekNo ?? 0) < 1 ? `<p class="err-msg">La semana debe ser mayor que la del registro anterior (${prev?.weekNo}).</p>` : ''}
    ${prev && dateGap != null && dateGap !== R.weekNo - (prev.weekNo ?? 0) && (R.weekManual || R.weekNo !== R.weekByData) ? `<p class="err-msg">Entre ${esc(prev.date)} y ${esc(R.date)} hay ${dateGap} semana(s), pero esta carga suma ${R.weekNo - (prev.weekNo ?? 0)}. Si te falta una semana de capturas, pon el número de semana real: el periodo cubrirá las semanas sin capturas y las fichas cuadrarán.</p>` : ''}
    ${prev && R.weekNo - (prev.weekNo ?? 0) > 1 ? `<p class="badge warn">Esta carga cubre ${R.weekNo - (prev.weekNo ?? 0)} semanas (de la ${(prev.weekNo ?? 0) + 1} a la ${R.weekNo}): fichas posibles ${R.perWeek} × ${R.weekNo - (prev.weekNo ?? 0)}.</p>` : ''}
    ${R.items.length >= 6 && fewAtk >= Math.max(3, R.items.length * 0.25) ? `<p class="err-msg">${fewAtk} jugadores tienen muy pocos ataques para el periodo. Si en el juego tienen más, el OCR perdió dígitos o la captura no es de la pestaña Current Season (2 o 3 ataques es lo de una sola guerra): compara cada uno con su miniatura antes de guardar.</p>` : ''}
    ${R.items.length >= 6 && newcomers >= Math.max(3, R.items.length * 0.25) ? `<p class="err-msg">${newcomers} filas no se reconocieron como jugadores del registro anterior. Puede que los nombres estén mal leídos: asígnalos en la columna "Jugador" para no crear jugadores duplicados.</p>` : ''}
    ${badPrev.length ? `<p class="err-msg">${badPrev.length} jugador(es) no cuadran con el registro anterior (${esc(badPrev.slice(0, 8).map(i => i.name).join(', '))}). Si ese registro estaba mal leído, usa esta carga como su nueva base: el registro anterior no se borra. <button id="rebaseAll">Usar como base para esos ${badPrev.length}</button></p>` : ''}
    ${missing.length ? `<p class="badge warn">No aparecen en estas capturas y se marcarán como retirados: ${missing.map(esc).join(', ')}</p>` : ''}
  </div>
  <div class="row rc-filter"><label><input type="checkbox" id="onlyIssues" ${R.onlyIssues ? 'checked' : ''}> ${t('Solo las que tienen avisos ({n} de {m})', { n: nIssues, m: R.items.length })}</label></div>
  <div class="rcards">${cards || `<p class="muted">${t('Ninguna fila tiene avisos.')}</p>`}</div>
  <div class="row savebar"><button class="primary" id="save">Guardar ${R.items.length} jugadores</button><button id="cancel">Descartar</button><span id="saveMsg"></span></div>`;

  main().onchange = e => {
    const t = e.target;
    if (t.id === 'rDate') {
      R.date = t.value;
      const p = prevSnapForReview();
      if (p && !R.weekManual && !R.newSeason) R.weekNo = suggestWeekNo(p, R.date, R.weekByData);
      return renderReview();
    }
    if (t.id === 'rSeason') { R.season = t.value.trim(); return renderReview(); }
    if (t.id === 'onlyIssues') { R.onlyIssues = t.checked; return renderReview(); }
    if (t.id === 'rWeek') { R.weekNo = Math.max(1, +t.value | 0); R.weekGuessed = false; R.weekManual = true; return renderReview(); }
    if (t.dataset.i == null) return;
    const it = R.items[+t.dataset.i], k = t.dataset.k;
    if (k === 'name') it.name = t.value.trim();
    else if (k === 'playerId') assignItem(it, t.value);
    else if (k === 'joinWeek') it.joinWeek = t.value === '' ? null : Math.max(1, parseInt(t.value, 10) || 1);
    else it[k] = t.value === '' ? null : Math.max(0, parseInt(t.value, 10));
    renderReview();
  };
  main().onclick = e => {
    const rb = e.target.closest('[data-rebase]');
    if (rb) { const it = R.items[+rb.dataset.rebase]; it.rebase = !it.rebase; it.undone = null; return renderReview(); }
    const jb = e.target.closest('[data-join]');
    if (jb) { const it = R.items[+jb.dataset.join]; it.joinWeek = joinInfo(it, prevSnapForReview()).byAttacks; it.undone = null; return renderReview(); }
    const as = e.target.closest('[data-assign]');
    if (as) { const it = R.items[+as.dataset.assign]; assignItem(it, it.maybeId); return renderReview(); }
    if (e.target.id === 'rebaseAll') { for (const it of badPrev) { it.rebase = true; it.undone = null; } return renderReview(); }
    const d = e.target.closest('[data-del]');
    if (d) { R.items.splice(+d.dataset.del, 1); renderReview(); }
  };
  if ($('#diagBtn')) $('#diagBtn').onclick = () => copyDiag(R.diags || []);
  $('#cancel').onclick = () => { state.review = null; main().onchange = main().onclick = null; renderUpload(); };
  $('#save').onclick = saveReview;
}

/** Asigna una fila a un jugador (o a uno nuevo con ''): el nombre leído quedará como alias al guardar. */
function assignItem(it, pid) {
  it.playerId = pid || ''; it.exact = true; it.rebase = false; it.joinWeek = null;
  if (pid) it.name = playerMap()[pid].name;
}
async function saveReview() {
  const R = state.review;
  const prev = prevSnapForReview();
  const msg = $('#saveMsg');
  if (R.items.some(it => KEYS.some(k => it[k] == null))) { msg.innerHTML = '<span class="err-msg">Completa los números que faltan.</span>'; return; }
  if (R.weekNo - (prev?.weekNo ?? 0) < 1) { msg.innerHTML = '<span class="err-msg">La semana debe ser mayor que la del registro anterior.</span>'; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(R.date) || !R.season) { msg.innerHTML = '<span class="err-msg">Revisa fecha y temporada.</span>'; return; }
  const over = R.items.filter(it => atkDeltaOf(it, prev) > itemWeeks(it, prev) * R.perWeek);
  if (over.length) { msg.innerHTML = `<span class="err-msg">${esc(t('Hay jugadores con más ataques que fichas en el periodo: {n}. Corrige los números (o la semana) antes de guardar.', { n: over.map(i => i.name).join(', ') }))}</span>`; return; }
  const drops = prev ? R.items.filter(it => { const p = !it.rebase && prev.entries?.[it.playerId]; return p && KEYS.some(k => (it[k] ?? 0) < (p[k] ?? 0)); }) : [];
  if (drops.length && !confirm(t('{n} jugador(es) tienen números menores que en el registro anterior ({who}). Los acumulados de la temporada no pueden bajar: casi siempre es un error de lectura o de captura. ¿Guardar igual?', { n: drops.length, who: drops.slice(0, 8).map(i => i.name).join(', ') }))) return;
  const noName = R.items.filter(it => !it.playerId && [...(it.name || '')].length < 2);
  if (noName.length) { msg.innerHTML = `<span class="err-msg">${esc(t('Hay {n} fila(s) sin nombre: escríbelo o elige el jugador.', { n: noName.length }))}</span>`; return; }
  const newKeys = R.items.filter(it => !it.playerId).map(it => normalizeName(it.name));
  if (new Set(newKeys).size !== newKeys.length) { msg.innerHTML = `<span class="err-msg">${esc(t('Dos filas nuevas tienen el mismo nombre: se crearían jugadores duplicados.'))}</span>`; return; }
  const ids = R.items.map(i => i.playerId).filter(Boolean);
  if (new Set(ids).size !== ids.length) { msg.innerHTML = '<span class="err-msg">Hay dos filas asignadas al mismo jugador.</span>'; return; }
  if (state.snapshots.some(s => s.date === R.date) && !confirm(t('Ya existe un registro del {d}. ¿Reemplazarlo?', { d: R.date }))) return;
  $('#save').disabled = true; msg.textContent = 'Guardando…';
  try {
    const cid = state.clan.id, pm = playerMap();
    const entries = {};
    for (const it of R.items) {
      let pid = it.playerId;
      if (!pid) pid = await state.store.savePlayer(cid, { name: it.name, aliases: it.ocrName && it.ocrName !== it.name ? [it.ocrName] : [] });
      else {
        const p = pm[pid];
        // recordar la lectura OCR como alias para emparejar mejor la próxima vez
        const known = [p.name, ...(p.aliases || [])].map(normalizeName);
        const extra = [it.ocrName, it.name].filter(n => n && !known.includes(normalizeName(n)));
        if (extra.length || it.name !== p.name)
          await state.store.savePlayer(cid, { ...p, name: it.name, aliases: [...new Set([...(p.aliases || []), ...extra.filter(n => n !== it.name)])].slice(-20) });
      }
      entries[pid] = { name: it.name, rank: it.rank ?? null, weeks: itemWeeks(it, prev), undone: itemUndone(it, prev), ...Object.fromEntries(KEYS.map(k => [k, it[k]])), ...(it.rebase && prev?.entries?.[pid] ? { rebase: true } : {}),
        ...(isFresh(it, prev) ? { joinWeek: joinInfo(it, prev).week } : {}), ...(it.undone != null ? { undoneManual: true } : {}) };
    }
    const snap = { date: R.date, season: R.season, weekNo: R.weekNo, possibleAttacks: R.perWeek * (R.weekNo - (prev?.weekNo ?? 0)), entries };
    await state.store.saveSnapshot(cid, snap);
    // retirados: estaban en el registro anterior y ya no aparecen; los presentes quedan activos
    for (const pid of retiredIn(snap, prev)) if (pm[pid]?.active !== false) await state.store.savePlayer(cid, { ...pm[pid], active: false });
    for (const pid of Object.keys(entries)) if (pm[pid] && pm[pid].active === false) await state.store.savePlayer(cid, { ...pm[pid], active: true });
    state.review = null; main().onchange = main().onclick = null;
    await reloadData();
    state.tab = 'weeks'; weekSel = snap.date; // mostrar el registro recién guardado
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === 'weeks'));
    render();
  } catch (e) {
    console.error(e); msg.innerHTML = `<span class="err-msg">${esc(e.message)}</span>`; $('#save').disabled = false;
  }
}

// ---------- Tablas (temporada / semana) ----------
let sortBy = { key: 'atkWr', dir: -1 };
const sortRows = rows => [...rows].sort((a, b) => {
  const x = a[sortBy.key], y = b[sortBy.key];
  return (typeof x === 'string' ? x.localeCompare(y) : (x ?? -1) - (y ?? -1)) * sortBy.dir || (b.atk - a.atk);
});
function statsTable(rows, { flags = false, editWeeks = false, editStats = false } = {}) {
  const cols = [['name', 'Jugador', 'l'], ['rank', 'Rango'], ['weeks', 'Sem.'], ['ow', 'W'], ['od', 'D'], ['ol', 'L'], ['undone', 'No hechos'],
    ['dw', 'W'], ['dd', 'D'], ['dl', 'L'], ['atkWr', 'WR ataque'], ['defWr', 'WR defensa'], ['atk', 'Ataques'], ['participation', 'Participación']];
  const s = sortRows(rows);
  const worst = worstPlayer(rows);
  return `<div class="tablewrap"><table class="stats">
    <thead><tr><th></th><th></th><th></th><th colspan="4" class="grp">Ataques</th><th colspan="3" class="grp">Defensas</th><th colspan="4"></th>${flags ? '<th></th>' : ''}</tr>
    <tr>${cols.map(([k, t, c]) => `<th class="${c || ''}" data-sort="${k}">${t}${sortBy.key === k ? (sortBy.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('')}${flags ? '<th></th>' : ''}</tr></thead>
    <tbody>${s.map(r => `<tr class="${r === worst ? 'worst' : ''}">
      <td class="l">${esc(r.name)}${r.retired ? ' <span class="badge bad">Retirado</span>' : ''}${r.joined ? ` <span class="badge warn" title="Entró el ${esc(r.joined)}">Nuevo</span>` : ''}</td><td>${r.rank != null ? 'S.Rank.' + r.rank : ''}</td><td>${r.weeks ?? ''}</td>
      ${['ow', 'od', 'ol'].map(k => `<td>${statCell(r, k, editStats)}</td>`).join('')}<td>${editWeeks ? `<input type="number" min="0" max="99" data-upid="${esc(r.pid)}" value="${r.undone}" style="width:48px" title="No hechos (editable)">` : r.undone}</td>${['dw', 'dd', 'dl'].map(k => `<td>${statCell(r, k, editStats)}</td>`).join('')}
      <td style="${heat(r.atkWr)}">${pct(r.atkWr)}</td><td style="${heat(r.defWr)}">${pct(r.defWr)}</td><td>${r.atk}</td>
      <td style="${heat(r.participation)}">${pct(r.participation)}</td>
      ${flags ? `<td class="l">${(r.flags || []).map(f => `<span class="badge ${f === 'baja' ? 'bad' : f === 'rebase' ? 'ok' : 'warn'}" ${f === 'rebase' ? 'title="Su registro anterior estaba mal leído (o no tenía): esta carga es su acumulado de toda la temporada"' : ''}>${f === 'baja' ? 'Número bajó' : f === 'rebase' ? 'Base corregida' : 'Nuevo'}</span>`).join('')}</td>` : ''}
    </tr>`).join('')}</tbody></table></div>`;
}
const statCell = (r, k, edit) => edit && !r.retired
  ? `<input type="number" min="0" max="999" data-spid="${esc(r.pid)}" data-k="${k}" value="${r[k]}" style="width:48px" title="Corregir (valor de esta semana)">` : r[k];
function worstCard(rows, title) {
  const w = worstPlayer(rows);
  if (!w) return '';
  return `<div class="card worst"><b>${title}:</b> ${esc(w.name)} · ${w.rank != null ? 'S.Rank.' + w.rank : ''} ·
    ataque ${w.ow}/${w.od}/${w.ol} (${w.undone} no hechos) · defensa ${w.dw}/${w.dd}/${w.dl} · winrate ${pct(w.atkWr)}</div>`;
}
function bindSort(rerender) {
  main().querySelectorAll('th[data-sort]').forEach(th => th.onclick = () => {
    const k = th.dataset.sort;
    sortBy = { key: k, dir: sortBy.key === k ? -sortBy.dir : (k === 'name' ? 1 : -1) };
    rerender();
  });
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
  a.download = name; a.click();
}
const empty = () => `<div class="card"><p>Aún no hay registros. ${canEdit() ? 'Ve a <b>Cargar capturas</b>.' : ''}</p></div>`;

let seasonSel = null;
function renderSeason() {
  if (!state.snapshots.length) { main().innerHTML = empty(); return; }
  const seasons = [...new Set(state.snapshots.map(s => s.season))];
  if (!seasons.includes(seasonSel)) seasonSel = latestSnap().season;
  const rows = seasonTable(state.snapshots, seasonSel, playerMap(), perWeek());
  const snaps = state.snapshots.filter(s => s.season === seasonSel);
  const lastSnap = snaps[snaps.length - 1];
  const prevSnap = previousSnapshot(state.snapshots, lastSnap);
  const weekRows = prevSnap ? weekTable(state.snapshots, lastSnap, playerMap(), perWeek()) : null;
  const k = computeKpis(rows, weekRows);
  main().innerHTML = `<div class="card row">
      <label class="f">Temporada<select id="season">${seasons.map(s => `<option ${s === seasonSel ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
      ${canEdit() ? `<button id="renSeason">Renombrar temporada</button>` : ''}
      <span id="renBox" class="row" hidden><input id="renInput" maxlength="40" value="${esc(seasonSel)}"><button class="primary" id="renOk">Guardar nombre</button><button id="renCancel">Cancelar</button></span>
      <span class="muted">Acumulado al ${esc(lastSnap.date)} · semana ${lastSnap.weekNo ?? '?'} · ${snaps.length} registro(s) · ${rows.length} jugadores</span>
      <span class="spacer"></span><button id="csv">Exportar CSV</button><button id="tableImg">Exportar como imagen</button></div>
    ${dashboardHtml(k, worstPlayer(rows))}
    <div class="card"><h2>Tarjeta para compartir</h2>
      <p class="muted">Resumen de KPIs de la temporada listo para mandar por WhatsApp o Discord (imagen 1080×1350).</p>
      <div class="sharecard"><img id="kpiPreview" alt="Tarjeta de KPIs">
        <div class="row"><button class="primary" id="kpiDl">Descargar imagen</button>${canCopyImage() ? '<button id="kpiCopy">Copiar imagen</button>' : ''}${canShareFiles() ? '<button id="kpiShare">Compartir…</button>' : ''}<span id="kpiMsg" class="muted"></span></div></div></div>
    <div class="card"><h2>Tabla completa</h2><p class="muted">Posibles = ataques hechos + no hechos. WR ataque = (victorias + empates/2) ÷ posibles. WR defensa = (victorias + empates/2) ÷ defensas recibidas.</p>${statsTable(rows)}</div>`;
  $('#season').onchange = e => { seasonSel = e.target.value; renderSeason(); };
  $('#csv').onclick = () => download(`gw-${seasonSel}.csv`, toCsv(rows));
  const meta = { clan: state.clan?.name, season: seasonSel, date: lastSnap.date, weekNo: lastSnap.weekNo, worst: worstPlayer(rows) };
  const base = fileSlug('gw', state.clan?.name, seasonSel, lastSnap.date);
  $('#tableImg').onclick = async () => {
    const cv = seasonTableImage(sortRows(rows), meta, { t, pct });
    if (!cv) return alert(t('Tu navegador no permite generar imágenes.'));
    try { await downloadCanvas(cv, `${base}-tabla.png`); } catch (e) { alert(e.message); }
  };
  bindKpiCard(k, meta, base);
  if ($('#renSeason')) {
    $('#renSeason').onclick = () => { $('#renBox').hidden = false; $('#renSeason').hidden = true; $('#renInput').focus(); $('#renInput').select(); };
    $('#renCancel').onclick = () => { $('#renBox').hidden = true; $('#renSeason').hidden = false; };
    $('#renOk').onclick = async () => {
      const nn = $('#renInput').value.trim();
      if (!nn || nn === seasonSel) return renderSeason();
      if (nn.length > 40) return alert(t('Máximo 40 caracteres.'));
      if (seasons.includes(nn)) return alert(t('Ya existe una temporada con ese nombre.'));
      $('#renOk').disabled = true;
      try { await renameSeason(seasonSel, nn); seasonSel = nn; renderSeason(); }
      catch (e) { alert(e.message); renderSeason(); }
    };
  }
  bindSort(renderSeason);
}

function bindKpiCard(k, meta, base) {
  const img = $('#kpiPreview');
  const cv = kpiCardImage(k, meta, { t, pct });
  if (!cv) { img.closest('.card').hidden = true; return; }
  img.src = cv.toDataURL('image/png');
  const msg = m => { $('#kpiMsg').textContent = m ? t(m) : ''; };
  const file = `${base}-kpis.png`;
  $('#kpiDl').onclick = () => downloadCanvas(cv, file).catch(e => msg(e.message));
  if ($('#kpiCopy')) $('#kpiCopy').onclick = () => copyCanvas(cv).then(() => msg('Imagen copiada'), () => msg('No se pudo copiar; usa Descargar imagen'));
  if ($('#kpiShare')) $('#kpiShare').onclick = () => shareCanvas(cv, file, `${meta.clan || ''} · ${meta.season}`).catch(e => { if (e?.name !== 'AbortError') msg('No se pudo compartir; usa Descargar imagen'); });
}

/** Renombra la temporada: reescribe el campo `season` de todos sus registros. */
async function renameSeason(from, to) {
  for (const s of state.snapshots.filter(x => x.season === from))
    await state.store.saveSnapshot(state.clan.id, { date: s.date, season: to, weekNo: s.weekNo ?? 1, possibleAttacks: s.possibleAttacks, entries: s.entries });
  await reloadData();
}

function kpiCard(icon, title, who, lines, cls = '') {
  return `<div class="kpi ${cls}"><div class="kpi-t">${icon} ${title}</div>
    <div class="kpi-v">${who ? esc(who.name) : '–'}${who?.rank != null ? `<span class="kpi-r">S.Rank.${who.rank}</span>` : ''}</div>
    <div class="kpi-s">${who ? lines : ''}</div></div>`;
}
function topList(title, list, valueFn) {
  return `<div class="card"><h3>${title}</h3><ol class="top">${list.map(r => `<li><span>${esc(r.name)}</span><b>${valueFn(r)}</b></li>`).join('') || '<li class="muted">–</li>'}</ol></div>`;
}
function dashboardHtml(k, worst) {
  const c = k.clan;
  const weekStar = k.weekStars[0];
  return `<div class="strip">
      <div><b>${c.players}</b><span>jugadores activos</span></div>
      <div><b>${c.attacks}</b><span>ataques totales</span></div>
      <div><b>${pct(c.atkWr)}</b><span>WR ataque del clan</span></div>
      <div><b>${pct(c.defWr)}</b><span>WR defensa del clan</span></div>
      <div><b>${pct(c.participation)}</b><span>participación</span></div>
      <div><b>${c.undone}</b><span>no hechos</span></div>
    </div>
    <div class="kpis">
      ${kpiCard('🏆', 'MVP de la temporada', k.mvp, k.mvp ? `${k.mvp.mvp.toFixed(1)} pts · ataque ${k.mvp.ow}V ${k.mvp.od}E ${k.mvp.ol}D (${pct(k.mvp.atkWr)}) · defensa ${k.mvp.dw}V ${k.mvp.dd}E ${k.mvp.dl}D` : '', 'gold')}
      ${kpiCard('⚔️', 'Mejor ataque', k.bestAtk, k.bestAtk ? `${pct(k.bestAtk.atkWr)} · ${k.bestAtk.ow}V ${k.bestAtk.od}E ${k.bestAtk.ol}D` : '')}
      ${kpiCard('🛡️', 'Mejor defensa', k.bestDef, k.bestDef ? `${pct(k.bestDef.defWr)} · ${k.bestDef.dw}V ${k.bestDef.dd}E ${k.bestDef.dl}D` : '')}
      ${kpiCard('🔥', 'Más victorias de ataque', k.mostWins, k.mostWins ? `${k.mostWins.ow} victorias de ${k.mostWins.atk} ataques` : '')}
      ${kpiCard('🧱', 'Muro: más defensas sin perder', k.wall, k.wall ? `${k.wall.dw + k.wall.dd} (V+E) de ${k.wall.dw + k.wall.dd + k.wall.dl}` : '')}
      ${kpiCard('📈', 'Jugador de la última semana', weekStar, weekStar ? `${pct(weekStar.atkWr)} · ${weekStar.ow}V ${weekStar.od}E ${weekStar.ol}D esa semana` : (k.weekStars.length === 0 ? 'Disponible desde el segundo registro de la temporada' : ''))}
      ${kpiCard('⚠️', 'Por mejorar (el más malo)', worst, worst ? `${pct(worst.atkWr)} · ${worst.ow}V ${worst.od}E ${worst.ol}D · ${worst.undone} no hechos` : '', 'warn')}
      <div class="kpi"><div class="kpi-t">✅ Asistencia perfecta</div><div class="kpi-v">${k.perfect.length}<span class="kpi-r">de ${c.players}</span></div>
        <div class="kpi-s">${k.perfect.slice(0, 6).map(r => esc(r.name)).join(', ')}${k.perfect.length > 6 ? '…' : ''}</div></div>
    </div>
    <div class="grid3">
      ${topList('Top 5 MVP', k.mvpList, r => r.mvp.toFixed(1) + ' pts')}
      ${topList('Top 5 ataque', k.atkList, r => pct(r.atkWr))}
      ${topList('Top 5 defensa', k.defList, r => pct(r.defWr))}
    </div>
    <p class="muted formula"><b>Cómo se calcula el MVP:</b> puntaje = 100 × (${Math.round(MVP_WEIGHTS.atkWins * 100)}% ataques ganados + ${Math.round(MVP_WEIGHTS.atkWr * 100)}% WR de ataque + ${Math.round(MVP_WEIGHTS.defWins * 100)}% defensas ganadas + ${Math.round(MVP_WEIGHTS.defWr * 100)}% WR de defensa + ${Math.round(MVP_WEIGHTS.part * 100)}% participación). Ganados se mide contra el máximo del clan (quien más tiene = 100%). Los WR se suavizan sumando ${SMOOTH_K} intentos con el promedio del clan, para que pocos ataques no inflen el porcentaje. Solo compiten jugadores activos con al menos ${Math.round(MIN_VOLUME * 100)}% de los ataques del que más hizo. Mejor ataque: ${Math.round(BEST_VOL * 100)}% ataques ganados + ${Math.round((1 - BEST_VOL) * 100)}% WR. Mejor defensa: ${Math.round(BEST_VOL * 100)}% defensas ganadas + ${Math.round((1 - BEST_VOL) * 100)}% WR, con al menos ${Math.round(MIN_DEF_VOLUME * 100)}% de las defensas del que más recibió. Los retirados no entran en los rankings.</p>`;
}

let weekSel = null;
function renderWeeks() {
  if (!state.snapshots.length) { main().innerHTML = empty(); return; }
  const snap = state.snapshots.find(s => s.date === weekSel) || latestSnap();
  weekSel = snap.date;
  const prev = previousSnapshot(state.snapshots, snap);
  const rows = weekTable(state.snapshots, snap, playerMap(), perWeek());
  main().innerHTML = `<div class="card row">
      <label class="f">Semana<select id="week">${[...state.snapshots].reverse().map(s => `<option value="${esc(s.date)}" ${s.date === weekSel ? 'selected' : ''}>${esc(s.date)} · ${esc(s.season)}${s.weekNo ? ' · sem. ' + s.weekNo : ''}</option>`).join('')}</select></label>
      ${canEdit() ? `<label class="f">N° de semana<input type="number" id="wkNo" min="1" max="60" value="${snap.weekNo ?? 1}" style="width:70px" title="Corrige el número de semana de este registro (recalcula fichas y no hechos)"></label>` : ''}
      <span class="muted">${prev ? `Diferencia contra ${esc(prev.date)}${(snap.weekNo ?? 0) - (prev.weekNo ?? 0) > 1 ? ` · cubre ${(snap.weekNo ?? 0) - (prev.weekNo ?? 0)} semanas (de la ${(prev.weekNo ?? 0) + 1} a la ${snap.weekNo}), no hay registro de las intermedias` : ''}` : `Línea base: acumulado de las semanas 1 a ${snap.weekNo ?? '?'} (no es una semana suelta)`}</span>
      <span id="wkMsg"></span>
      <span class="spacer"></span>${canEdit() ? '<button id="recalc" title="Rehace N° de semana, semanas y no hechos automáticos de todos los registros de la temporada con los ataques del juego. No borra nada y respeta lo editado a mano.">Recalcular temporada</button>' : ''}<button id="csv">Exportar CSV</button>${isOwner() ? '<button class="danger" id="del">Borrar semana</button>' : ''}</div>
    ${worstCard(rows, 'El más malo de la semana')}
    <div class="card">${canEdit() ? '<p class="muted">Puedes corregir los <b>No hechos</b> y los <b>W / D / L</b> de cada jugador en este registro (por ejemplo, un número mal leído por el OCR o jugadores que entraron a mitad de temporada); se guarda al instante y recalcula winrate y participación.</p>' : ''}${statsTable(rows, { flags: true, editWeeks: canEdit(), editStats: canEdit() })}</div>`;
  $('#week').onchange = e => { weekSel = e.target.value; renderWeeks(); };
  if ($('#recalc')) $('#recalc').onclick = () => recalcSeasonUI(snap.season);
  $('#csv').onclick = () => download(`gw-semana-${weekSel}.csv`, toCsv(rows));
  if ($('#del')) $('#del').onclick = async () => {
    if (!confirm(t('¿Borrar el registro del {d}?', { d: weekSel }))) return;
    await state.store.deleteSnapshot(state.clan.id, weekSel); await reloadData(); weekSel = null; renderWeeks();
  };
  main().onchange = async e => {
    if (e.target.id === 'wkNo') return changeWeekNo(snap, prev, +e.target.value | 0);
    const ds = e.target.dataset || {};
    const pid = ds.upid || ds.spid; if (!pid || !snap.entries[pid]) return;
    const n = Math.max(0, parseInt(e.target.value, 10) || 0);
    // los registros guardan acumulados: el valor de la semana se suma al del registro anterior
    const patch = ds.upid ? { undone: n, undoneManual: true } : KEYS.includes(ds.k) ? { [ds.k]: (snap.entries[pid].rebase ? 0 : (prev?.entries?.[pid]?.[ds.k] ?? 0)) + n } : null;
    if (!patch) return;
    const entries = { ...snap.entries, [pid]: { ...snap.entries[pid], ...patch } };
    const upd = { date: snap.date, season: snap.season, weekNo: snap.weekNo ?? 1, possibleAttacks: snap.possibleAttacks, entries };
    await state.store.saveSnapshot(state.clan.id, upd);
    await reloadData(); renderWeeks();
  };
  bindSort(renderWeeks);
}

/** Recalcula la temporada (ver recalcSeason) mostrando antes qué cambia. */
async function recalcSeasonUI(season) {
  const before = seasonTable(state.snapshots, season, playerMap(), perWeek());
  const changed = recalcSeason(state.snapshots, season, perWeek());
  if (!changed.length) { $('#wkMsg').textContent = t('La temporada ya cuadra: no hay nada que recalcular.'); return; }
  const merged = state.snapshots.map(s => changed.find(c => c.date === s.date) || s);
  const after = seasonTable(merged, season, playerMap(), perWeek());
  const diff = after.map(a => [a, before.find(b => b.pid === a.pid)]).filter(([a, b]) => !b || a.undone !== b.undone || a.weeks !== b.weeks);
  const weeks = changed.filter(c => c.weekNo !== state.snapshots.find(s => s.date === c.date)?.weekNo).map(c => `${c.date} → ${c.weekNo}`);
  const list = diff.slice(0, 12).map(([a, b]) => `${a.name}: ${b?.undone ?? '–'} → ${a.undone}`).join('\n');
  if (!confirm(t('Recalcular {n} registro(s) de la temporada con los ataques del juego. No se borra nada y se respetan los no hechos editados a mano.', { n: changed.length }) +
    (weeks.length ? '\n\n' + t('N° de semana:') + ' ' + weeks.join(', ') : '') + (list ? '\n\n' + t('No hechos (temporada):') + '\n' + list + (diff.length > 12 ? '\n…' : '') : ''))) return;
  for (const snap of changed) await state.store.saveSnapshot(state.clan.id, snap);
  await reloadData(); renderWeeks();
  $('#wkMsg').textContent = t('Temporada recalculada: {n} registro(s) actualizados.', { n: changed.length });
}

/** Cambia el número de semana de un registro y recalcula ese registro y el siguiente de la temporada. */
async function changeWeekNo(snap, prev, n) {
  const next = sortSnapshots(state.snapshots).find(x => x.season === snap.season && x.date > snap.date);
  const lo = (prev?.weekNo ?? 0) + 1, hi = next ? (next.weekNo ?? 61) - 1 : 60;
  if (!(n >= lo && n <= hi)) { $('#wkMsg').innerHTML = `<span class="err-msg">${esc(t('La semana debe estar entre {a} y {b}.', { a: lo, b: hi }))}</span>`; return; }
  if (n === snap.weekNo) return;
  const upd = reweekSnapshot(snap, prev, n, perWeek());
  await state.store.saveSnapshot(state.clan.id, upd);
  if (next) await state.store.saveSnapshot(state.clan.id, reweekSnapshot(next, upd, next.weekNo ?? n + 1, perWeek(), snap.weekNo));
  await reloadData(); renderWeeks();
}

// ---------- Jugadores ----------
function renderPlayers() {
  const last = latestSnap();
  const ps = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  main().innerHTML = `<div class="card tablewrap"><h2>Jugadores (${ps.length})</h2>
    <p class="muted">Los alias son lecturas del OCR que se reconocen como el mismo jugador. Si alguien cambia de nombre, edítalo aquí y el historial se mantiene.</p>
    ${canEdit() ? `<p class="muted">${t('Si un nombre mal leído creó un jugador repetido, en "Unir con…" elige al jugador correcto: los registros del repetido pasan a él (con su nombre como alias) y el repetido se borra.')}</p>` : ''}
    <p id="plMsg"></p>
    <table><thead><tr><th class="l">Nombre</th><th class="l">Alias</th><th class="l">En el último registro</th><th title="Semana en que entró en la temporada actual: antes de esa semana no se le cuentan no hechos">Desde sem.</th><th>Activo</th>${canEdit() ? '<th class="l">Unir con…</th>' : ''}</tr></thead>
    <tbody>${ps.map(p => `<tr>
      <td class="l">${canEdit() ? `<input class="name" data-id="${esc(p.id)}" data-k="name" value="${esc(p.name)}">` : esc(p.name)}</td>
      <td class="l">${canEdit() ? `<input data-id="${esc(p.id)}" data-k="aliases" value="${esc((p.aliases || []).join(', '))}" style="width:260px">` : esc((p.aliases || []).join(', '))}</td>
      <td class="l">${last?.entries?.[p.id] ? '✓' : '<span class="muted">no</span>'}</td>
      <td>${(j => j == null ? '' : canEdit() ? `<input type="number" min="1" max="60" data-id="${esc(p.id)}" data-k="join" value="${j}" style="width:54px">` : j)(firstEntry(p.id)?.join)}</td>
      <td><input type="checkbox" data-id="${esc(p.id)}" data-k="active" ${p.active !== false ? 'checked' : ''} ${canEdit() ? '' : 'disabled'}></td>
      ${canEdit() ? `<td class="l"><select data-id="${esc(p.id)}" data-k="merge"><option value="">—</option>${ps.filter(x => x.id !== p.id).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></td>` : ''}</tr>`).join('')}
    </tbody></table></div>`;
  main().onchange = async e => {
    const t = e.target, id = t.dataset.id; if (!id) return;
    const p = state.players.find(x => x.id === id);
    if (t.dataset.k === 'join') { await setJoinWeek(id, Math.max(1, parseInt(t.value, 10) || 1)); return; }
    if (t.dataset.k === 'merge') { if (t.value) await mergePlayers(p, state.players.find(x => x.id === t.value)); else return; return; }
    if (t.dataset.k === 'name') {
      const nn = t.value.trim();
      if (nn && nn !== p.name) { p.aliases = [...new Set([...(p.aliases || []), p.name])].slice(-20); p.name = nn; }
    }
    if (t.dataset.k === 'aliases') p.aliases = t.value.split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
    if (t.dataset.k === 'active') p.active = t.checked;
    await state.store.savePlayer(state.clan.id, p);
  };
}

/** Primer registro de la temporada actual en que aparece el jugador, con su semana de entrada. */
function firstEntry(pid) {
  const season = latestSnap()?.season;
  const snap = state.snapshots.find(s => s.season === season && s.entries?.[pid]);
  return snap && { snap, join: joinWeekOf(snap.entries[pid], snap, perWeek()) };
}
/** Cambia "Desde sem." de un jugador: rehace semanas y no hechos automáticos de su primer registro de la temporada. */
async function setJoinWeek(pid, j) {
  const f = firstEntry(pid); if (!f) return;
  const { snap } = f, e = snap.entries[pid];
  const prev = previousSnapshot(state.snapshots, snap);
  // si estaba en el registro anterior (y no es base rehecha) sus semanas son las del intervalo: no aplica
  if (prev?.entries?.[pid] && !e.rebase) return;
  const weekNo = snap.weekNo ?? 1, join = Math.min(weekNo, j), weeks = weekNo - join + 1;
  const atk = ATK.reduce((s, k) => s + (e[k] ?? 0), 0);
  const n = { ...e, joinWeek: join, weeks, ...(e.undoneManual ? {} : { undone: Math.max(0, perWeek() * weeks - atk) }) };
  await state.store.saveSnapshot(state.clan.id, { date: snap.date, season: snap.season, weekNo, possibleAttacks: snap.possibleAttacks, entries: { ...snap.entries, [pid]: n } });
  await reloadData(); renderPlayers();
}

/** Une `src` (p. ej. creado por un nombre mal leído) en `dst`: mueve sus registros, guarda su nombre como alias y lo borra. */
async function mergePlayers(src, dst) {
  const msg = txt => { $('#plMsg').innerHTML = txt; };
  const n = state.snapshots.filter(s => s.entries?.[src.id]).length;
  if (!confirm(t('¿Unir “{a}” con “{b}”? Sus {n} registro(s) pasan a “{b}”, “{a}” queda como alias y se borra.', { a: src.name, b: dst.name, n }))) return renderPlayers();
  const { changed, conflicts } = mergePlayerSnapshots(state.snapshots, src.id, dst.id, dst.name, perWeek());
  if (conflicts.length) { msg(`<span class="err-msg">${esc(t('“{a}” y “{b}” aparecen juntos en el registro del {d}: son dos jugadores distintos y no se pueden unir.', { a: src.name, b: dst.name, d: conflicts.join(', ') }))}</span>`); return; }
  msg(esc(t('Uniendo…')));
  try {
    for (const snap of changed) await state.store.saveSnapshot(state.clan.id, snap);
    const aliases = [...new Set([...(dst.aliases || []), src.name, ...(src.aliases || [])].filter(x => x && x !== dst.name))].slice(-20);
    await state.store.savePlayer(state.clan.id, { ...dst, aliases, active: dst.active !== false || src.active !== false });
    // borrar exige ser dueño; si no se puede, el repetido queda inactivo y sin registros
    await state.store.deletePlayer(state.clan.id, src.id).catch(() => state.store.savePlayer(state.clan.id, { ...src, active: false }));
    await reloadData(); renderPlayers();
    msg(esc(t('“{a}” se unió con “{b}” ({n} registro(s) actualizados).', { a: src.name, b: dst.name, n: changed.length })));
  } catch (e) { console.error(e); msg(`<span class="err-msg">${esc(e.message)}</span>`); }
}

// ---------- Clan ----------
async function renderClan() {
  const c = state.clan;
  const link = `${location.origin}${location.pathname}?join=${encodeURIComponent(c.id)}`;
  const members = state.store.mode === 'firebase' && (isMember() || state.clan.manager) ? await state.store.listMembers(c.id) : [];
  // datos personales: solo el admin global puede leer users/{uid}
  const priv = state.glob.admin && members.length ? Object.fromEntries((await state.store.listUsers().catch(() => [])).map(u => [u.uid, u])) : {};
  const roleNames = { owner: 'Dueño', editor: 'Editor', viewer: 'Lector', pending: 'Pendiente' };
  main().onchange = null;
  main().innerHTML = `<div class="grid2">
    <div class="card"><h2>${esc(c.name)}</h2>
      ${state.store.mode === 'firebase' ? `<p>Código para invitar: <code>${esc(c.id)}</code></p>
      <p>Link de invitación: <code style="word-break:break-all">${esc(link)}</code> <button id="copy">Copiar</button></p>` : '<p class="muted">En modo local no se puede compartir. Configura Firebase para usarlo con tu clan.</p>'}
      <p>Tu rol: <b>${roleNames[c.role] || c.role}</b></p>
      ${state.store.mode === 'firebase' ? `<p>Tu nick: <b>${esc(state.nick || '')}</b> <button id="chNick">Cambiar</button></p>` : ''}
      ${state.user?.uid ? `<p class="muted">Tu UID: <code>${esc(state.user.uid)}</code></p>` : ''}</div>
    <div class="card"><h2>Ajustes</h2>
      <label class="f">Ataques posibles por semana (por jugador)<input type="number" id="apw" value="${c.settings?.attacksPerWeek ?? 9}" ${isOwner() ? '' : 'disabled'} style="width:90px"></label>
      <p class="muted">Se usa para calcular "no hechos" y participación. Se puede ajustar en cada carga.</p>
      ${isOwner() ? `<label class="row" style="margin-top:12px"><input type="checkbox" id="openJoin" ${c.settings?.openJoin ? 'checked' : ''}> Acceso abierto: quien entre con el link del clan queda como Lector sin necesitar aprobación</label>
      <p class="muted">Los lectores ven el dashboard y las tablas del clan, pero no pueden editar. Desmárcalo para volver a aprobar uno por uno.</p>` : ''}</div>
    ${canEdit() ? `<div class="card"><h2>Pantalla pública</h2>
      <p class="muted">Publica un ranking resumido (nombres de jugadores, rango y winrates de la temporada) visible para cualquiera en <code>?public</code>, sin login. Es opcional y puedes retirarlo cuando quieras.</p>
      <div class="row"><button id="pub" ${state.snapshots.length ? '' : 'disabled'}>Publicar / actualizar</button><button class="danger" id="unpub">Retirar</button><span id="pubMsg" class="muted"></span></div></div>` : ''}
    ${isOwner() || c.manager ? `<div class="card"><h2>Administrar clan</h2>
      <div class="row"><button id="clanRename">Renombrar clan</button>${isOwner() || state.glob.admin ? '<button class="danger" id="clanDelete">Eliminar clan</button>' : ''}</div>
      <p class="muted">Eliminar borra el clan con todos sus jugadores, registros y miembros. No se puede deshacer.${state.glob.admin ? ' Para unir un clan duplicado con el original usa <b>Fusionar</b> en la pestaña Admin.' : ''}</p>
      <p id="clanMsg" class="err-msg"></p></div>` : ''}
  </div>
  ${members.length ? `<div class="card tablewrap"><h2>Miembros</h2><table><thead><tr><th class="l">Nick</th>${state.glob.admin ? '<th class="l">Nombre real (solo admin)</th><th class="l">Correo (solo admin)</th>' : ''}<th class="l">Rol</th><th></th></tr></thead><tbody>
    ${members.sort((a, b) => (a.role === 'pending' ? -1 : 0) - (b.role === 'pending' ? -1 : 0)).map(m => `<tr>
      <td class="l">${esc(m.nick || '—')}</td>${state.glob.admin ? `<td class="l">${esc(priv[m.uid]?.displayName || '')}</td><td class="l">${esc(priv[m.uid]?.email || '')}</td>` : ''}
      <td class="l">${canManageRoles() && (m.role !== 'owner' || c.manager) ? `<select data-uid="${esc(m.uid)}">${(c.manager ? ['pending', 'viewer', 'editor', 'owner'] : ['pending', 'viewer', 'editor']).map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${roleNames[r]}</option>`).join('')}</select>` : roleNames[m.role]}</td>
      <td>${canManageRoles() && (m.role !== 'owner' || c.manager) ? `<button class="danger" data-kick="${esc(m.uid)}">Quitar</button>` : ''}</td></tr>`).join('')}
  </tbody></table></div>` : ''}`;
  if ($('#pub')) {
    $('#pub').onclick = async () => {
      const season = latestSnap().season;
      const ranking = seasonTable(state.snapshots, season, playerMap(), perWeek()).filter(r => !r.retired).sort((x, y) => (y.atkWr ?? -1) - (x.atkWr ?? -1)).slice(0, 100)
        .map(r => ({ name: r.name, rank: r.rank ?? null, atkWr: r.atkWr == null ? null : +r.atkWr.toFixed(3), defWr: r.defWr == null ? null : +r.defWr.toFixed(3), participation: r.participation == null ? null : +r.participation.toFixed(3) }));
      await state.store.publishClan(c.id, { name: c.name, season, lastDate: latestSnap().date, playerCount: ranking.length, ranking });
      $('#pubMsg').textContent = 'Publicado.';
    };
    $('#unpub').onclick = async () => { await state.store.unpublishClan(c.id); $('#pubMsg').textContent = 'Retirado.'; };
  }
  if ($('#chNick')) $('#chNick').onclick = async () => {
    const n = (prompt(t('Nuevo nick'), state.nick || '') || '').trim();
    if (!n || n === state.nick) return;
    const err = nickError(n); if (err) return alert(t(err));
    await state.store.setNick(n); state.nick = n; renderWho(); renderClan();
  };
  if ($('#copy')) $('#copy').onclick = () => navigator.clipboard.writeText(link);
  if ($('#clanRename')) $('#clanRename').onclick = () => promptRenameClan(c).then(ok => ok && renderClan()).catch(e => { console.error(e); $('#clanMsg').textContent = e.message; });
  if ($('#clanDelete')) $('#clanDelete').onclick = () => confirmDeleteClan(c).then(ok => ok && loadClans()).catch(e => { console.error(e); $('#clanMsg').textContent = e.message; });
  if ($('#openJoin')) $('#openJoin').onchange = async e => { c.settings = { ...(c.settings || {}), openJoin: e.target.checked }; await state.store.updateClanSettings(c.id, c.settings); };
  $('#apw').onchange = async e => { c.settings = { ...(c.settings || {}), attacksPerWeek: Math.max(0, +e.target.value | 0) }; await state.store.updateClanSettings(c.id, c.settings); };
  main().querySelectorAll('select[data-uid]').forEach(s => s.onchange = () => state.store.setMemberRole(c.id, s.dataset.uid, s.value));
  main().querySelectorAll('[data-kick]').forEach(b => b.onclick = async () => {
    if (!confirm(t('¿Quitar a este miembro del clan?'))) return;
    await state.store.removeMember(c.id, b.dataset.kick); renderClan();
  });
}
const isMember = () => ['owner', 'editor', 'viewer'].includes(state.clan?.role);


// ---------- Comunidades (super admin > admin de comunidad > dueño/editor > miembro) ----------
let commSel = null;
async function renderCommunity() {
  main().onchange = main().onclick = null;
  const sa = state.glob.admin;
  const comms = (await state.store.myCommunities().catch(() => [])).sort((a, b) => a.name.localeCompare(b.name));
  state.comms = comms;
  if (!comms.some(c => c.id === commSel)) commSel = comms[0]?.id || null;
  const cur = comms.find(c => c.id === commSel);
  const [clans, admins, allClans, users] = cur ? await Promise.all([
    state.store.listCommunityClans(cur.id), sa ? state.store.listCommunityAdmins(cur.id) : [],
    sa ? state.store.listAllClans() : [], sa ? state.store.listUsers().catch(() => []) : []]) : [[], [], [], []];
  const linked = new Set(clans.map(c => c.id));
  const pickClans = allClans.filter(c => !linked.has(c.id));
  const adminSet = new Set(admins.map(a => a.uid));
  const pickUsers = users.filter(u => !adminSet.has(u.uid)).sort((x, y) => (x.nick || '').localeCompare(y.nick || ''));
  // resumen transversal: calculamos cada clan con sus datos
  const summaries = [];
  for (const c of clans) {
    try {
      const [pl, sn] = await Promise.all([state.store.listPlayers(c.id), state.store.listSnapshots(c.id)]);
      const snaps = sortSnapshots(sn);
      if (!snaps.length) { summaries.push({ clan: c, empty: true }); continue; }
      const pm = Object.fromEntries(pl.map(p => [p.id, p]));
      const season = snaps[snaps.length - 1].season;
      const rows = seasonTable(snaps, season, pm, PER_WEEK);
      const k = computeKpis(rows, null);
      summaries.push({ clan: c, season, k, date: snaps[snaps.length - 1].date, worst: worstPlayer(rows) });
    } catch (e) { console.error(e); summaries.push({ clan: c, error: e.code || e.message }); }
  }
  const ok = summaries.filter(x => x.k);
  const ranked = ok.flatMap(x => x.k.allScored.map(r => ({ ...r, clanName: x.clan.name }))).sort((a, b) => b.mvp - a.mvp).slice(0, 25);
  const bestClan = [...ok].sort((a, b) => (b.k.clan.atkWr ?? -1) - (a.k.clan.atkWr ?? -1));
  main().innerHTML = `<div class="card"><h2>${sa ? 'Comunidades' : 'Mi comunidad'}</h2>
      <p class="muted">${sa ? 'Una comunidad agrupa varios clanes bajo un administrador que los ve en conjunto. Solo tú puedes crear, renombrar o borrar comunidades y asignar sus administradores.' : 'Ves en conjunto los clanes de tu comunidad (solo lectura) y eliges quién es dueño o editor de cada uno desde la pestaña Clan. Solo se muestran nicks.'}</p>
      <div class="row"><label class="f">Comunidad<select id="commSel">${comms.map(c => `<option value="${esc(c.id)}" ${c.id === commSel ? 'selected' : ''}>${esc(c.name)}</option>`).join('') || '<option value="">(ninguna)</option>'}</select></label>
      ${sa && cur ? '<button id="commRename">Renombrar</button><button class="danger" id="commDel">Borrar comunidad</button>' : ''}</div>
      ${sa ? `<div class="row" style="margin-top:12px"><input id="commNew" placeholder="Nombre de la nueva comunidad" maxlength="60"><button class="primary" id="commCreate">Crear comunidad</button></div>` : ''}</div>
    ${cur && sa ? `<div class="grid2"><div class="card tablewrap"><h2>Clanes de la comunidad</h2>
        <table><tbody>${clans.map(c => `<tr><td class="l">${esc(c.name)}</td><td><button class="danger" data-unlink="${esc(c.id)}">Quitar</button></td></tr>`).join('') || '<tr><td class="l muted">Sin clanes todavía.</td></tr>'}</tbody></table>
        <div class="row" style="margin-top:12px"><select id="linkSel"><option value="">Agregar clan…</option>${pickClans.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><button class="primary" id="link">Agregar</button></div>
        <p id="commMsg" class="err-msg"></p></div>
      <div class="card tablewrap"><h2>Administradores de la comunidad</h2>
        <table><tbody>${admins.map(a => `<tr><td class="l">${esc(a.nick || '—')}</td><td><button class="danger" data-rmadm="${esc(a.uid)}">Quitar</button></td></tr>`).join('') || '<tr><td class="l muted">Nadie todavía.</td></tr>'}</tbody></table>
        <div class="row" style="margin-top:12px"><select id="admSel"><option value="">Elegir usuario…</option>${pickUsers.map(u => `<option value="${esc(u.uid)}">${esc(u.nick || '—')} · ${esc(u.email)}</option>`).join('')}</select><button class="primary" id="addAdm">Asignar</button></div>
        <p class="muted">Tú ves el correo aquí; el administrador de comunidad solo verá nicks.</p></div></div>` : ''}
    ${cur ? `<div class="card tablewrap"><h2>Clanes: resumen de la temporada</h2>
      <table><thead><tr><th class="l">Clan</th><th>Jugadores</th><th>Ataques</th><th>WR ataque</th><th>WR defensa</th><th>Participación</th><th class="l">MVP</th><th class="l">Último dato</th></tr></thead><tbody>
      ${summaries.map(x => x.k ? `<tr><td class="l"><a href="#" data-open="${esc(x.clan.id)}">${esc(x.clan.name)}</a></td><td>${x.k.clan.players}</td><td>${x.k.clan.attacks}</td>
        <td style="${heat(x.k.clan.atkWr)}">${pct(x.k.clan.atkWr)}</td><td style="${heat(x.k.clan.defWr)}">${pct(x.k.clan.defWr)}</td><td>${pct(x.k.clan.participation)}</td>
        <td class="l">${esc(x.k.mvp?.name || '–')}</td><td class="l">${esc(x.date)}</td></tr>`
        : `<tr><td class="l">${esc(x.clan.name)}</td><td colspan="7" class="l muted">${x.error ? esc(x.error) : 'Sin datos todavía'}</td></tr>`).join('') || '<tr><td class="l muted" colspan="8">La comunidad no tiene clanes.</td></tr>'}
      </tbody></table></div>
    ${ranked.length ? `<div class="card tablewrap"><h2>Mejores jugadores de la comunidad</h2>
      <p class="muted">Puntaje MVP calculado dentro de cada clan (ver fórmula en el dashboard) y ordenado entre todos los clanes.</p>
      <table><thead><tr><th class="l">#</th><th class="l">Jugador</th><th class="l">Clan</th><th>Ataques</th><th>WR ataque</th><th>WR defensa</th><th>Puntaje</th></tr></thead><tbody>
      ${ranked.map((r, i) => `<tr><td class="l">${i + 1}</td><td class="l">${esc(r.name)}</td><td class="l">${esc(r.clanName)}</td><td>${r.atk}</td><td style="${heat(r.atkWr)}">${pct(r.atkWr)}</td><td style="${heat(r.defWr)}">${pct(r.defWr)}</td><td>${r.mvp.toFixed(1)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
    ${bestClan.length > 1 ? `<div class="card"><p>Mejor WR de ataque entre clanes: <b>${esc(bestClan[0].clan.name)}</b> (${pct(bestClan[0].k.clan.atkWr)}).</p></div>` : ''}` : ''}`;
  main().onchange = e => { if (e.target.id === 'commSel') { commSel = e.target.value; renderCommunity(); } };
  main().onclick = async e => {
    const fail = err => { console.error(err); const m = $('#commMsg'); if (m) m.textContent = err.message; else alert(err.message); };
    try {
      const op = e.target.closest('[data-open]');
      if (op) { e.preventDefault(); const sel = $('#clanSelect'); sel.value = op.dataset.open; state.tab = 'season'; document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === 'season')); return openClan(op.dataset.open); }
      if (!sa) return;
      const ul = e.target.closest('[data-unlink]');
      if (ul) { await state.store.removeClanFromCommunity(cur.id, ul.dataset.unlink); return renderCommunity(); }
      const ra = e.target.closest('[data-rmadm]');
      if (ra) { await state.store.removeCommunityAdmin(cur.id, ra.dataset.rmadm); return renderCommunity(); }
      if (e.target.id === 'commCreate') { const n = $('#commNew').value.trim(); if (!n) return; commSel = await state.store.createCommunity(n); return renderCommunity(); }
      if (e.target.id === 'commRename') { const n = (prompt(t('Nuevo nombre de la comunidad'), cur.name) || '').trim(); if (!n) return; await state.store.renameCommunity(cur.id, n); return renderCommunity(); }
      if (e.target.id === 'commDel') { if (!confirm(t('¿Borrar esta comunidad? Los clanes no se borran, solo dejan de estar agrupados.'))) return; await state.store.deleteCommunity(cur.id); commSel = null; return renderCommunity(); }
      if (e.target.id === 'link' && $('#linkSel').value) { const c = allClans.find(x => x.id === $('#linkSel').value); await state.store.addClanToCommunity(cur.id, c); return renderCommunity(); }
      if (e.target.id === 'addAdm' && $('#admSel').value) { const u = users.find(x => x.uid === $('#admSel').value); await state.store.addCommunityAdmin(cur.id, cur.name, u); return renderCommunity(); }
    } catch (err) { fail(err); }
  };
}

// ---------- Renombrar / eliminar / fusionar clanes ----------
/** Pide el nuevo nombre; avisa si ya hay otro clan con el mismo nombre. Devuelve true si cambió. */
async function promptRenameClan(c) {
  const n = (prompt(t('Nuevo nombre del clan'), c.name) || '').trim().slice(0, 60);
  if (!n || n === c.name) return false;
  // la unicidad la comprueba el store (y la exigen las reglas): si el nombre está tomado lanza un error con el aviso
  await state.store.renameClan(c.id, n);
  c.name = n;
  const mine = state.clans.find(x => x.id === c.id); if (mine) mine.name = n;
  if (state.clan?.id === c.id) state.clan.name = n;
  const opt = [...document.querySelectorAll('#clanSelect option')].find(o => o.value === c.id); if (opt) opt.textContent = n;
  renderWho();
  return true;
}
/** Confirmación fuerte: hay que escribir el nombre del clan. */
async function confirmDeleteClan(c, stats) {
  stats ||= await state.store.clanStats(c.id).catch(() => null);
  const detail = stats ? t('Tiene {m} miembro(s), {p} jugador(es) y {s} registro(s).', { m: stats.members.length, p: stats.players, s: stats.snapshots }) : '';
  const typed = prompt(t('Vas a ELIMINAR el clan “{n}” (código {id}). {d} Esto no se puede deshacer. Escribe el nombre del clan para confirmar:', { n: c.name, id: c.id, d: detail }));
  if (typed == null) return false;
  if (typed.trim() !== c.name) { alert(t('El nombre no coincide. No se borró nada.')); return false; }
  await state.store.deleteClan(c.id);
  if (localStorage.getItem('gwt.clan') === c.id) localStorage.removeItem('gwt.clan');
  if (state.clan?.id === c.id) state.clan = null;
  return true;
}
/** Recarga la lista de clanes y vuelve a la pestaña Admin (loadClans abre un clan y cambia de pestaña). */
async function reloadToAdmin() {
  await loadClans();
  if (!state.clan) return; // sin clanes: queda la pantalla de crear/unirse
  state.tab = 'admin';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === 'admin'));
  await renderAdmin();
}

// ---------- Admin global ----------
async function renderAdmin() {
  main().onchange = main().onclick = null;
  main().innerHTML = loadingHtml();
  const [viewers, users, clans] = await Promise.all([state.store.listGlobalViewers(), state.store.listUsers(), state.store.listAllClans()]);
  const stats = Object.fromEntries(await Promise.all(clans.map(async c => [c.id, await state.store.clanStats(c.id).catch(e => ({ error: e.code || e.message }))])));
  const byKey = {}; for (const c of clans) (byKey[clanKey(c.name)] ||= []).push(c.id);
  clans.sort((a, b) => clanKey(a.name).localeCompare(clanKey(b.name)) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const userBy = Object.fromEntries(users.map(u => [u.uid, u]));
  const fmtDate = ms => ms ? new Date(ms).toISOString().slice(0, 10) : '–';
  const owners = st => (st.members || []).filter(m => m.role === 'owner').map(m => m.nick || userBy[m.uid]?.nick || '—').join(', ') || '—';
  const clanOpts = sel => clans.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)} · ${esc(c.id.slice(0, 6))}</option>`).join('');
  const vset = new Set(viewers.map(v => v.uid));
  const cand = users.filter(u => !vset.has(u.uid) && u.uid !== state.user.uid).sort((x, y) => (x.email || '').localeCompare(y.email || ''));
  main().innerHTML = `<div class="card"><h2>Administración</h2>
      <p class="muted">Eres administrador global: ves todos los clanes (solo lectura en los que no son tuyos) y decides quién más puede verlos.</p>
      <p><b>${clans.length}</b> clanes registrados. Elígelos en el selector de arriba.</p></div>
    <div class="card tablewrap"><h2>Clanes</h2>
      <p class="muted">Renombra, elimina o fusiona clanes. Los nombres repetidos (sin distinguir mayúsculas) se marcan como posible duplicado: revisa miembros, jugadores y registros para saber cuál es el original antes de borrar.</p>
      <table><thead><tr><th class="l">Nombre</th><th class="l">Código</th><th class="l">Dueño(s)</th><th>Miembros</th><th>Jugadores</th><th>Registros</th><th class="l">Último registro</th><th class="l">Creado</th><th></th></tr></thead><tbody>
      ${clans.map(c => { const st = stats[c.id] || {}; const dup = byKey[clanKey(c.name)].length > 1;
        return `<tr><td class="l">${esc(c.name)}${dup ? ' <span class="badge warn">posible duplicado</span>' : ''}${st.communityId ? ' <span class="badge">en comunidad</span>' : ''}</td>
        <td class="l"><code>${esc(c.id)}</code></td>
        ${st.error ? `<td class="l err-msg" colspan="6">${esc(st.error)}</td>` : `<td class="l">${esc(owners(st))}</td><td>${st.members.length}</td><td>${st.players}</td><td>${st.snapshots}</td><td class="l">${esc(st.lastDate || '–')}</td><td class="l">${fmtDate(c.createdAt)}</td>`}
        <td><div class="row" style="gap:6px;flex-wrap:nowrap"><button data-cren="${esc(c.id)}">Renombrar</button><button class="danger" data-cdel="${esc(c.id)}">Eliminar</button></div></td></tr>`; }).join('') || '<tr><td class="l muted" colspan="9">No hay clanes.</td></tr>'}
      </tbody></table>
      <h3>Fusionar clanes</h3>
      <p class="muted">Mueve jugadores, registros (capturas) y miembros del clan duplicado al clan que se queda, y después borra el duplicado. Los jugadores con el mismo nombre se unen; si ambos clanes tienen un registro de la misma fecha, se conservan los datos del clan que se queda y se agregan los jugadores que falten.</p>
      <div class="row"><label class="f">Duplicado (se borra)<select id="mergeSrc"><option value="">Elegir…</option>${clanOpts()}</select></label>
        <label class="f">Se queda (destino)<select id="mergeDst"><option value="">Elegir…</option>${clanOpts()}</select></label>
        <button class="primary" id="mergeGo">Fusionar</button></div>
      <p id="clanAdmMsg" class="muted"></p></div>
    <div class="card"><h2>Nombres únicos</h2>
      <p class="muted">Reserva el nombre de cada clan existente (si hay nombres repetidos, se lo queda el clan más antiguo) y registra qué clan creó cada usuario para aplicar el límite de un clan por usuario. No borra ni cambia ningún clan. Se puede repetir sin problema.</p>
      <div class="row"><button class="primary" id="reserve">Reservar nombres de clanes existentes</button></div><p id="reserveMsg" class="muted"></p></div>
    <div class="card"><h2>Privacidad</h2>
      <p class="muted">Los miembros de un clan solo muestran su nick. Si hay miembros creados antes de este cambio, este botón borra de su ficha el correo y el nombre real (siguen guardados solo en el perfil privado de cada usuario, que solo tú puedes leer).</p>
      <div class="row"><button class="primary" id="clean">Limpiar datos personales de los clanes</button><span id="cleanMsg" class="muted"></span></div></div>
    <div class="card tablewrap"><h2>Pueden ver todos los clanes</h2>
      <table><thead><tr><th class="l">Nombre</th><th class="l">Correo</th><th></th></tr></thead><tbody>
      ${viewers.map(v => `<tr><td class="l">${esc(v.displayName)}</td><td class="l">${esc(v.email)}</td><td><button class="danger" data-rm="${esc(v.uid)}">Quitar</button></td></tr>`).join('') || '<tr><td class="l muted" colspan="3">Nadie todavía.</td></tr>'}
      </tbody></table>
      <div class="row" style="margin-top:12px"><select id="addSel" style="min-width:260px"><option value="">Elegir usuario (debe haber iniciado sesión alguna vez)…</option>
        ${cand.map(u => `<option value="${esc(u.uid)}">${esc(u.nick || '—')} · ${esc(u.email)}</option>`).join('')}</select><button class="primary" id="add">Dar acceso de lectura</button></div></div>`;
  const clanMsg = (m, bad) => { const el = $('#clanAdmMsg'); if (el) { el.textContent = m; el.className = bad ? 'err-msg' : 'muted'; } };
  main().onclick = async e => {
    const ren = e.target.closest('[data-cren]'), del = e.target.closest('[data-cdel]');
    try {
      if (ren) { const c = clans.find(x => x.id === ren.dataset.cren); if (await promptRenameClan(c)) await reloadToAdmin(); return; }
      if (del) { const c = clans.find(x => x.id === del.dataset.cdel); if (await confirmDeleteClan(c, stats[c.id]?.error ? null : stats[c.id])) await reloadToAdmin(); return; }
      if (e.target.id === 'mergeGo') {
        const src = clans.find(x => x.id === $('#mergeSrc').value), dst = clans.find(x => x.id === $('#mergeDst').value);
        if (!src || !dst) return clanMsg(t('Elige el clan duplicado y el clan que se queda.'), true);
        if (src.id === dst.id) return clanMsg(t('Elige dos clanes distintos.'), true);
        const a = stats[src.id] || {}, b = stats[dst.id] || {};
        const line = (c, st) => t('“{n}” ({id}): {m} miembro(s), {p} jugador(es), {s} registro(s)', { n: c.name, id: c.id.slice(0, 6), m: st.members?.length ?? '?', p: st.players ?? '?', s: st.snapshots ?? '?' });
        if (!confirm(t('¿Fusionar?') + '\n\n' + t('Se borra:') + ' ' + line(src, a) + '\n' + t('Se queda:') + ' ' + line(dst, b) + '\n\n' + t('Todo lo del primero pasa al segundo y el primero se elimina. No se puede deshacer.'))) return;
        $('#mergeGo').disabled = true; clanMsg(t('Fusionando…'));
        const r = await state.store.mergeClans(src.id, dst.id, step => clanMsg(t('Fusionando…') + ' ' + step));
        clanMsg(t('Listo: {p} jugador(es) ({n} nuevos), {s} registro(s) y {m} miembro(s) movidos a “{d}”.', { p: r.players, n: r.newPlayers, s: r.snapshots, m: r.members, d: dst.name }));
        if (localStorage.getItem('gwt.clan') === src.id) localStorage.setItem('gwt.clan', dst.id);
        const keep = $('#clanAdmMsg').textContent;
        await reloadToAdmin(); clanMsg(keep);
        return;
      }
    } catch (err) { console.error(err); clanMsg(err.message, true); if ($('#mergeGo')) $('#mergeGo').disabled = false; return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { await state.store.removeGlobalViewer(rm.dataset.rm); renderAdmin(); }
    if (e.target.id === 'reserve') {
      $('#reserve').disabled = true; $('#reserveMsg').textContent = t('Reservando…');
      try {
        const r = await state.store.adminReserveClanNames();
        $('#reserveMsg').innerHTML = esc(t('Listo: {n} nombre(s) reservados y {o} creador(es) registrados.', { n: r.names, o: r.owners }))
          + (r.duplicates.length ? '<br><span class="err-msg">' + esc(t('Nombres repetidos sin reservar (renómbralos o fusiónalos):')) + '</span> '
            + r.duplicates.map(d => `“${esc(d.name)}” (<code>${esc(d.id)}</code>) → ${esc(t('ya lo tiene'))} “${esc(d.holderName)}” (<code>${esc(d.holderId)}</code>)`).join(' · ') : '');
      } catch (err) { console.error(err); $('#reserveMsg').textContent = err.message; }
      $('#reserve').disabled = false;
    }
    if (e.target.id === 'clean') {
      $('#clean').disabled = true; $('#cleanMsg').textContent = t('Limpiando…');
      try { const r = await state.store.adminCleanMembers(); $('#cleanMsg').textContent = t('Listo: {n} fichas limpiadas de {m}.', { n: r.cleaned, m: r.total }); }
      catch (err) { console.error(err); $('#cleanMsg').textContent = err.message; }
      $('#clean').disabled = false;
    }
    if (e.target.id === 'add' && $('#addSel').value) {
      const u = users.find(x => x.uid === $('#addSel').value); await state.store.addGlobalViewer(u); renderAdmin();
    }
  };
}

// ---------- Pantalla pública (sin login) ----------
async function renderPublic() {
  $('#tabs').hidden = true; $('#btnAuth').hidden = true; $('#clanSelect').hidden = true;
  main().innerHTML = loadingHtml();
  try {
    const clans = (await state.store.listPublicClans()).sort((a, b) => a.name.localeCompare(b.name));
    main().innerHTML = `<p><a href="${esc(location.pathname)}">← Ir a la app</a></p>` + (clans.map(c => `<div class="card tablewrap"><h2>${esc(c.name)}</h2>
      <p class="muted">${esc(c.season)} · actualizado ${esc(c.lastDate)} · ${c.playerCount} jugadores</p>
      <table><thead><tr><th class="l">#</th><th class="l">Jugador</th><th>Rango</th><th>WR ataque</th><th>WR defensa</th><th>Participación</th></tr></thead><tbody>
      ${(c.ranking || []).map((r, i) => `<tr><td class="l">${i + 1}</td><td class="l">${esc(r.name)}</td><td>${r.rank != null ? 'S.Rank.' + r.rank : ''}</td>
        <td style="${heat(r.atkWr)}">${pct(r.atkWr)}</td><td style="${heat(r.defWr)}">${pct(r.defWr)}</td><td>${pct(r.participation)}</td></tr>`).join('')}
      </tbody></table></div>`).join('') || '<div class="card">Ningún clan ha publicado su ranking todavía.</div>');
  } catch (e) { main().innerHTML = `<div class="card err-msg">${esc(e.message)}</div>`; }
}

boot().catch(err => { console.error(err); main().innerHTML = `<div class="card err-msg">Error al iniciar: ${esc(err.message)}</div>`; });
