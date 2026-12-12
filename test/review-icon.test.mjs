// Caso "806 derrotas": el OCR pega el ícono al número. Debe corregirse en la revisión y no dejar guardar imposibles.
process.env.LANGSET = 'es';
// Preparar: copiar js/ a test/.tmp-js/ con firebase-config.js en null y reemplazar .tmp-js/ocr.js por un stub cuyo
// readScreenshot devuelva Alpha1 41/1/2 10/17/36, Beta2 33/6/806 3/1/10 y Gamma3 25/6/11 2/3/12.
const { w, doc, sleep, errors } = await import('./ui-harness.mjs');
const txt = () => doc.body.textContent.replace(/\s+/g, ' ');
const ok = (n, c) => { console.log(c ? 'ok  ' : 'FAIL', n); if (!c) process.exitCode = 1; };
doc.querySelector('[data-tab=upload]').click(); await sleep(200);
const ev = new w.Event('drop', { bubbles: true }); ev.dataTransfer = { files: [new w.File(['x'], 'c.png', { type: 'image/png' })] };
doc.querySelector('#drop').dispatchEvent(ev); await sleep(100);
doc.querySelector('#go').click(); await sleep(500);
const v = (i, k) => doc.querySelector(`input[data-i="${i}"][data-k="${k}"]`).value;
ok('806 corregido a 6 (Beta2 tenía 4 derrotas)', v(1, 'ol') === '6');
ok('aviso de corrección visible', /el OCR leyó 806, corregido a 6/.test(txt()));
// forzar un imposible y comprobar que no deja guardar
const i = doc.querySelector('input[data-i="1"][data-k="ol"]'); i.value = '500'; i.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(50);
const n0 = Object.keys(JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots).length;
doc.querySelector('#save').click(); await sleep(300);
ok('bloquea guardar con más ataques que fichas', /más ataques que fichas en el periodo: Beta2/.test(txt()) && Object.keys(JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots).length === n0);
// corregir en Semanas un registro ya guardado
doc.querySelector('#cancel').click(); await sleep(100);
doc.querySelector('[data-tab=weeks]').click(); await sleep(200);
const s = doc.querySelector('input[data-spid="p1"][data-k="ol"]');
ok('W/D/L editables en Semanas', !!s && s.value === '1');
s.value = '2'; s.dispatchEvent(new w.Event('change', { bubbles: true })); await sleep(300);
ok('se guarda como acumulado (3 + 2 = 5)', JSON.parse(w.localStorage.getItem('gwt')).clans.c1.snapshots['2026-11-21'].entries.p1.ol === 5);
console.log('errores:', errors); if (errors.length) process.exitCode = 1;
