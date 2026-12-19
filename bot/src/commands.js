// Comandos de barra del bot (en inglés). Se registran con `node register.mjs` (lo hace el deploy).
// default_member_permissions "32" = Manage Server: create-war y upload-zones quedan solo para admins por defecto;
// se puede abrir a un rol en Ajustes del servidor → Integraciones → (el bot) sin tocar el código.
const STR = 3, INT = 4, CH = 7, ATT = 11;
export const HELP_TOPICS = ['create-war', 'upload-zones', 'zones', 'send-wardata', 'tower', 'call', 'uncall', 'calls', 'free', 'setup', 'servers', 'approve-server'];
const war = { type: INT, name: 'war', description: 'GW number (default: the latest war)', min_value: 1, max_value: 9999 };
const tower = (required = true) => ({ type: STR, name: 'tower', description: 'Tower: A3 (Left, tower 3), BF1 (Mid, fortress 1), Cmain (Right, stronghold)', required, max_length: 8 });

export const COMMANDS = [
  { name: 'help', description: 'How to install and use the bot, or the help of one command', options: [
    { type: STR, name: 'command', description: 'Show the detailed help of this command', choices: HELP_TOPICS.map(c => ({ name: '/' + c, value: c })) },
    { type: STR, name: 'language', description: 'Language', choices: [{ name: 'English', value: 'en' }, { name: 'Español', value: 'es' }] }] },
  { name: 'create-war', description: 'Create a new Guild War and a public link valid for 24h30m', default_member_permissions: '32', options: [
    { type: STR, name: 'enemy', description: 'Enemy guild name', required: true, max_length: 40 },
    { type: INT, name: 'number', description: 'GW number (default: last + 1)', min_value: 1, max_value: 9999 }] },
  { name: 'upload-zones', description: 'Upload zone map screenshots (Left/Mid/Right); towers and names are read by OCR', default_member_permissions: '32', options: [
    { type: ATT, name: 'image1', description: 'Zone map screenshot', required: true },
    { type: ATT, name: 'image2', description: 'Another zone map screenshot' },
    { type: ATT, name: 'image3', description: 'Another zone map screenshot' }, war] },
  { name: 'zones', description: 'Show the zones of the current war and the public link', options: [war] },
  { name: 'send-wardata', description: 'Send a duel screenshot; it is matched to the enemy tower automatically', options: [
    { type: ATT, name: 'image', description: 'Duel (VS) screenshot (a tower screen is looked up instead)', required: true },
    tower(false),
    { type: STR, name: 'notes', description: 'Notes (heroes, speed, artifacts…)', max_length: 300 }, war] },
  { name: 'tower', description: 'Show the info of one tower (A3, BF1, Cmain) or find it from a tower screenshot', options: [tower(false),
    { type: ATT, name: 'image', description: 'Or: screenshot of the screen you get when you tap a tower (name + Defense)' }, war] },
  { name: 'call', description: 'Call (reserve) a tower so nobody else attacks it', options: [tower(), { type: STR, name: 'note', description: 'Optional note', max_length: 100 }] },
  { name: 'uncall', description: 'Release a tower you called', options: [tower()] },
  { name: 'calls', description: 'List the called towers of the current war' },
  { name: 'free', description: 'Towers not called yet, by zone', options: [
    { type: INT, name: 'zone', description: 'Only this zone', choices: [[1, 'Left (A)'], [2, 'Mid (B)'], [3, 'Right (C)']].map(([value, name]) => ({ name, value })) }] },
  // otros servidores: vincular su clan (lo aprueba el dueño del bot desde su servidor)
  { name: 'setup', description: 'Link this server to your clan (needs the bot owner\'s approval)', default_member_permissions: '32', options: [
    { type: STR, name: 'clan', description: 'Clan invite code (shown on the website)', required: true, max_length: 40 },
    { type: CH, name: 'storage', description: 'PRIVATE text channel where the bot stores screenshots', required: true, channel_types: [0] }] },
  { name: 'servers', description: 'Bot owner: list servers using the bot', default_member_permissions: '32' },
  { name: 'approve-server', description: 'Bot owner: approve or revoke a server', default_member_permissions: '32', options: [
    { type: STR, name: 'server', description: 'Server ID (see /servers)', required: true, max_length: 25 },
    { type: STR, name: 'action', description: 'approve (default) or revoke', choices: [{ name: 'approve', value: 'approve' }, { name: 'revoke', value: 'revoke' }] }] },
];
