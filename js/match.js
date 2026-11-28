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

/**
 * @param {string} ocrName
 * @param {{id:string,name:string,aliases?:string[]}[]} players
 * @returns {{player:object|null, score:number, exact:boolean}}
 */
export function matchPlayer(ocrName, players) {
  let best = null, score = 0, raw = false;
  for (const p of players) {
    for (const n of [p.name, ...(p.aliases || [])]) {
      const s = similarity(ocrName, n);
      const same = n === ocrName; // texto idéntico, no solo equivalente tras normalizar 0/O, 1/l/I
      if (s > score || (s === score && same && !raw)) { score = s; best = p; raw = same; }
    }
  }
  // exact solo si el texto leído es idéntico; una coincidencia "normalizada" (Veral8 ~ Vera18) se marca en la revisión
  if (score >= 0.999) return { player: best, score, exact: raw };
  if (score >= 0.7) return { player: best, score, exact: false };
  return { player: null, score, exact: false };
}
