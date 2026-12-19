// Registra los comandos en el servidor de Discord (aparecen al instante).
// DISCORD_TOKEN=… DISCORD_APP_ID=… DISCORD_GUILD_ID=… node register.mjs
import { COMMANDS } from './src/commands.js';
import { api } from './lib/discord.js';
const { DISCORD_TOKEN, DISCORD_APP_ID, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_APP_ID || !DISCORD_GUILD_ID) { console.error('Faltan DISCORD_TOKEN, DISCORD_APP_ID o DISCORD_GUILD_ID'); process.exit(1); }
const r = await api(DISCORD_TOKEN, `/applications/${DISCORD_APP_ID}/guilds/${DISCORD_GUILD_ID}/commands`, { method: 'PUT', body: COMMANDS });
console.log('Comandos registrados:', r.map(c => '/' + c.name).join(' '));
