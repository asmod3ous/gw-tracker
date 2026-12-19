// Ayudas para la API de Discord (Worker y Node 20+).
export const API = 'https://discord.com/api/v10';
export const EPHEMERAL = 64;
export const PERM = { ADMINISTRATOR: 1n << 3n, MANAGE_GUILD: 1n << 5n };

const hex = s => Uint8Array.from(s.match(/../g).map(h => parseInt(h, 16)));

/** Verifica la firma Ed25519 que Discord pone en cada interacción. */
export async function verifyDiscord(publicKey, signature, timestamp, body) {
  if (!signature || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey('raw', hex(publicKey), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, hex(signature), new TextEncoder().encode(timestamp + body));
  } catch { return false; }
}

export async function api(token, path, { method = 'GET', body, form, fetchFn = fetch } = {}) {
  const headers = { 'user-agent': 'DiscordBot (https://github.com/asmod3ous/gw-tracker, 1)' };
  if (token) headers.authorization = 'Bot ' + token;
  if (body && !form) headers['content-type'] = 'application/json';
  for (let i = 0; i < 3; i++) {
    const r = await fetchFn(API + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
    if (r.status === 429 && i < 2) { const j = await r.json().catch(() => ({})); await new Promise(res => setTimeout(res, Math.min(5000, (j.retry_after || 1) * 1000))); continue; }
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`Discord ${method} ${path.split('?')[0].replace(/\/[\w-]{40,}/g, '/…')}: ${r.status} ${j?.message || ''}`);
    return j;
  }
}

/** Arma el multipart de un mensaje con archivos: files = [{name, data: Uint8Array|ArrayBuffer, type?}] */
export function messageForm(payload, files = []) {
  const form = new FormData();
  form.append('payload_json', JSON.stringify({ ...payload, attachments: files.map((f, i) => ({ id: i, filename: f.name })) }));
  files.forEach((f, i) => form.append(`files[${i}]`, new Blob([f.data], { type: f.type || 'application/octet-stream' }), f.name));
  return form;
}

/** Sube un archivo al canal privado de capturas. Devuelve {channelId, messageId, url}. */
export async function storeFile(token, channelId, file, content = '', fetchFn) {
  const m = await api(token, `/channels/${channelId}/messages`, { method: 'POST', form: messageForm({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }, [file]), fetchFn });
  return { channelId, messageId: m.id, url: m.attachments?.[0]?.url || '' };
}

/** URL vigente del primer adjunto de un mensaje (las de Discord vencen a las ~24 h). */
export async function freshUrl(token, channelId, messageId, fetchFn) {
  const m = await api(token, `/channels/${channelId}/messages/${messageId}`, { fetchFn });
  return m?.attachments?.[0]?.url || null;
}

/** Edita la respuesta (diferida) de una interacción. No usa el token del bot sino el de la interacción (15 min). */
export function editOriginal(appId, interactionToken, payload, files = [], fetchFn) {
  const path = `/webhooks/${appId}/${interactionToken}/messages/@original`;
  return files.length ? api(null, path, { method: 'PATCH', form: messageForm(payload, files), fetchFn })
    : api(null, path, { method: 'PATCH', body: { allowed_mentions: { parse: [] }, ...payload }, fetchFn });
}

export const displayName = it => it.member?.nick || it.member?.user?.global_name || it.member?.user?.username || it.user?.username || '?';
export const userId = it => it.member?.user?.id || it.user?.id;
export const hasPerm = (it, p) => { try { const v = BigInt(it.member?.permissions || '0'); return (v & PERM.ADMINISTRATOR) !== 0n || (v & p) !== 0n; } catch { return false; } };

/** Opciones del comando como objeto {nombre: valor}; los adjuntos se resuelven a {url, filename, size, content_type}. */
export function options(it) {
  const out = {};
  for (const o of it.data?.options || []) out[o.name] = o.type === 11 ? it.data.resolved?.attachments?.[o.value] : o.value;
  return out;
}
