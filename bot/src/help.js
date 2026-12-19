// Textos de /help: instalación paso a paso, resumen de comandos y la ayuda detallada de cada comando (es / en).
const COLOR = 0x4f8cff, OK = 0x3ba55d;
export const APP_ID = '1583854699453354174'; // Application ID del bot (público): link de invitación del sitio (bot.html)
export const inviteUrl = appId => `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot+applications.commands&permissions=117760`;

const INSTALL = {
  es: link => ['🛠️ Instalar el bot en tu servidor', [
    `**1.** Invita el bot: [link de invitación](${link}) (necesitas *Gestionar servidor*).`,
    '**2.** Crea un canal de texto **privado** para las capturas (ej. `#gw-storage`). Ahí el bot guarda las imágenes de tu clan.',
    '**3.** En ese canal → *Editar canal* → *Permisos* → agrega el bot con: Ver canal, Enviar mensajes, Adjuntar archivos, Insertar enlaces y Leer el historial.',
    '**4.** Busca el **código de tu clan** en el sitio de GW Tracker: pestaña *Clan* → *Código para invitar*.',
    '**5.** Corre `/setup clan:<código> storage:#gw-storage`. El bot prueba que puede escribir en el canal.',
    '**6.** Espera la aprobación del dueño del bot. Después funcionan todos los comandos.',
    '_Para abrir `/create-war` y `/upload-zones` a un rol: Ajustes del servidor → Integraciones → el bot._']],
  en: link => ['🛠️ Install the bot in your server', [
    `**1.** Invite the bot: [invite link](${link}) (you need *Manage Server*).`,
    '**2.** Create a **private** text channel for screenshots (e.g. `#gw-storage`). The bot stores your clan\'s images there.',
    '**3.** In that channel → *Edit Channel* → *Permissions* → add the bot with: View Channel, Send Messages, Attach Files, Embed Links and Read Message History.',
    '**4.** Get your **clan code** from the GW Tracker website: *Clan* tab → *Invite code*.',
    '**5.** Run `/setup clan:<code> storage:#gw-storage`. The bot checks it can post in the channel.',
    '**6.** Wait for the bot owner to approve your server. Then every command works.',
    '_To open `/create-war` and `/upload-zones` to a role: Server Settings → Integrations → the bot._']],
};

const USAGE = {
  es: ['⚔️ Uso en cada GW', [
    '`/create-war` crear la GW y el link público · `/upload-zones` subir mapas · `/zones` resumen y link',
    '`/send-wardata` captura de un duelo · `/tower A3` info de una torre',
    '`/call` · `/uncall` · `/calls` · `/free` reservar torres y ver cuáles quedan libres',
    'Zonas **A** = Left, **B** = Mid, **C** = Right. Torres: `Amain` bastión · `AF1` fortaleza de la derecha, `AF2` la otra · `A1`…`A7` por filas de arriba abajo y de izquierda a derecha. (`z1-5` aún funciona.)',
    '**Ayuda de un comando:** `/help command:/call`']],
  en: ['⚔️ Every GW', [
    '`/create-war` create the war and public link · `/upload-zones` upload maps · `/zones` summary and link',
    '`/send-wardata` duel screenshot · `/tower A3` one tower',
    '`/call` · `/uncall` · `/calls` · `/free` reserve towers and see which are still free',
    'Zones **A** = Left, **B** = Mid, **C** = Right. Towers: `Amain` stronghold · `AF1` right-most fortress, `AF2` the other · `A1`…`A7` by rows, top to bottom, left to right. (`z1-5` still works.)',
    '**Help of one command:** `/help command:/call`']],
};

// [uso, descripción, ejemplos]
export const CMD = {
  'create-war': {
    es: ['`/create-war enemy:<clan> [number:<n>]`', 'Crea una GW nueva contra ese clan y un **link público** (solo lectura, sin login) que dura **24 h 30 min**. Si no pones `number` usa el último + 1. Por defecto solo admins (*Gestionar servidor*).', ['`/create-war enemy:Rivales`', '`/create-war enemy:Rivales number:15`']],
    en: ['`/create-war enemy:<guild> [number:<n>]`', 'Creates a new war against that guild and a **public link** (read-only, no login) valid for **24h30m**. Without `number` it uses last + 1. Admins only by default (*Manage Server*).', ['`/create-war enemy:Rivals`', '`/create-war enemy:Rivals number:15`']] },
  'upload-zones': {
    es: ['`/upload-zones image1:<mapa> [image2] [image3] [war]`', 'Sube de 1 a 3 capturas del **mapa de las zonas** (pantalla completa, que se vea la barra de 3 partes abajo a la derecha: así se sabe la zona). El OCR lee los defensores en ~1 minuto y responde con la lista `Amain`, `AF1`, `A1`… Las torres con ❔ conviene revisarlas en el sitio. Volver a subir una zona reemplaza el mapa y **conserva** la info de sus torres.', ['`/upload-zones image1:left.png image2:mid.png image3:right.png`']],
    en: ['`/upload-zones image1:<map> [image2] [image3] [war]`', 'Upload 1 to 3 **zone map** screenshots (full screen, with the 3-part bar at the bottom right visible: that is how the zone is detected). OCR reads the defenders in ~1 minute and replies with the list `Amain`, `AF1`, `A1`… Check towers marked ❔ on the website. Uploading a zone again replaces the map and **keeps** its towers\' info.', ['`/upload-zones image1:left.png image2:mid.png image3:right.png`']] },
  zones: {
    es: ['`/zones [war]`', 'Resumen de la GW por zona: torres, cuántas tienen info y cuántas están calleadas, más el **link público**. Si el link venció crea uno nuevo por 24 h 30 min.', ['`/zones`', '`/zones war:14`']],
    en: ['`/zones [war]`', 'War summary per zone: towers, how many have info and how many are called, plus the **public link**. If the link expired it creates a new one for 24h30m.', ['`/zones`', '`/zones war:14`']] },
  'send-wardata': {
    es: ['`/send-wardata image:<duelo> [tower:A3] [notes] [war]`', 'Guarda la captura de un **duelo** (pantalla VS: el defensor rival a la izquierda). Sin `tower`, el OCR lee el nombre del defensor y la asigna a su torre (~1 min); ⚠️ *probable* = revisa que sea esa. Con `tower` se guarda **al instante**. `notes` para héroes, velocidad, artefactos… Si mandas la pantalla de una torre (no un duelo), la busca como `/tower image:` y no la guarda.', ['`/send-wardata image:duelo.png`', '`/send-wardata image:duelo.png tower:B4 notes:speed 280, Arby`']],
    en: ['`/send-wardata image:<duel> [tower:A3] [notes] [war]`', 'Saves a **duel** screenshot (VS screen: enemy defender on the left). Without `tower`, OCR reads the defender\'s name and matches the tower (~1 min); ⚠️ *probable* = double-check it. With `tower` it is saved **instantly**. `notes` for heroes, speed, artifacts… If you send a tower screen (not a duel), it is looked up like `/tower image:` and not saved.', ['`/send-wardata image:duel.png`', '`/send-wardata image:duel.png tower:B4 notes:speed 280, Arby`']] },
  tower: {
    es: ['`/tower <código> [war]` o `/tower image:<captura>`', 'Info de una torre: defensor, quién la tiene calleada, notas y las 4 capturas más nuevas. Código = zona (A Left, B Mid, C Right) + torre: `main` bastión, `F1` fortaleza de la derecha, `F2` la otra, `1`…`7` por filas de arriba abajo y de izquierda a derecha. El sitio muestra los mismos nombres. El formato viejo `z1-5` también sirve. **Sin código**: manda la pantalla que sale al tocar una torre en el juego (nombre, Victory/Draw/Defeat, Defense 260/800) y el bot la busca por el nombre del defensor; la vida máxima separa torre (200), fortaleza (400+) y bastión (~800).', ['`/tower A3`', '`/tower BF1`', '`/tower image:torre.png`']],
    en: ['`/tower <code> [war]` or `/tower image:<screenshot>`', 'One tower\'s info: defender, who called it, notes and the 4 newest screenshots. Code = zone (A Left, B Mid, C Right) + tower: `main` stronghold, `F1` right-most fortress, `F2` the other, `1`…`7` by rows, top to bottom, left to right. The website shows the same names. The old `z1-5` format still works. **No code**: send the screen you get when you tap a tower in the game (name, Victory/Draw/Defeat, Defense 260/800) and the bot finds it by the defender\'s name; the max HP tells tower (200), fortress (400+) and stronghold (~800) apart.', ['`/tower A3`', '`/tower BF1`', '`/tower image:tower.png`']] },
  call: {
    es: ['`/call <torre> [note]`', 'Reserva una torre para atacarla tú. Si otro ya la calleó, avisa **quién y desde cuándo** y no la reserva: así nadie gasta fichas en una torre que ya tiene dueño o está muerta.', ['`/call A3`', '`/call BF2 note:voy en 5 min`']],
    en: ['`/call <tower> [note]`', 'Reserves a tower for you. If someone already called it, it says **who and since when** and does not reserve it, so nobody wastes attacks on a taken or dead tower.', ['`/call A3`', '`/call BF2 note:going in 5 min`']] },
  uncall: {
    es: ['`/uncall <torre>`', 'Libera una torre que calleaste. Solo quien la calleó o un admin (*Gestionar servidor*).', ['`/uncall A3`']],
    en: ['`/uncall <tower>`', 'Releases a tower you called. Only whoever called it or an admin (*Manage Server*).', ['`/uncall A3`']] },
  calls: {
    es: ['`/calls`', 'Lista las torres calleadas de la GW actual: quién y hace cuánto.', ['`/calls`']],
    en: ['`/calls`', 'Lists the called towers of the current war: who and how long ago.', ['`/calls`']] },
  free: {
    es: ['`/free [zone]`', 'Torres **sin callear**, separadas por zona. ✅ = ya tiene info (capturas). Con `zone` muestra solo esa zona.', ['`/free`', '`/free zone:Mid (B)`']],
    en: ['`/free [zone]`', 'Towers **not called yet**, grouped by zone. ✅ = already has info (screenshots). With `zone` only that zone.', ['`/free`', '`/free zone:Mid (B)`']] },
  setup: {
    es: ['`/setup clan:<código> storage:<canal privado>`', 'Para **otro servidor**: lo vincula a su clan y elige el canal privado donde se guardan sus capturas. Queda pendiente hasta que el dueño del bot lo aprueba. Volver a correrlo con el mismo clan solo cambia el canal. Requiere *Gestionar servidor*. Ver `/help` para el paso a paso.', ['`/setup clan:AbC123xyz storage:#gw-storage`']],
    en: ['`/setup clan:<code> storage:<private channel>`', 'For **another server**: links it to its clan and picks the private channel for its screenshots. Pending until the bot owner approves it. Running it again with the same clan only changes the channel. Needs *Manage Server*. See `/help` for the step-by-step.', ['`/setup clan:AbC123xyz storage:#gw-storage`']] },
  servers: {
    es: ['`/servers`', 'Solo el dueño del bot, en su servidor: lista los servidores que usan el bot (✅ activo, ⏳ pendiente, ⛔ revocado) con su ID y clan.', ['`/servers`']],
    en: ['`/servers`', 'Bot owner only, in the home server: lists servers using the bot (✅ active, ⏳ pending, ⛔ revoked) with their ID and clan.', ['`/servers`']] },
  'approve-server': {
    es: ['`/approve-server server:<id> [action:revoke]`', 'Solo el dueño del bot, en su servidor: aprueba un servidor que pidió `/setup`, o lo corta con `action:revoke` (deja de funcionar todo, también sus imágenes).', ['`/approve-server server:123456789012345678`', '`/approve-server server:123456789012345678 action:revoke`']],
    en: ['`/approve-server server:<id> [action:revoke]`', 'Bot owner only, in the home server: approves a server that ran `/setup`, or cuts it off with `action:revoke` (everything stops, images too).', ['`/approve-server server:123456789012345678`', '`/approve-server server:123456789012345678 action:revoke`']] },
};

export function helpEmbeds(appId, lang, command) {
  if (command && CMD[command]) {
    const [use, desc, ex] = CMD[command][lang];
    return [{ color: COLOR, title: '/' + command, description: `${use}\n\n${desc}\n\n**${lang === 'es' ? 'Ejemplos' : 'Examples'}**\n${ex.join('\n')}` }];
  }
  const [t1, d1] = INSTALL[lang](inviteUrl(appId)), [t2, d2] = USAGE[lang];
  return [{ color: COLOR, title: t1, description: d1.join('\n') }, { color: OK, title: t2, description: d2.join('\n') }];
}
