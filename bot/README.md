# Bot de Discord (GW Tracker)

Bot de Discord para la Guild War, gratis y **sin tarjeta de crédito** en ningún servicio:

| Pieza | Dónde corre | Costo |
|---|---|---|
| Comandos de Discord (`src/worker.js`) | Cloudflare Workers, plan Free (100.000 req/día) | $0, sin tarjeta |
| OCR de mapas y duelos (`ocr/run.mjs`) | GitHub Actions de este repo (público = minutos ilimitados) | $0 |
| Datos (GW, torres, duelos, calls) | El mismo Firestore del sitio (plan Spark) | $0 |
| Capturas | Canal privado `gw-storage` de tu Discord (no Firebase) | $0 |

El bot y el sitio comparten los datos: una GW creada en Discord aparece en *Info enemiga* y al revés. Las capturas
que sube el bot se guardan en el canal privado; en Firestore queda solo la URL `{worker}/img/{canal}/{mensaje}`,
que el Worker redirige a la URL vigente del adjunto (las de Discord vencen a las ~24 h). Así hay historial sin
gastar la cuota de Firestore.

## Comandos

| Comando | Qué hace |
|---|---|
| `/create-war enemy:<clan> [number]` | Crea la GW y un **link público por 24 h 30 min** (por defecto solo admins). |
| `/upload-zones image1 [image2] [image3]` | Sube los mapas de las zonas; la zona se detecta sola (barra de abajo a la derecha). OCR ~1 min. Volver a subir una zona conserva la info de sus torres. |
| `/help [command] [language]` | Instalación paso a paso para otro servidor (con el link de invitación) y resumen de comandos; con `command:` la ayuda detallada y ejemplos de ese comando. En español si Discord está en español. Solo lo ve quien lo pide. |
| `/zones [war]` | Resumen por zona (torres, con info, calleadas) y el link público (si venció, crea uno nuevo). |
| `/send-wardata image [tower] [notes]` | Captura del duelo (VS). Sin `tower` el OCR lee al defensor y la asigna a su torre; con `tower:A3` se guarda al tiro. |
| `/tower A3 [war]` | Info de una torre: defensor, call, notas y las últimas 4 capturas. |
| `/tower image:<captura>` | Busca la torre desde la pantalla que sale al tocarla en el juego (nombre del defensor + *Defense 260/800*; la vida máxima separa torre 200, fortaleza 400+ y bastión ~800). No guarda nada. Si esa pantalla llega por `/send-wardata`, hace lo mismo. |
| `/call A3 [note]` | Reserva la torre. Si otro ya la calleó, avisa quién y desde cuándo. |
| `/uncall A3` | Libera la torre (quien la calleó o un admin). |
| `/calls` | Torres calleadas de la GW actual. |
| `/free [zone]` | Torres **sin callear**, separadas por zona (✅ = ya tiene info). |

**Otros servidores** (ver *Varios clanes* abajo):

| Comando | Qué hace |
|---|---|
| `/setup clan:<código> storage:<canal privado>` | Admin de otro servidor: vincula su servidor a su clan. Queda pendiente hasta que lo apruebes. |
| `/servers` | Tú, en tu servidor: lista los servidores que usan el bot y su estado. |
| `/approve-server server:<id> [action:revoke]` | Tú, en tu servidor: aprueba (o corta) un servidor. |

**Capturas del cliente de PC**: el bot y el sitio quitan solos la barra de título y los bordes de la ventana de Windows antes de leer (`gameRect` en `js/intel-core.js`, `cropWindow` en `bot/ocr/run.mjs` y `js/crop.js`); se guarda la captura ya recortada. Las de celular quedan iguales (salvo una franja negra pareja al costado, que también se quita).

**Nombres de torres**: zonas `A` = Left, `B` = Mid, `C` = Right. `Amain` = bastión, `AF1` = fortaleza de más a la derecha (la fort2 del juego), `AF2` = la otra, `A1`…`A7` = torres por filas, de arriba abajo y de izquierda a derecha (`js/towers.js`, diagrama en `img/tower-names.jpg`). El sitio muestra los mismos nombres. `z1-5` sigue funcionando como alias. Los mapas guardados antes de las fortalezas se marcan con *Actions → Bot migrate forts* (primero sin *apply*: solo muestra qué haría).

`/create-war` y `/upload-zones` vienen solo para quienes tienen *Gestionar servidor*. Para abrirlos a un rol:
Ajustes del servidor → Integraciones → el bot → elige el comando y agrega el rol.

## Puesta en marcha (una vez)

### 1. Discord
1. En tu servidor crea un canal de texto **privado** `gw-storage` (para las capturas) y uno de pruebas.
2. Ajustes de usuario → Avanzado → **Modo desarrollador**. Copia el ID del servidor (clic derecho en el ícono) y el del canal `gw-storage`.
3. <https://discord.com/developers/applications> → **New Application**. En *General Information* copia **Application ID** y **Public Key**.
4. Pestaña **Bot** → **Reset Token** → copia el token (secreto). No hace falta activar ningún *Privileged Gateway Intent*.
5. Pestaña **OAuth2 → URL Generator**: marca `bot` y `applications.commands`; en permisos del bot: *View Channels*, *Send Messages*, *Attach Files*, *Embed Links*, *Read Message History*. Abre la URL generada e invita el bot a tu servidor.
6. En `gw-storage` → Editar canal → Permisos → agrega el bot con *Ver canal*, *Enviar mensajes*, *Adjuntar archivos* y *Leer el historial*.

### 2. Firebase
Consola de Firebase → ⚙️ Configuración del proyecto → **Cuentas de servicio** → *Generar nueva clave privada*.
Se descarga un JSON (secreto: da acceso total a Firestore; no lo subas al repo ni lo pegues en un chat).
El **código del clan** es el *Código para invitar* que muestra el sitio.

### 3. Cloudflare (sin tarjeta)
1. Crea una cuenta en <https://dash.cloudflare.com/sign-up> (solo correo).
2. En *Workers & Pages* elige un subdominio `*.workers.dev` si te lo pide.
3. Copia tu **Account ID** (barra lateral de *Workers & Pages* o la URL del panel).
4. *My Profile → API Tokens → Create Token* → plantilla **Edit Cloudflare Workers** → *Continue* → *Create*. Copia el token.

### 4. GitHub
1. Token para que el Worker lance el OCR: <https://github.com/settings/personal-access-tokens/new> → *Only select repositories*: `gw-tracker` → *Repository permissions → Actions: Read and write* → genera y copia.
2. Repo → *Settings → Secrets and variables → Actions → New repository secret*, uno por uno:

| Secret | Valor |
|---|---|
| `DISCORD_APP_ID` | Application ID |
| `DISCORD_PUBLIC_KEY` | Public Key |
| `DISCORD_TOKEN` | token del bot |
| `DISCORD_GUILD_ID` | ID del servidor |
| `STORAGE_CHANNEL_ID` | ID del canal `gw-storage` |
| `CLAN_ID` | código del clan |
| `FIREBASE_SA` | el JSON completo de la cuenta de servicio |
| `GH_DISPATCH_TOKEN` | el token de GitHub del paso 1 |
| `CLOUDFLARE_API_TOKEN` | token de Cloudflare |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID de Cloudflare |

### 5. Desplegar y conectar
1. *Actions → Bot deploy → Run workflow*. Despliega el Worker, le sube los secretos y registra los comandos. En el log del paso *Deploy Worker* sale la URL: `https://gw-bot.<tu-subdominio>.workers.dev`.
2. En el portal de Discord → *General Information* → **Interactions Endpoint URL** = esa URL → *Save* (Discord la prueba; si guarda, quedó).
3. En el canal de pruebas: `/create-war enemy:Prueba`.

Cada push a `main` que toque `bot/` vuelve a desplegar solo.

### Dominio propio (opcional)
Si pasas los DNS de tu dominio a Cloudflare (gratis), en el Worker → *Settings → Domains & Routes* puedes agregar
`bot.tudominio.cl`. Las URLs de imágenes ya guardadas siguen apuntando a `workers.dev`, que sigue funcionando.

## Varios clanes (otros servidores)
Un solo bot sirve a varios clanes: cada servidor de Discord queda vinculado a **un** clan y guarda sus capturas en
**su propio** canal privado. Tu servidor sigue usando los secrets (`DISCORD_GUILD_ID`, `CLAN_ID`, `STORAGE_CHANNEL_ID`)
y no necesita `/setup`.

1. Para que otros puedan invitar el bot: portal de Discord → *Bot* → **Public Bot** activado, y les pasas la URL de invitación (paso 5 de *Discord*).
2. El admin del otro servidor crea un canal privado, agrega el bot con los permisos del paso 6 y corre `/setup clan:<código para invitar de su clan> storage:#su-canal`. El bot prueba que puede escribir ahí.
3. Te llega un aviso en tu `gw-storage` con el comando listo: `/approve-server server:<id>`. Hasta que lo apruebes, ese servidor no puede leer ni escribir nada. Así nadie puede enlazar un clan ajeno solo por saber su código.
4. `/approve-server server:<id> action:revoke` lo corta (comandos e imágenes).

Datos: `discordGuilds/{guildId}` `{clanId, clanName, storageChannelId, guildName, status: pending|active|revoked, requestedBy…}` y `discordChannels/{canal}` `{guildId}` (canales de capturas aprobados, para `/img`). Solo el bot los toca.

Los comandos se registran de forma **global** (sirven en todos los servidores donde esté el bot); el deploy borra los que había solo en tu servidor para que no salgan repetidos.

## Pruebas
- Punta a punta contra el emulador de Firestore, con Discord y GitHub simulados:
  `npx firebase emulators:exec --only firestore --project gwt-test "node bot/test/e2e.test.mjs"`.
  Con `MAP=mapa.png DUEL=duelo.png` también corre el OCR real (antes `cd bot/ocr && npm ci`).
- Solo OCR: `node bot/ocr/run.mjs --local captura1.png captura2.png`.

## Datos nuevos en Firestore (solo el bot, con la cuenta de servicio)
- `clans/{c}/gwars/{g}/calls/{zona}-{towerId}` `{zone, towerId, n, name, userId, user, at}`: un documento por torre calleada; se crea con *precondición de no existir*, así dos `/call` simultáneos no pueden reservar la misma torre.
- `botJobs/{id}`: trabajo de OCR pendiente (incluye el token de la interacción, que dura 15 min); se borra al terminar.

Las reglas de Firestore no dan acceso a estas colecciones a los clientes (la cuenta de servicio no pasa por las reglas).

## Siguiente
- Reconocer la captura de una torre y responder con su info sola (falta la foto de ejemplo).
