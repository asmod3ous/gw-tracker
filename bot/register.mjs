// Registra los comandos de forma global (sirven en todos los servidores donde esté el bot) y borra los que
// quedaron registrados solo en el servidor de casa, para que no salgan repetidos.
// DISCORD_TOKEN=… DISCORD_APP_ID=… [DISCORD_GUILD_ID=…] node register.mjs
import { COMMANDS } from './src/commands.js';
import { api } from './lib/discord.js';
const { DISCORD_TOKEN, DISCORD_APP_ID, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_APP_ID) { console.error('Faltan DISCORD_TOKEN o DISCORD_APP_ID'); process.exit(1); }
const r = await api(DISCORD_TOKEN, `/applications/${DISCORD_APP_ID}/commands`, { method: 'PUT', body: COMMANDS.map(c => ({ ...c, contexts: [0] })) });
console.log('Comandos globales:', r.map(c => '/' + c.name).join(' '));
if (DISCORD_GUILD_ID) { await api(DISCORD_TOKEN, `/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`, { method: 'PUT', body: [] }); console.log('Comandos del servidor de casa borrados (quedan los globales)'); }
