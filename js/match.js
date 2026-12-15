// Emparejamiento difuso de nombres leídos por OCR con los jugadores del clan.
import { normalizeName } from './parser.js';

export function levenshtein(a, b) {
  a = [...a]; b = [...b];
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function similarity(a, b) {
  const x = normalizeName(a), y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const len = Math.max([...x].length, [...y].length);
  return 1 - levenshtein(x, y) / len;
}

/** Puntaje mínimo para aceptar un parecido: más exigente con nombres cortos (en "Igna" una letra cambia mucho). */
export function minScore(name) {
  const n = [...normalizeName(name)].length;
  return n <= 4 ? 0.85 : n <= 6 ? 0.8 : 0.7;
}

/**
 * @param {string} ocrName
 * @param {{id:string,name:string,aliases?:string[]}[]} players
 * @returns {{player:object|null, score:number, exact:boolean, ambiguous:object|null}}
 *   ambiguous: otro jugador casi igual de parecido (el emparejamiento no es confiable).
 */
export function matchPlayer(ocrName, players) {
  let best = null, score = 0, raw = false;
  const per = new Map(); // mejor puntaje por jugador
  for (const p of players) {
    for (const n of [p.name, ...(p.aliases || [])]) {
      const s = similarity(ocrName, n);
      if (s > (per.get(p) ?? 0)) per.set(p, s);
      const same = n === ocrName; // texto idéntico, no solo equivalente tras normalizar 0/O, 1/l/I
      if (s > score || (s === score && same && !raw)) { score = s; best = p; raw = same; }
    }
  }
  let ambiguous = null, second = 0;
  for (const [p, s] of per) if (p !== best && s > second) { second = s; ambiguous = p; }
  if (!(second >= minScore(ocrName) && score - second < 0.1)) ambiguous = null;
  // exact solo si el texto leído es idéntico; una coincidencia "normalizada" (Veral8 ~ Vera18) se marca en la revisión
  if (score >= 0.999) return { player: best, score, exact: raw && !ambiguous, ambiguous };
  if (score >= minScore(ocrName)) return { player: best, score, exact: false, ambiguous };
  return { player: null, score, exact: false, ambiguous: null };
}
