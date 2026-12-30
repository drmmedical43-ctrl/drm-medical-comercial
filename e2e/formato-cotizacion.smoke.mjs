// Cotización con el formato original de DRM: mismas posiciones que el PDF de ejemplo y varias hojas cuando no cabe.
// Uso: PW=<ruta playwright> node e2e/formato-cotizacion.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';
const [, , BASE, OUT] = process.argv;
const V = '00000000-0000-0000-0000-0000000000b1';
const perfiles = [{ id: V, nombre: 'Vendedor Uno', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' }];
const clientes = [{ id: 1, nombre: 'Hospital Tierra Santa', tipo_persona: 'PM', telefono: '6671234567', correo: 'compras@h.mx', direccion: 'x', rfc: 'HTS010101AB1', direccion_fiscal: 'Calle 1', vendedor_id: V, activo: true, creado_en: '2026-12-01' }];
const cot = (id, sub, conIva = true) => { const iva = conIva ? Math.round(sub * 16) / 100 : 0; return { id, paqueteria: id === 1 ? 600 : 0, folio: `COT-000${id}`, cliente_id: 1, vendedor_id: V, fecha: '2026-12-09', estado: 'confirmada', con_iva: conIva, subtotal: sub, iva, total: sub + iva }; };
const it = (id, c, codigo, descripcion, precio) => ({ id, cotizacion_id: c, producto_codigo: codigo, descripcion, cantidad: 1, precio_lista: precio, precio_aplicado: precio, descuento_pct: 0, importe: precio });
const largo = (n, c) => Array.from({ length: n }, (_, i) => it(c * 100 + i, c, 100 + i, i % 5 ? `Insumo de prueba número ${i + 1}` : `Kit de trócares con empaque rígido incluye 2 de 12 / 2 de 5 y aguja de Veress de 120 mm, insumo ${i + 1}`, 100));
const items = [it(1, 1, 617, 'Armónico de 23cm (Ref. ARM23CM)', 4000), ...largo(80, 2), it(9, 3, 617, 'Armónico de 23cm (Ref. ARM23CM)', 4000), ...largo(30, 4), it(8, 5, 617, 'Armónico de 23cm (Ref. ARM23CM)', 4000)];
const cots = [cot(1, 4600), cot(2, 8000), cot(3, 4000, false), cot(4, 3000), { ...cot(5, 4600), estado: 'en_espera' }];
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
page.setDefaultTimeout(15000);
let correo = null; const rpcs = [];
await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
await page.route('**/functions/v1/**', (r) => { if (r.request().url().includes('enviar') && r.request().method() === 'POST') { correo = r.request().postDataJSON(); return r.fulfill({ json: { ok: true, correo: 'compras@h.mx' } }); } return r.fulfill({ json: { ok: false } }); });
await page.route('**/rest/v1/**', async (r) => {
  const u = new URL(r.request().url()); const t = u.pathname.split('/').pop(); const p = (k) => u.searchParams.get(k);
  const one = (r.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
  const send = (x) => r.fulfill({ json: one ? x[0] ?? null : x });
  if (u.pathname.includes('/rpc/')) rpcs.push({ t, b: r.request().postDataJSON() });
  if (t === 'guardar_cotizacion') return r.fulfill({ json: { ...cots[4], id: 5 } });
  if (u.pathname.includes('/rpc/')) return r.fulfill({ json: t === 'envios_cotizacion' ? [] : null });
  if (t === 'perfiles') return send(perfiles);
  if (t === 'clientes') return send(clientes);
  if (t === 'cotizaciones') return send(p('id') ? cots.filter((c) => `eq.${c.id}` === p('id')) : cots);
  if (t === 'cotizacion_items') return send(items.filter((i) => `eq.${i.cotizacion_id}` === p('cotizacion_id')));
  return send([]);
});
await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: V, aud: 'authenticated', role: 'authenticated', email: 'v@prueba.mx' } });

async function abrir(folio) {
  await page.goto(BASE + '/cotizaciones'); await page.getByRole('cell', { name: folio }).click();
  await page.getByRole('button', { name: /Documento formal/ }).click();
  await page.getByTestId('doc-formal').waitFor(); await page.evaluate(() => document.fonts.ready);
}
async function bajar(folio) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Descargar PDF' }).click()]);
  const ruta = `${OUT}/${folio}.pdf`; await dl.saveAs(ruta); const s = readFileSync(ruta).toString('latin1');
  return { nombre: dl.suggestedFilename(), hojas: (s.match(/\/Type \/Page /g) ?? []).length, carta: (s.match(/MediaBox \[0 0 612 792\]/g) ?? []).length };
}
await abrir('COT-0001');
// Posición [izquierda, arriba, derecha] en puntos de cada texto en «Cotizacion_Tierra_Santa.pdf».
const ORIGINAL = { 'DRM': [130.5, 55.28, 178.24], 'Distribución': [130.5, 77.84, 181.01], 'Monterrey,': [130.5, 89.33, 170.7], 'COTIZACIÓN': [253.65, 141.49, 358.48],
  'Cliente:': [45.1, 169.64, 78.94], 'Fecha:': [45.1, 184.19, 73.95], 'Vigencia': [45.1, 198.74, 82.28], 'Forma': [45.1, 213.29, 73.95], 'Tiempo': [45.1, 227.84, 77.85],
  'Código': [59.9, 271.19, 90.45], 'Descripción': [204.9, 271.19, 255.39], 'Cant.': [368.35, 271.19, 391.96], 'Precio': [417.15, 271.19, 444.31], 'Importe': [502.7, 271.19, 537.66],
  '617': [67.7, 282.99, 82.7], 'Armónico': [110.55, 282.99, 151.06], '$4,000.00': [434.85, 282.99, 474.85], '$600.00': [442.35, 294.79, 474.85], 'Subtotal': [438.75, 306.59, 474.85], '$4,600.00': [514.85, 306.59, 554.85],
  'IVA': [427.35, 318.39, 445.68], '$736.00': [522.35, 318.39, 554.85], 'TOTAL': [436.35, 330.2, 474.82], '$5,336.00': [510.85, 330.2, 554.85], 'Notas:': [45.1, 358.09, 72.86],
  'Sujeto': [50.5, 401.28, 73.48], 'Atentamente,': [45.1, 447.99, 98.62], 'Felix': [45.1, 481.09, 65.63], 'felix.medrano@drmmedical.com.mx': [45.1, 492.58, 177.97], 'www.drmmedical.com.mx': [265.38, 492.58, 361.53] };
const medido = await page.evaluate((palabras) => {
  const h = document.querySelector('.hoja-cot'); const o = h.getBoundingClientRect(); const k = 612 / o.width; const m = {};
  const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) for (const p of palabras) { if (m[p]) continue; const i = w.currentNode.data.search(new RegExp('(^|[\\s•])' + p.replace(/[.$]/g, '\\$&') + '(?![\\wó])')); if (i < 0) continue;
    const j = w.currentNode.data.indexOf(p, i); const r = document.createRange(); r.setStart(w.currentNode, j); r.setEnd(w.currentNode, j + p.length); const b = r.getBoundingClientRect(); m[p] = [(b.left - o.left) * k, (b.top - o.top) * k, (b.right - o.left) * k]; }
  return m;
}, Object.keys(ORIGINAL));
const fuera = Object.entries(ORIGINAL).map(([p, r]) => [p, medido[p]?.map((v, i) => +(v - r[i]).toFixed(2))]).filter(([, d]) => !d || d.some((v) => Math.abs(v) > 1));
if (process.env.VER) console.log(medido);
ok(fuera.length === 0, `Los ${Object.keys(ORIGINAL).length} textos medidos caen a menos de 1 punto (0.35 mm) del PDF original ${JSON.stringify(fuera)}`);
const a = await bajar('COT-0001');
ok(a.nombre === 'COT-0001.pdf' && a.hojas === 1 && a.carta === 1, 'Se descarga una hoja tamaño carta con el folio en el nombre');
await abrir('COT-0002'); const b = await bajar('COT-0002');
ok(b.hojas >= 2 && b.carta === b.hojas, `Con 80 insumos sigue en otra hoja carta (${b.hojas} hojas)`);
await abrir('COT-0003'); const sin = await page.getByTestId('doc-formal').innerText(); await bajar('COT-0003');
ok(!sin.includes('IVA') && sin.includes('$4,000.00'), 'Sin IVA: no aparece el renglón ni la nota de IVA');
await abrir('COT-0004'); await bajar('COT-0004');
await page.goto(BASE + '/cotizaciones'); await page.getByRole('cell', { name: 'COT-0001' }).click();
await page.getByRole('button', { name: '✉ Enviar por correo' }).click(); await page.getByText('enviada a compras@h.mx').waitFor();
ok(Buffer.from(correo.pdf_base64 ?? '', 'base64').toString('latin1').includes('MediaBox [0 0 612 792]'), 'El correo adjunta la cotización con el mismo formato');
(await import('node:fs')).writeFileSync(`${OUT}/correo.pdf`, Buffer.from(correo.pdf_base64 ?? '', 'base64'));
// Captura de la paquetería
await page.goto(BASE + '/cotizaciones'); await page.getByRole('cell', { name: 'COT-0005' }).click();
const campo = page.getByLabel('Paquetería / envío fuera de la ciudad (opcional)'); await campo.waitFor();
await page.getByRole('button', { name: 'Guardar cambios' }).click(); await page.waitForTimeout(400);
const g1 = rpcs.filter((x) => x.t === 'guardar_cotizacion').pop();
ok(g1 && !('p_paqueteria' in g1.b), 'Sin paquetería se guarda como antes (funciona aunque falte el script 39)');
await page.getByRole('button', { name: 'Guardar cambios' }).waitFor(); await campo.fill('600');
const tot = (await page.locator('.totales').innerText()).replace(/\s+/g, ' ');
ok(tot.includes('Paquetería / envío $600.00') && tot.includes('$4,600.00') && tot.includes('$736.00') && tot.includes('$5,336.00'), 'Con $600 de paquetería: subtotal $4,600, IVA $736 y total $5,336, como el ejemplo');
await page.locator('.totales').scrollIntoViewIfNeeded(); await campo.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/46_cotizacion_paqueteria.png` });
await page.getByRole('button', { name: 'Guardar cambios' }).click(); await page.waitForTimeout(400);
ok(rpcs.filter((x) => x.t === 'guardar_cotizacion').pop().b.p_paqueteria === 600, 'Guarda el monto de paquetería');
await page.goto(BASE + '/solicitudes?cotizacion=1'); await page.locator('.totales').waitFor(); await page.getByText('$5,336.00').first().waitFor();
ok((await page.locator('.totales').innerText()).includes('Paquetería / envío'), 'La solicitud desde esa cotización trae la paquetería y el mismo total');
await browser.close();
console.log(resultados.join('\n')); console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
