// Cliente mínimo de Firestore por REST con una cuenta de servicio (sin SDK), para el Worker de Cloudflare
// y para el job de OCR en GitHub Actions (Node 20+). La cuenta de servicio salta las reglas: el bot valida
// por su cuenta qué clan toca (el del servidor de Discord configurado).

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlStr = s => b64url(new TextEncoder().encode(s));

export const AUTO_ID = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');

// ---------- valores ----------
export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v) } };
  throw new Error('Firestore: tipo no soportado ' + typeof v);
}
export const encodeFields = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, encode(v)]));

export function decode(v) {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('bytesValue' in v) return v.bytesValue;
  return null;
}
export const decodeFields = f => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, decode(v)]));

// ---------- autenticación (JWT de la cuenta de servicio -> access token) ----------
async function signJwt(sa, scope) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64urlStr(JSON.stringify({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + body));
  return head + '.' + body + '.' + b64url(sig);
}

export class Firestore {
  /**
   * @param {object} sa  JSON de la cuenta de servicio (project_id, client_email, private_key)
   * @param {{emulator?:string, fetch?:Function}} opts  emulator = "host:puerto" (pruebas; usa token "owner")
   */
  constructor(sa, opts = {}) {
    this.sa = sa; this.project = opts.projectId || sa.project_id; this.emulator = opts.emulator; this.fetch = opts.fetch || ((...a) => fetch(...a));
    this.root = `projects/${this.project}/databases/(default)/documents`;
    this.base = (this.emulator ? `http://${this.emulator}` : 'https://firestore.googleapis.com') + '/v1/' + this.root;
    this.token = null; this.tokenExp = 0;
  }
  async auth() {
    if (this.emulator) return 'owner';
    if (this.token && Date.now() < this.tokenExp) return this.token;
    const r = await this.fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + await signJwt(this.sa, 'https://www.googleapis.com/auth/datastore') });
    const j = await r.json();
    if (!r.ok) throw new Error('Google OAuth: ' + (j.error_description || j.error || r.status));
    this.token = j.access_token; this.tokenExp = Date.now() + (j.expires_in - 120) * 1000;
    return this.token;
  }
  async req(url, init = {}) {
    const r = await this.fetch(url, { ...init, headers: { authorization: 'Bearer ' + await this.auth(), 'content-type': 'application/json', ...(init.headers || {}) } });
    if (r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error('Firestore ' + r.status + ': ' + (j.error?.message || '')); e.status = r.status; e.code = j.error?.status; throw e; }
    return j;
  }
  name(path) { return this.root + '/' + path; }

  /** Documento como objeto plano (con `id`) o null. */
  async get(path, mask) {
    const d = await this.req(this.base + '/' + path + (mask ? '?' + mask.map(f => 'mask.fieldPaths=' + f).join('&') : ''));
    return d ? { id: d.name.split('/').pop(), ...decodeFields(d.fields) } : null;
  }
  /** Todos los documentos de una colección (pagina). */
  async list(path, mask) {
    const out = []; let page = '';
    do {
      const d = await this.req(this.base + '/' + path + '?pageSize=300' + (mask ? mask.map(f => '&mask.fieldPaths=' + f).join('') : '') + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
      for (const x of d?.documents || []) out.push({ id: x.name.split('/').pop(), ...decodeFields(x.fields) });
      page = d?.nextPageToken || '';
    } while (page);
    return out;
  }
  /**
   * Escrituras atómicas: [{set:path, data, exists?:false|true}, {update:path, data}, {delete:path}]
   * `update` cambia solo los campos dados (updateMask). `exists:false` hace fallar el commit si el documento ya existe.
   */
  async commit(ops) {
    const writes = ops.map(o => {
      if (o.delete) return { delete: this.name(o.delete), ...(o.exists != null ? { currentDocument: { exists: o.exists } } : {}) };
      const path = o.set || o.update, w = { update: { name: this.name(path), fields: encodeFields(o.data) } };
      if (o.update) { w.updateMask = { fieldPaths: Object.keys(o.data).map(k => /^[A-Za-z_][A-Za-z_0-9]*$/.test(k) ? k : '`' + k + '`') }; w.currentDocument = { exists: true }; }
      if (o.exists != null) w.currentDocument = { exists: o.exists };
      return w;
    });
    return this.req(this.base + ':commit', { method: 'POST', body: JSON.stringify({ writes }) });
  }
  set(path, data) { return this.commit([{ set: path, data }]); }
  /** Crea el documento solo si no existe. Devuelve true si lo creó, false si ya existía. */
  async create(path, data) {
    try { await this.commit([{ set: path, data, exists: false }]); return true; }
    catch (e) { if (e.code === 'ALREADY_EXISTS' || e.code === 'FAILED_PRECONDITION' || e.status === 409) return false; throw e; }
  }
  delete(path) { return this.commit([{ delete: path }]); }
}
