# GW Tracker

Tracker de Guild War de Epic Seven. Subes las capturas de **Logs of all the wars → Current Season**, el OCR corre en tu navegador (Tesseract.js), revisas lo leído y se guarda un snapshot semanal en Firebase. Las tablas muestran el diferencial de cada semana y el acumulado de la temporada.

App estática: se publica tal cual en GitHub Pages (Settings → Pages → Deploy from branch → `main` / root).

## Probar sin Firebase
Abre `index.html` desde un servidor estático (`python3 -m http.server`). Con `js/firebase-config.js` en `null` funciona en modo local (datos en el navegador).

## Configurar Firebase
1. Crea un proyecto en Firebase, activa **Authentication → Google** y **Firestore**.
2. En Authentication → Settings → Authorized domains agrega `asmod3ous.github.io`.
3. Pega la config web en `js/firebase-config.js` (las claves del cliente son públicas).
4. Publica las reglas: `firebase deploy --only firestore:rules` (archivo `firestore.rules`).

## Modelo
`clans/{id}` · `members/{uid}` (owner/editor/viewer/pending) · `players/{id}` · `snapshots/{fecha}` con acumulados por jugador. Diferencial semanal = snapshot − snapshot anterior de la misma temporada.

## Prueba del OCR
`cd test && npm i tesseract.js sharp` y `node ocr-sample.mjs sample-game.png` (necesita los traineddata `eng`/`kor` en `lang/`; ver el script).

## OCR con PaddleOCR (nombres CJK, símbolos y números)
Tesseract ubica las filas, columnas y torres, pero para **leer** cada nombre (tabla, mapas y duelos) y cada celda de números de la tabla se usa además **PaddleOCR PP-OCRv6 small** (`models/ppocr/`, ONNX) con onnxruntime-web, que lee casi perfecto chino simplificado/tradicional, japonés, latino y símbolos (`js/paddle-rec.js`, cargado por `js/paddle.js` solo al pulsar *Leer capturas*; ~21 MB la primera vez, luego queda en caché). Si no carga, todo sigue funcionando solo con Tesseract.
- **Nombres**: gana Paddle salvo que Tesseract vea coreano (Paddle no trae hangul) (`pickName` en `js/ocr-core.js`; en mapas/duelos `readWord` en `js/intel-core.js`, que prueba 2 tamaños × máscara/recorte crudo y descarta lecturas cortadas, `pickConsensus`). Con Paddle seguro ya no se lanzan los workers de cada idioma, así que leer un mapa es más rápido.
- **Números**: cada celda (Wins/Draws/Losses) se lee línea por línea con Paddle (`readLines`), lo que evita "2 Draw(s)" → "20raw(s)" o "2 Losses" → "2105565"; lo que Paddle no lea lo completa Tesseract (`pickCell`). Si las 3 líneas salen seguras no se marca "OCR dudoso" por diferencias con la pasada global.
- Con tus capturas de prueba: mapas del rival 29/30 nombres exactos (antes ~14/30), tabla 36/36 nombres y todos los números bien.
- Pruebas: `node test/paddle.test.mjs` (unitarias) y `node test/paddle-sample.mjs captura.png …` (OCR real en Node: tabla, mapa o duelo; requisitos en el script).

## Administrador global y reglas
- `admins/{uid}`: super admin. **Solo se crea a mano** en la consola de Firebase (Firestore → colección `admins` → documento con ID = tu UID, cualquier campo). Ningún cliente puede escribir ahí.
- `globalViewers/{uid}`: lectura de todos los clanes; los gestiona un admin desde la pestaña **Admin**.
- Cada persona solo ve su clan. La pantalla pública (`?public`) muestra los rankings que cada dueño decide publicar.
- Semanas: cada registro guarda `weekNo` (semana de la temporada); la primera carga es línea base acumulada. Posibles = 9 × semanas activas de cada jugador; lo no usado es "undone" (derrota). Jugadores que desaparecen quedan como retirados.
- Tests de reglas: `npm i firebase-tools @firebase/rules-unit-testing firebase` y `npx firebase emulators:exec --only firestore --project gwt-test "node test/rules.test.mjs"` (con `firestore.rules` y `firebase.json` en la carpeta de trabajo).

## Comunidades (rol intermedio)

Jerarquía: **super admin** (`admins/{uid}`) > **admin de comunidad** > dueño/editor de clan > miembro.

- `communities/{cid}` {name}, con subcolecciones `clans/{clanId}` y `admins/{uid}` (solo nick, nunca correo).
- `clanLinks/{clanId}` {communityId, name}: enlace inverso que usan las reglas para saber a qué comunidad pertenece un clan (un clan solo puede estar en una).
- `users/{uid}/communities/{cid}`: índice para que cada admin de comunidad encuentre la suya.
- Solo el super admin escribe `communities`, `clanLinks` y los índices. Un admin de comunidad **lee** todo lo de los clanes de su comunidad (jugadores, snapshots, miembros con nick) pero **no escribe datos**; sí puede cambiar roles (owner/editor/viewer/pending), quitar miembros y renombrar/ajustar el clan.
- Correos y nombres reales siguen en `users/{uid}`, legible solo por el propio usuario y el super admin.
- UI: pestaña **Comunidad** (super admin: CRUD de comunidades, clanes y administradores; admin de comunidad: resumen transversal y ranking entre clanes).

## Administración de clanes
- **Admin → Clanes** (solo super admin): tabla con todos los clanes (código, dueños, miembros, jugadores, registros, último registro, fecha de creación). Los nombres repetidos sin distinguir mayúsculas se marcan como *posible duplicado*.
- **Renombrar**: dueño, super admin o admin de la comunidad del clan. **Eliminar**: dueño o super admin; hay que escribir el nombre del clan para confirmar y borra jugadores, registros, miembros, ranking público y enlace a comunidad.
- **Fusionar** (solo super admin): mueve jugadores (se unen por nombre/alias), registros (en la misma fecha gana el clan destino y se agregan los jugadores que falten) y miembros (conservan el rol más alto) al clan destino, actualiza el índice de cada miembro y luego borra el duplicado.
- **Nombres únicos**: `clanNames/{clave}` → `{clanId, name}`, donde la clave es el nombre en minúsculas con los espacios colapsados (`clanNameKey` en `js/store.js` = `nameKey()` en `firestore.rules`). Crear o renombrar un clan exige reservar la clave en el mismo batch, así que dos clanes no pueden llamarse igual aunque alguien se salte la interfaz. Al renombrar se libera el nombre anterior; al borrar o fusionar se libera el del clan borrado.
- **Un clan por usuario**: `clanOwners/{uid}` → `{clanId}` se crea junto con el clan y las reglas no dejan crear otro mientras exista. El super admin (`admins/{uid}`) no tiene límite. Al borrar el clan se libera el cupo.
- **Migración** (una vez, se puede repetir): Admin → *Nombres únicos* → *Reservar nombres de clanes existentes*. Reserva el nombre de cada clan existente (si hay repetidos se lo queda el más antiguo) y registra el clan que creó cada usuario; los repetidos se listan para renombrarlos o fusionarlos. No borra nada; los clanes sin reserva siguen funcionando, solo que no se pueden renombrar a un nombre tomado.
- Pruebas: `node test/unique.test.mjs` (mismo comando `emulators:exec`).
- Prueba de fusión contra el emulador: `node test/merge.test.mjs` (mismo comando `emulators:exec` que las reglas).

## Interfaz
- Inicio: pestaña **Temporada** (dashboard con MVP, mejor ataque/defensa, tops). **Cargar capturas** es la última pestaña; el motor OCR (Tesseract.js y sus modelos) se descarga solo al pulsar *Leer capturas*.
- Imágenes para compartir (pestaña **Temporada**): *Exportar como imagen* descarga la tabla completa como PNG, en el orden en que esté ordenada en pantalla. La **Tarjeta para compartir** es un resumen de KPIs de 1080×1350 (MVP, mejor ataque/defensa, más victorias, muro, jugador de la semana, asistencia perfecta) con *Descargar*, *Copiar* y, en celulares, *Compartir*. Se dibujan en `<canvas>` sin librerías (`js/share-image.js`).
- Idioma español/inglés (selector arriba a la derecha, se recuerda en el navegador). La app está escrita en español; el inglés se aplica traduciendo el DOM con `js/i18n-en.js`.
- MVP = 100 × (55% WR ataque + 25% participación + 20% WR defensa), mínimo 50% de participación.
- Validación de números: si una fila tiene más ataques que fichas en el periodo (típico: el ícono leído como dígitos, "806" en vez de "6"), la revisión quita esos dígitos sobrantes si así cuadra y lo avisa; si aún no cuadra, no deja guardar. En **Semanas** los W / D / L de cada jugador son editables (valor de la semana; se guarda como acumulado). Prueba: `test/review-icon.test.mjs`.
- Validación de nombres: los parecidos exigen más con nombres cortos (≥85% hasta 4 letras, ≥80% hasta 6); si otro jugador está casi igual de cerca se marca como ambiguo. Dos lecturas que apuntan al mismo jugador se unen solo si sus números cuadran; si no, la más dudosa queda sin asignar. Se avisa cuando dos jugadores tienen exactamente los mismos números, cuando una fila nueva se parece a alguien que falta, cuando muchos tienen muy pocos ataques (dígitos perdidos o pestaña equivocada) y se pide confirmar antes de guardar acumulados que bajan.
- Semana perdida: la semana de una carga nueva se calcula por la fecha (anterior + semanas transcurridas), así que si faltan capturas de una semana el periodo cubre las dos y las fichas cuadran. En **Semanas** se puede corregir el N° de semana de un registro guardado (recalcula fichas, semanas y no hechos automáticos de ese registro y del siguiente). Si un registro guardado quedó mal leído y no hay capturas para rehacerlo, no hace falta borrarlo: en la carga siguiente, los jugadores que no cuadran con él se pueden marcar con *Registro anterior mal: usar esta como base*; su entrada lleva `rebase: true`, el registro malo se ignora para ellos (semanas y no hechos se cuentan desde la semana 1) y en Semanas aparecen como *Base corregida*. Si una fila **no estaba en el registro anterior** pero sus ataques no caben en las fichas del periodo y sí en las de la temporada (típico: la semana pasada su nombre se leyó distinto y quedó como otro jugador), ya no se bloquea con "Más ataques que fichas": se marca sola como base desde la semana 1 (botón *Deshacer: contar solo este periodo* si de verdad entró ahora). Prueba: `test/validation.test.mjs` (`unit` para solo las funciones).
- **Unir jugadores** (pestaña **Jugadores**, columna *Unir con…*): si un nombre mal leído creó un jugador repetido, se elige el jugador correcto y los registros del repetido pasan a él, su nombre queda como alias (para que el OCR lo reconozca la próxima vez) y el repetido se borra (si quien une es editor y no dueño, queda inactivo y sin registros). Se recalculan semanas y no hechos de los periodos que antes contaban como "nuevo" o como base automática. No se puede unir si los dos aparecen en el mismo registro. Funciones: `mergePlayerSnapshots` en `js/stats.js`. Prueba de interfaz: `node test/ui-merge.mjs` (mismo `.tmp-js/` con un `ocr.js` que devuelve `globalThis.__rows`).
- Capturas reenviadas por WhatsApp (llegan reducidas a ~1280 px): el OCR suele pegar el número a la palabra y leer su primera letra como dígito ("2 Draw(s)" → `20raw(s)`, "0 Losses" → `0105565`/`0losses`). `fixGluedWord` (en `js/parser.js`) lo repara antes de leer el número. Si el recorte de una celda alcanza una línea de la fila de arriba, se usan las tres líneas seguidas Wins/Draw/Losses. Si el "S.Rank" de una fila sale pegado al avatar se ajusta su caja a la de las demás, y si no se lee se crea la fila igual desde el nombre (rango vacío, se escribe en la revisión). En nombres, "rn" y "m" cuentan como iguales. Pruebas: `node test/parser-glued.test.mjs` y `node test/week7-sim.mjs` (carga completa de semana 7 con lo que el OCR leyó de 8 capturas reales, `test/fixtures/week7-whatsapp-rows.json`; misma preparación de `.tmp-js/` que las pruebas de interfaz, con un `ocr.js` que devuelve ese archivo).
- Pruebas de interfaz: `test/ui-harness.mjs` y `test/ui-smoke.mjs` (jsdom; copiar `js/` a `test/.tmp-js/` con `firebase-config.js` en `null`).

## Info enemiga (mapa de la GW por torre)

Pestaña **Info enemiga**: por cada GW (clan rival + N° de GW) se guardan los mapas de las 3 zonas y las capturas de los duelos, asociadas a la torre del rival.

- **Crear la GW** (dueño/editor): nombre del clan rival y número de GW.
- **Subir capturas**: se pueden mezclar mapas y duelos. Un mapa se reconoce por la barra de 3 segmentos de abajo a la derecha (izquierda = zona 1, centro = 2, derecha = 3) y por los anillos verdes de las torres; el bastión (candado, al centro) se agrega siempre. Del mapa se lee el nombre de cada defensor (OCR en el navegador, inglés + coreano + chino simplificado) y se revisa antes de guardar: nombres editables, clic en el mapa para agregar una torre que no se detectó, ✕ para quitarla.
- **Duelos** (cualquier miembro, también lector): en la pantalla VS el **defensor (rival) está siempre a la izquierda** y el atacante a la derecha. Se lee el nombre de la izquierda (encima de su "S.Rank") y se asocia a la torre cuyo nombre más se parece (mismo emparejamiento difuso que los jugadores, comparando también las otras lecturas del OCR de cada torre). Si ninguna torre pasa el umbral pero una se parece al menos a la mitad y ninguna otra le compite, se asigna como **probable** (etiqueta amarilla, para revisarla). Si no hay coincidencia se corrige el nombre del defensor o se elige la torre a mano. Se puede agregar una nota (héroes, velocidad…).
- **Nombres en chino, japonés o coreano**: se leen con PaddleOCR (ver *OCR con PaddleOCR*); lo que sigue es el respaldo con Tesseract. El modelo combinado (inglés+coreano+chino) lee bien latino y coreano, pero confunde los ideogramas. Si una lectura sale dudosa (confianza < 75) se vuelve a leer con coreano, japonés y chino por separado (workers que se descargan solo en ese momento) y se elige por alfabeto (`pickReading` en `js/intel-core.js`), no por confianza, porque esa no es comparable entre idiomas. Prueba: `node test/intel-core.test.mjs`.
- **Consulta**: resumen "con info / torres" por zona, mapa con marcadores (verde = ya tiene capturas, con el número) y lista de torres; al abrir una torre se cargan sus capturas (clic para verlas en grande). Quien subió una captura, o un dueño/editor, puede moverla a otra torre o borrarla.
- Volver a subir el mapa de una zona reemplaza el anterior y conserva las torres cuyo nombre coincide (o, si el nombre antes salió mal leído, la que está en la misma posición), así sus duelos siguen asociados. Sirve para corregir de una vez los nombres de una GW leída con el OCR anterior.
- **Link público** (dueño/editor): *Compartir link público (24 h)* genera `…/?g=XXXXXXXXXX`: 10 caracteres al azar, sin nombres ni ids. Quien lo abre ve la GW en solo lectura y sin login (mapas, torres con info, capturas y notas; no el nick de quien subió cada captura). Vence solo a las 24 h; *Nuevo link* crea otro por 24 h y el anterior deja de funcionar; *Dejar de compartir* lo corta al instante. Datos: `sharedGw/{código}` {clanId, gid, expiresAt, createdBy} (se lee solo con el código exacto, no se puede listar) y `share` {code, expiresAt} en la GW; mientras está vigente, las reglas dejan leer esa GW, sus zonas y capturas sin login. Nada más del clan queda visible.
- **Modelo**: `clans/{id}/gwars/{gid}` {enemy, number, share?} · `zones/{1|2|3}` {image, towers:[{id,name,x,y,stronghold?}]} · `reports/{rid}` {zone, towerId, name, read[], notes, createdBy, nick} · `reportImages/{rid}` {image}. Las capturas se guardan comprimidas (JPEG) dentro de Firestore, sin Firebase Storage (que hoy exige el plan Blaze); la imagen del duelo va en un documento aparte para que la lista cargue rápido.
- Pruebas: `test/intel-rules.test.mjs` (reglas, mismo comando `emulators:exec`), `test/ui-intel.mjs` (interfaz con jsdom y OCR simulado, `LANGSET=es`) y `test/intel-ocr-sample.mjs mapa.png duelo.png` (OCR real en Node).

## Bot de Discord

`bot/`: bot de Discord para la GW (crear GW con link público de 24 h 30 min, subir zonas y duelos con OCR, consultar torres como `/tower A3` y reservarlas con `/call`). Corre gratis y sin tarjeta en Cloudflare Workers; el OCR corre en GitHub Actions y las capturas se guardan en un canal privado de Discord, no en Firestore. Comparte los datos con *Info enemiga*. Puesta en marcha y comandos: [`bot/README.md`](bot/README.md). Página pública del bot para otros clanes (botón *Añadir a tu servidor*, guía de configuración y comandos en español e inglés): `bot.html`, enlazada desde el encabezado del sitio; la ayuda de cada comando sale de `bot/src/help.js`, la misma que muestra `/help`.

- Nombres de torres (`js/towers.js`, siempre en inglés): zonas **A** = Left, **B** = Mid, **C** = Right; `Amain` = bastión; `AF1` = la fortaleza de más a la derecha (la *fort2* del juego) y `AF2` la otra; `A1`…`A7` = torres normales por filas, de arriba abajo y de izquierda a derecha (una fila = alturas a menos de 8% de la anterior). El nombre se calcula por posición y no se guarda: capturas y calls apuntan al id de la torre, así que nunca cambian de torre. El formato viejo `z1-5` se acepta como alias. Diagrama: `img/tower-names.jpg`.
- Fortalezas: al leer un mapa se marcan con `fort: true` si el ícono del anillo es una torre alta (≈2× más alto que ancho; la casita de las torres normales es ≈1×), `ringGlyph` en `js/intel-core.js`. En *Editar torres* se puede marcar o desmarcar a mano. Para los mapas guardados antes: *Actions → Bot migrate forts* (sin *apply* solo muestra qué haría; `bot/ocr/migrate-forts.mjs`). Pruebas: `node bot/test/towers.test.mjs`.
