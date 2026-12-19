// Página del bot de Discord (bot.html): botón para añadirlo a un servidor, guía de configuración y lista de
// comandos, en español e inglés. La ayuda de cada comando sale de bot/src/help.js, la misma que muestra /help.
import { CMD, APP_ID, inviteUrl } from '../bot/src/help.js';

const LS = 'gwt.lang';
let lang = (() => { try { return localStorage.getItem(LS); } catch { return null; } })() || (String(navigator.language || 'es').startsWith('es') ? 'es' : 'en');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Markdown de Discord mínimo -> HTML (`código`, **negrita**, *cursiva*, _cursiva_, [texto](url)). */
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s).,:;]|$)/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

const INVITE = inviteUrl(APP_ID);
const ICON_ADD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/></svg>';
const ICON_GUIDE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7M9 11h5"/></svg>';
const ICON_CMD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17l6-6-6-6M12 19h8"/></svg>';

const T = {
  es: {
    title: 'Bot de Discord · GW Tracker', sub: 'Bot de Discord', foot: 'Gratis. Las capturas se guardan en un canal privado de tu servidor, no en el sitio.',
    h: 'Bot de Discord para la Guild War',
    lead: 'Sube los mapas de las 3 zonas y los duelos desde Discord: el bot lee los nombres con OCR, asigna cada duelo a su torre y reserva torres con /call para no gastar fichas en torres muertas. Todo queda también en este sitio.',
    add: 'Añadir a tu servidor', guide: 'Guía de configuración', cmds: 'Comandos',
    setupH: 'Configurar tu servidor', setupLead: 'Lo hace un admin del servidor una sola vez (unos 5 minutos).',
    steps: [
      ['Invita el bot', `Pulsa <a href="${INVITE}" target="_blank" rel="noopener">Añadir a tu servidor</a>, elige tu servidor y autoriza. Necesitas el permiso <b>Gestionar servidor</b>. El link ya pide solo los permisos necesarios.`],
      ['Crea un canal privado para las capturas', 'Crea un canal de texto (por ejemplo <code>#gw-storage</code>) y activa <b>Canal privado</b>. Ahí el bot guarda las imágenes de los mapas y duelos de tu clan; nadie más las ve.'],
      ['Dale permisos al bot en ese canal', 'Clic derecho en el canal → <b>Editar canal</b> → <b>Permisos</b> → <b>+</b> → elige el bot y activa:'],
      ['Busca el código de tu clan', 'En este sitio, pestaña <b>Clan</b> → <b>Código para invitar</b>. Es el mismo código con el que los miembros se unen.'],
      ['Vincula el servidor', 'En cualquier canal escribe <code>/setup clan:&lt;código&gt; storage:#gw-storage</code>. El bot prueba que puede escribir en el canal y envía la solicitud.'],
      ['Espera la aprobación', 'El dueño del bot aprueba el servidor (así nadie puede usar un clan ajeno). Cuando esté aprobado funcionan todos los comandos. Para empezar: <code>/create-war enemy:&lt;clan rival&gt;</code>.'],
    ],
    perms: [['Ver canal', 'para encontrar el canal'], ['Enviar mensajes', 'para guardar cada captura'], ['Adjuntar archivos', 'las capturas van como adjunto'], ['Insertar enlaces', 'para mostrar las imágenes'], ['Leer el historial de mensajes', 'para volver a mostrar capturas antiguas']],
    roleNote: '<b>¿Quién puede usar cada comando?</b> <code>/create-war</code>, <code>/upload-zones</code> y <code>/setup</code> vienen solo para admins. Para abrirlos a un rol (por ejemplo oficiales): Ajustes del servidor → <b>Integraciones</b> → el bot → elige el comando y agrega el rol.',
    towersNote: '<b>Nombres de las torres:</b> zonas <b>A</b> = Left, <b>B</b> = Mid, <b>C</b> = Right. <code>Amain</code> es el bastión, <code>AF1</code> la fortaleza de más a la derecha y <code>AF2</code> la otra, y <code>A1</code>…<code>A7</code> las torres por filas, de arriba abajo y de izquierda a derecha. La pestaña <i>Info enemiga</i> del sitio muestra el mismo nombre sobre cada torre. El formato viejo <code>z1-5</code> sigue funcionando. Las capturas del cliente de PC sirven tal cual: se quita sola la barra de la ventana.',
    diagram: 'Ejemplo con las 3 zonas (a la derecha de cada torre, el nombre que usa el juego):',
    groups: { war: 'Cada GW', calls: 'Calls (reservar torres)', setup: 'Configuración' }, examples: 'Ejemplos', helpNote: 'En Discord, <code>/help</code> muestra esta guía y <code>/help command:/call</code> la ayuda de un comando.',
  },
  en: {
    title: 'Discord bot · GW Tracker', sub: 'Discord bot', foot: 'Free. Screenshots are stored in a private channel of your server, not on the website.',
    h: 'Discord bot for Guild War',
    lead: 'Upload the 3 zone maps and duel screenshots from Discord: the bot reads the names with OCR, matches each duel to its tower and reserves towers with /call so nobody wastes attacks on dead towers. Everything also shows up on this website.',
    add: 'Add to your server', guide: 'Setup guide', cmds: 'Commands',
    setupH: 'Set up your server', setupLead: 'A server admin does this once (about 5 minutes).',
    steps: [
      ['Invite the bot', `Click <a href="${INVITE}" target="_blank" rel="noopener">Add to your server</a>, pick your server and authorize. You need the <b>Manage Server</b> permission. The link only asks for the permissions the bot needs.`],
      ['Create a private channel for screenshots', 'Create a text channel (e.g. <code>#gw-storage</code>) and turn on <b>Private Channel</b>. The bot stores your clan\'s map and duel images there; nobody else sees them.'],
      ['Give the bot permissions in that channel', 'Right-click the channel → <b>Edit Channel</b> → <b>Permissions</b> → <b>+</b> → pick the bot and turn on:'],
      ['Find your clan code', 'On this website: <b>Clan</b> tab → <b>Invite code</b>. It is the same code members use to join.'],
      ['Link the server', 'In any channel type <code>/setup clan:&lt;code&gt; storage:#gw-storage</code>. The bot checks it can post in the channel and sends the request.'],
      ['Wait for approval', 'The bot owner approves the server (so nobody can use someone else\'s clan). Once approved every command works. To start: <code>/create-war enemy:&lt;enemy guild&gt;</code>.'],
    ],
    perms: [['View Channel', 'to find the channel'], ['Send Messages', 'to store each screenshot'], ['Attach Files', 'screenshots are attachments'], ['Embed Links', 'to show the images'], ['Read Message History', 'to show old screenshots again']],
    roleNote: '<b>Who can use each command?</b> <code>/create-war</code>, <code>/upload-zones</code> and <code>/setup</code> are admin-only by default. To open them to a role (e.g. officers): Server Settings → <b>Integrations</b> → the bot → pick the command and add the role.',
    towersNote: '<b>Tower names:</b> zones <b>A</b> = Left, <b>B</b> = Mid, <b>C</b> = Right. <code>Amain</code> is the stronghold, <code>AF1</code> the right-most fortress and <code>AF2</code> the other, and <code>A1</code>…<code>A7</code> the towers by rows, top to bottom and left to right. The website\'s <i>Enemy intel</i> tab shows the same name on each tower. The old <code>z1-5</code> format still works. PC client screenshots work as they are: the window title bar is removed automatically.',
    diagram: 'Example with the 3 zones (to the right of each tower, the in-game label):',
    groups: { war: 'Every war', calls: 'Calls (reserve towers)', setup: 'Setup' }, examples: 'Examples', helpNote: 'In Discord, <code>/help</code> shows this guide and <code>/help command:/call</code> the help of one command.',
  },
};
const GROUPS = { war: ['create-war', 'upload-zones', 'zones', 'send-wardata', 'tower'], calls: ['call', 'uncall', 'calls', 'free'], setup: ['setup', 'servers', 'approve-server'] };

function render() {
  const t = T[lang];
  document.documentElement.lang = lang; document.title = t.title;
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t[el.dataset.t]; });
  document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
  const cmds = Object.entries(GROUPS).map(([g, names]) => `<div class="group">${esc(t.groups[g])}</div>` + names.filter(n => CMD[n]).map(n => {
    const [use, desc, ex] = CMD[n][lang];
    return `<div class="cmd" id="cmd-${n}"><div class="use">${md(use)}</div><div>${md(desc)}</div><div class="ex">${esc(t.examples)}: ${ex.map(md).join(' · ')}</div></div>`;
  }).join('')).join('');
  document.getElementById('page').innerHTML = `
    <section class="hero">
      <h2>${esc(t.h)}</h2>
      <p>${esc(t.lead)}</p>
      <div class="cta">
        <a class="btn discord" href="${INVITE}" target="_blank" rel="noopener">${ICON_ADD}${esc(t.add)}</a>
        <a class="btn" href="#setup">${ICON_GUIDE}${esc(t.guide)}</a>
        <a class="btn" href="#commands">${ICON_CMD}${esc(t.cmds)}</a>
      </div>
    </section>
    <section class="card" id="setup">
      <h2>${esc(t.setupH)}</h2><p class="muted">${esc(t.setupLead)}</p>
      <ol class="steps">${t.steps.map(([h, p], i) => `<li><h3>${esc(h)}</h3><p>${p}</p>${i === 2 ? `<div class="perm">${t.perms.map(([a, b]) => `<b>✅ ${esc(a)}</b><span class="muted">${esc(b)}</span>`).join('')}</div>` : ''}</li>`).join('')}</ol>
      <div class="note">${t.roleNote}</div>
    </section>
    <section class="card" id="commands">
      <h2>${esc(t.cmds)}</h2>
      <div class="note">${t.towersNote}</div>
      <details><summary class="muted">${esc(t.diagram)}</summary><img src="img/tower-names.jpg" alt="A/B/C" style="width:100%;border-radius:8px;margin-top:8px" loading="lazy"></details>
      ${cmds}
      <p class="muted">${t.helpNote}</p>
    </section>`;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => { lang = b.dataset.lang; try { localStorage.setItem(LS, lang); } catch {} render(); }));
render();
