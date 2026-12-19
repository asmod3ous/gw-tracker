// Imágenes para compartir: tabla de la temporada y tarjeta de KPIs, dibujadas en <canvas>
// (sin librerías; lo que se ve en la vista previa es exactamente lo que se descarga).
// t() y pct() vienen de la app para respetar idioma y separador decimal.

const C = { bg: '#0f1420', panel: '#171e2e', line: '#26304a', text: '#e6e9f2', muted: '#8b93a7', accent: '#4f8cff', bad: '#e5534b', gold: '#d4a843', ok: '#3fb950' };
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans KR", "Noto Sans SC", "Noto Sans JP", sans-serif';
const font = (size, weight = 400) => `${weight} ${size}px ${FONT}`;

function newCanvas(w, h, scale = 1) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  let ctx = null;
  try { ctx = cv.getContext('2d'); } catch { ctx = null; }
  if (!ctx) return null;
  cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';
  return { cv, ctx };
}

/** Mismo degradado rojo → blanco → verde que la tabla de la app. */
function heatColor(v, alpha = 0.35) {
  if (v == null) return null;
  const t = Math.max(0, Math.min(1, v));
  const [r, g, b] = t < 0.5 ? [229, 83 + (t * 2) * 120, 75 + (t * 2) * 80] : [229 - (t - 0.5) * 2 * 166, 203 - (t - 0.5) * 2 * 18, 155 - (t - 0.5) * 2 * 75];
  return `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
}

/** Recorta con "…" si el texto no cabe en maxW. */
function clip(ctx, text, maxW) {
  text = String(text ?? '');
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}
/** Achica la fuente hasta que el texto quepa (mínimo minSize), luego recorta. */
function fitText(ctx, text, x, y, maxW, size, weight = 700, minSize = Math.round(size * 0.6), align = 'left') {
  let s = size;
  ctx.font = font(s, weight);
  while (s > minSize && ctx.measureText(text).width > maxW) { s -= 2; ctx.font = font(s, weight); }
  ctx.textAlign = align;
  ctx.fillText(clip(ctx, text, maxW), x, y);
  return s;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------------------------------------------------------------- tabla de temporada

/**
 * @param rows filas de seasonTable, ya ordenadas como se ven en pantalla
 * @param meta { clan, season, date, weekNo, worst }
 */
export function seasonTableImage(rows, meta, { t, pct, scale = 2 }) {
  const cols = [
    ['name', t('Jugador'), 'l'], ['rank', t('Rango')], ['weeks', t('Sem.')],
    ['ow', 'W'], ['od', 'D'], ['ol', 'L'], ['undone', t('No hechos')],
    ['dw', 'W'], ['dd', 'D'], ['dl', 'L'],
    ['atkWr', t('WR ataque'), '', true], ['defWr', t('WR defensa'), '', true], ['atk', t('Ataques')], ['participation', t('Participación'), '', true],
  ];
  const probe = newCanvas(1, 1);
  if (!probe) return null;
  const pc = probe.ctx;
  const PAD = 24, ROW = 28, CELL_PAD = 10;
  const retiredTxt = ' · ' + t('Retirado');
  const cellText = (r, k) => {
    if (k === 'name') return r.name;
    if (k === 'rank') return r.rank != null ? 'S.Rank.' + r.rank : '';
    if (k === 'atkWr' || k === 'defWr' || k === 'participation') return pct(r[k]);
    return String(r[k] ?? '');
  };
  // anchos según contenido
  const widths = cols.map(([k, title]) => {
    pc.font = font(13, 600);
    let w = pc.measureText(title).width;
    pc.font = font(13, k === 'name' ? 600 : 400);
    for (const r of rows) w = Math.max(w, pc.measureText(cellText(r, k) + (k === 'name' && r.retired ? retiredTxt : '')).width);
    return Math.ceil(Math.min(w, k === 'name' ? 260 : 140) + CELL_PAD * 2);
  });
  const tableW = widths.reduce((a, b) => a + b, 0);
  const W = Math.max(tableW + PAD * 2, 640);
  const HEAD = 92, GROUP = 22, COLH = 30, FOOT = 40;
  const H = HEAD + GROUP + COLH + rows.length * ROW + FOOT;
  const { cv, ctx } = newCanvas(W, H, scale);

  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // encabezado
  ctx.fillStyle = C.accent; ctx.font = font(12, 700); ctx.textAlign = 'left';
  ctx.fillText('GW TRACKER · EPIC SEVEN GUILD WAR', PAD, 24);
  ctx.fillStyle = C.text;
  fitText(ctx, `${meta.clan || ''} · ${meta.season || ''}`, PAD, 50, W - PAD * 2, 24, 700, 16);
  ctx.fillStyle = C.muted; ctx.font = font(13);
  ctx.fillText(t('Acumulado al {d} · semana {w} · {n} jugadores', { d: meta.date, w: meta.weekNo ?? '?', n: rows.length }), PAD, 76);

  const x0 = Math.round((W - tableW) / 2);
  const xs = []; widths.reduce((x, w, i) => (xs[i] = x, x + w), x0);
  let y = HEAD;
  // fila de grupos (Ataques / Defensas)
  const grp = (from, to, label) => {
    const gx = xs[from], gw = xs[to] + widths[to] - gx;
    ctx.fillStyle = C.muted; ctx.font = font(12, 600); ctx.textAlign = 'center';
    ctx.fillText(label, gx + gw / 2, y + GROUP / 2);
    ctx.fillStyle = C.line; ctx.fillRect(gx + 4, y + GROUP - 2, gw - 8, 1);
  };
  grp(3, 6, t('Ataques')); grp(7, 9, t('Defensas'));
  y += GROUP;
  // cabecera de columnas
  ctx.fillStyle = C.panel; ctx.fillRect(x0, y, tableW, COLH);
  cols.forEach(([, title, align], i) => {
    ctx.fillStyle = C.muted; ctx.font = font(13, 600);
    ctx.textAlign = align === 'l' ? 'left' : 'right';
    ctx.fillText(title, align === 'l' ? xs[i] + CELL_PAD : xs[i] + widths[i] - CELL_PAD, y + COLH / 2);
  });
  y += COLH;
  // filas
  rows.forEach((r, ri) => {
    if (ri % 2) { ctx.fillStyle = 'rgba(255,255,255,.025)'; ctx.fillRect(x0, y, tableW, ROW); }
    if (r === meta.worst) {
      const g = ctx.createLinearGradient(x0, 0, x0 + tableW, 0);
      g.addColorStop(0, 'rgba(229,83,75,.30)'); g.addColorStop(1, 'rgba(229,83,75,0)');
      ctx.fillStyle = g; ctx.fillRect(x0, y, tableW, ROW);
    }
    cols.forEach(([k, , align, isHeat], i) => {
      if (isHeat) { const hc = heatColor(r[k]); if (hc) { ctx.fillStyle = hc; ctx.fillRect(xs[i] + 1, y + 1, widths[i] - 2, ROW - 2); } }
      const maxW = widths[i] - CELL_PAD * 2;
      ctx.textAlign = align === 'l' ? 'left' : 'right';
      const tx = align === 'l' ? xs[i] + CELL_PAD : xs[i] + widths[i] - CELL_PAD;
      if (k === 'name') {
        ctx.font = font(13, 600); ctx.fillStyle = r.retired ? C.muted : C.text;
        const name = clip(ctx, r.name, maxW - (r.retired ? ctx.measureText(retiredTxt).width : 0));
        ctx.fillText(name, tx, y + ROW / 2);
        if (r.retired) { const nw = ctx.measureText(name).width; ctx.font = font(12); ctx.fillStyle = C.bad; ctx.fillText(retiredTxt, tx + nw, y + ROW / 2); }
      } else {
        ctx.font = font(13); ctx.fillStyle = k === 'rank' ? C.muted : C.text;
        ctx.fillText(clip(ctx, cellText(r, k), maxW), tx, y + ROW / 2);
      }
    });
    ctx.fillStyle = C.line; ctx.fillRect(x0, y + ROW - 1, tableW, 1);
    y += ROW;
  });
  // separadores verticales de los grupos
  ctx.fillStyle = C.line;
  for (const i of [3, 7, 10]) ctx.fillRect(xs[i], HEAD + GROUP, 1, COLH + rows.length * ROW);
  // pie
  ctx.fillStyle = C.muted; ctx.font = font(11); ctx.textAlign = 'left';
  ctx.fillText(t('WR ataque = (victorias + empates/2) ÷ posibles · posibles = hechos + no hechos'), PAD, H - FOOT / 2);
  ctx.textAlign = 'right'; ctx.fillText('GW Tracker', W - PAD, H - FOOT / 2);
  return cv;
}

// ---------------------------------------------------------------- tarjeta de KPIs

/**
 * Tarjeta 1080×1350 (4:5, se ve bien en WhatsApp, Discord e Instagram).
 * @param k    resultado de computeKpis
 * @param meta { clan, season, date, weekNo }
 */
export function kpiCardImage(k, meta, { t, pct, scale = 1 }) {
  const num = v => pct(v / 100).replace('%', ''); // mismo separador decimal que la app
  const W = 1080, H = 1350, P = 56;
  const made = newCanvas(W, H, scale);
  if (!made) return null;
  const { cv, ctx } = made;
  const c = k.clan;
  // fondo
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#16203a'); bg.addColorStop(1, '#0b0f19');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W - 120, 80, 0, W - 120, 80, 520);
  glow.addColorStop(0, 'rgba(79,140,255,.22)'); glow.addColorStop(1, 'rgba(79,140,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // encabezado
  ctx.textAlign = 'left';
  ctx.fillStyle = C.accent; ctx.font = font(22, 700);
  ctx.fillText('GW TRACKER · GUILD WAR', P, P + 8);
  ctx.fillStyle = C.text;
  fitText(ctx, meta.clan || '', P, P + 74, W - P * 2, 68, 800, 40);
  ctx.fillStyle = C.muted; ctx.font = font(28);
  ctx.fillText(clip(ctx, `${meta.season || ''} · ${t('semana {w}', { w: meta.weekNo ?? '?' })} · ${meta.date || ''}`, W - P * 2), P, P + 136);

  // franja de números del clan
  const strip = [
    [pct(c.atkWr), t('WR ataque')], [pct(c.defWr), t('WR defensa')],
    [pct(c.participation), t('participación')], [String(c.attacks), t('ataques')],
  ];
  const gap = 16, sy = 230, sh = 128, sw = (W - P * 2 - gap * (strip.length - 1)) / strip.length;
  strip.forEach(([v, label], i) => {
    const x = P + i * (sw + gap);
    roundRect(ctx, x, sy, sw, sh, 18); ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = C.text; fitText(ctx, v, x + 24, sy + 52, sw - 48, 46, 800, 28);
    ctx.fillStyle = C.muted; ctx.font = font(22); ctx.textAlign = 'left';
    ctx.fillText(clip(ctx, label, sw - 48), x + 24, sy + 98);
  });

  // MVP
  const my = 384, mh = 240;
  roundRect(ctx, P, my, W - P * 2, mh, 24);
  const mg = ctx.createLinearGradient(P, my, W - P, my + mh);
  mg.addColorStop(0, 'rgba(212,168,67,.32)'); mg.addColorStop(0.65, 'rgba(23,30,46,.9)');
  ctx.fillStyle = mg; ctx.fill(); ctx.strokeStyle = '#b8902f'; ctx.lineWidth = 3; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = C.gold; ctx.font = font(26, 700);
  ctx.fillText('🏆 ' + t('MVP de la temporada').toUpperCase(), P + 36, my + 46);
  const mvp = k.mvp;
  ctx.fillStyle = C.text;
  fitText(ctx, mvp ? mvp.name : '–', P + 36, my + 118, W - P * 2 - 300, 78, 800, 44);
  if (mvp) {
    ctx.fillStyle = C.gold; ctx.font = font(72, 800); ctx.textAlign = 'right';
    ctx.fillText(num(mvp.mvp), W - P - 36, my + 112);
    ctx.font = font(22, 600); ctx.fillText('pts', W - P - 36, my + 160);
    ctx.textAlign = 'left'; ctx.fillStyle = C.muted; ctx.font = font(26);
    const line = `${mvp.rank != null ? 'S.Rank.' + mvp.rank + ' · ' : ''}${t('ataque')} ${mvp.ow}-${mvp.od}-${mvp.ol} (${pct(mvp.atkWr)}) · ${t('defensa')} ${mvp.dw}-${mvp.dd}-${mvp.dl}`;
    ctx.fillText(clip(ctx, line, W - P * 2 - 72), P + 36, my + 196);
  }

  // 2×3 casillas de premios
  const weekStar = k.weekStars[0];
  const tiles = [
    ['⚔️', t('Mejor ataque'), k.bestAtk, k.bestAtk && `${pct(k.bestAtk.atkWr)} · ${k.bestAtk.ow}-${k.bestAtk.od}-${k.bestAtk.ol}`],
    ['🛡️', t('Mejor defensa'), k.bestDef, k.bestDef && `${pct(k.bestDef.defWr)} · ${k.bestDef.dw}-${k.bestDef.dd}-${k.bestDef.dl}`],
    ['🔥', t('Más victorias'), k.mostWins, k.mostWins && t('{w} de {a} ataques', { w: k.mostWins.ow, a: k.mostWins.atk })],
    ['🧱', t('Muro'), k.wall, k.wall && t('{n} defensas sin perder', { n: k.wall.dw + k.wall.dd })],
    ['📈', t('Jugador de la semana'), weekStar, weekStar ? `${pct(weekStar.atkWr)} · ${weekStar.ow}-${weekStar.od}-${weekStar.ol}` : null],
    ['✅', t('Asistencia perfecta'), { name: `${k.perfect.length} / ${c.players}` }, k.perfect.length ? k.perfect.map(r => r.name).join(', ') : t('nadie todavía')],
  ];
  const ty = 652, tg = 16, tw = (W - P * 2 - tg) / 2, th = 190;
  tiles.forEach(([icon, label, who, sub], i) => {
    const x = P + (i % 2) * (tw + tg), y = ty + Math.floor(i / 2) * (th + tg);
    roundRect(ctx, x, y, tw, th, 20); ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill();
    ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = 'left'; ctx.fillStyle = C.muted; ctx.font = font(22, 700);
    ctx.fillText(clip(ctx, `${icon} ${label.toUpperCase()}`, tw - 56), x + 28, y + 38);
    ctx.fillStyle = C.text; fitText(ctx, who ? who.name : '–', x + 28, y + 100, tw - 56, 46, 800, 28);
    ctx.fillStyle = C.muted; ctx.font = font(22); ctx.textAlign = 'left';
    ctx.fillText(clip(ctx, sub || (i === 4 ? t('desde el 2° registro') : ''), tw - 56), x + 28, y + 154);
  });

  // pie
  ctx.fillStyle = C.muted; ctx.font = font(20); ctx.textAlign = 'left';
  ctx.fillText(t('{n} jugadores activos · {u} no hechos', { n: c.players, u: c.undone }), P, H - 40);
  ctx.textAlign = 'right'; ctx.fillStyle = C.accent; ctx.font = font(20, 700);
  ctx.fillText('GW Tracker', W - P, H - 40);
  return cv;
}

// ---------------------------------------------------------------- entregar la imagen

export const canvasBlob = cv => new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('No se pudo generar la imagen')), 'image/png'));

export async function downloadCanvas(cv, filename) {
  const blob = await canvasBlob(cv);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const canCopyImage = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
export async function copyCanvas(cv) {
  // Safari exige pasar la promesa directamente a ClipboardItem
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': canvasBlob(cv) })]);
}
export function canShareFiles() {
  try { return !!navigator.canShare?.({ files: [new File([new Blob()], 'x.png', { type: 'image/png' })] }); } catch { return false; }
}
export async function shareCanvas(cv, filename, title) {
  const file = new File([await canvasBlob(cv)], filename, { type: 'image/png' });
  await navigator.share({ files: [file], title });
}
/** Nombre de archivo seguro a partir de partes libres (clan, temporada…). */
export const fileSlug = (...parts) => parts.filter(Boolean).join('-').normalize('NFKD').replace(/[^\w\-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'gw';
