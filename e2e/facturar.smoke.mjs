// Facturar desde cotizaciones confirmadas, cantidad vacía con «1» de ejemplo, nota para cobranza y documento en PDF.
// Uso: PW=<ruta playwright> node e2e/facturar.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1' };
const perfiles = [{ id: U.vendedor, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' }];
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const clientes = [{ id: 1, nombre: 'Hospital Ángeles', tipo_persona: 'PM', telefono: '6671234567', correo: 'compras@h.mx', direccion: 'Blvd 1', rfc: 'HAC010101AB1', direccion_fiscal: 'Blvd 1', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-01', prospecto: false }];
const productos = [
  { codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 0, activo: true },
  { codigo: 102, nombre: 'Electrodo 102', precio_lista: 950, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 0, activo: true },
];
const cot = (o) => ({ cliente_id: 1, vendedor_id: U.vendedor, fecha: hoy, estado: 'confirmada', con_iva: true, subtotal: 720, iva: 115.2, total: 835.2, ...o });
const cotizaciones = [cot({ id: 7, folio: 'COT-0007' }), cot({ id: 8, folio: 'COT-0008' }), cot({ id: 9, folio: 'COT-0009', estado: 'en_espera' })];
const items = [{ id: 70, cotizacion_id: 7, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, precio_lista: 400, precio_aplicado: 360, descuento_pct: 10, importe: 720 }];
const solicitudes = [{ id: 30, folio: 'FACT-0030', tipo: 'factura', flujo: 'venta_directa', cliente_id: 1, vendedor_id: U.vendedor, cotizacion_id: 8, fecha: hoy, estado: 'pendiente', con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 720, iva: 115.2, total: 835.2, monto_financiado: 0, creado_en: new Date().toISOString(), nota_vendedor: null }];
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function sesion(page) {
  const uid = U.vendedor; const log = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const p = (k) => u.searchParams.get(k);
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); log.push({ t, b });
      if (t === 'crear_solicitud') return r.fulfill({ json: { ...solicitudes[0], id: 31, folio: 'FACT-0031', cotizacion_id: b.p_cotizacion_id } });
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [{ fecha: hoy, valor: 18.2, fuente: 'Banxico FIX', es_respaldo: false, dias_atraso: 0 }] });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(p('id') ? perfiles : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send(productos);
    if (t === 'cotizaciones') { let x = cotizaciones; if (p('estado')) x = x.filter((c) => `eq.${c.estado}` === p('estado')); if (p('id')) x = x.filter((c) => `eq.${c.id}` === p('id')); return send(x); }
    if (t === 'cotizacion_items') return send(items.filter((i) => !p('cotizacion_id') || `eq.${i.cotizacion_id}` === p('cotizacion_id')));
    if (t === 'solicitudes') return send(p('id') ? [{ ...solicitudes[0], id: 31, folio: 'FACT-0031', cotizacion_id: 7, nota_vendedor: 'Pide 15 días para pagar' }] : solicitudes);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'v@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page);
  await page.goto(BASE + '/solicitudes');
  const lista = page.getByTestId('por-facturar');
  await lista.getByText('COT-0007').waitFor();
  ok(await lista.getByText('COT-0008').count() === 0 && await lista.getByText('COT-0009').count() === 0, 'Por facturar: solo confirmadas sin factura (no la que ya tiene solicitud ni la en espera)');
  await page.screenshot({ path: `${OUT}/F1_por_facturar.png` });
  await lista.getByRole('button', { name: 'Facturar' }).click();
  await page.getByText('desde COT-0007').waitFor();
  ok(await page.getByText('Aguja de Veres').count() >= 1 && await page.getByText('Hospital Ángeles').count() >= 1, 'Facturar: cliente e insumos de la cotización ya cargados');
  await page.getByLabel('Nota para cobranza (opcional)').fill('Pide 15 días para pagar');
  await page.getByRole('button', { name: 'Guardar solicitud' }).click();
  await page.getByTestId('nota-vendedor').waitFor();
  const c = log.find((x) => x.t === 'crear_solicitud'); const n = log.find((x) => x.t === 'guardar_nota_solicitud');
  ok(c && c.b.p_cotizacion_id === 7, 'La solicitud queda ligada a la cotización (la base no permite dos)');
  ok(n && n.b.p_id === 31 && n.b.p_nota === 'Pide 15 días para pagar', 'La nota para cobranza se guarda con el pedido');
  ok((await page.getByTestId('nota-vendedor').innerText()).includes('Pide 15 días'), 'El detalle muestra la nota de la vendedora');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page);
  await page.goto(BASE + '/cotizaciones');
  await page.getByRole('button', { name: /Nueva cotización/ }).click();
  const cant = page.getByLabel('Cantidad', { exact: true });
  ok(await cant.inputValue() === '' && await cant.getAttribute('placeholder') === '1', 'Cantidad vacía con «1» solo de ejemplo');
  await cant.fill('5');
  ok(await cant.inputValue() === '5', 'Al escribir 5 queda 5 (no 15 ni 51)');
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  ok(await page.getByLabel('Cantidad 620').inputValue() === '5', 'El insumo entra con la cantidad escrita');
  ok(await cant.inputValue() === '', 'Y el cuadro vuelve a quedar vacío para el siguiente');
  await b.fill('102'); await b.press('Enter');
  ok(await page.getByLabel('Cantidad 102').inputValue() === '1', 'Si no escribes cantidad, entra 1');
  await page.getByLabel('Cantidad 620').fill('');
  ok(await page.getByLabel('Cantidad 620').inputValue() === '', 'La cantidad del renglón se puede borrar por completo');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Hosp'); await page.getByText('Hospital Ángeles').first().click();
  await page.getByRole('button', { name: 'En espera' }).click();
  await page.getByRole('button', { name: /Guardar/ }).first().click();
  await page.getByText('Pon la cantidad del código 620.').waitFor();
  ok(!log.some((x) => x.t === 'guardar_cotizacion'), 'Sin cantidad no deja guardar y lo explica');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await sesion(page);
  await page.goto(BASE + '/cotizaciones');
  await page.getByRole('cell', { name: 'COT-0007' }).click();
  await page.getByRole('button', { name: /Documento formal/ }).click();
  await page.getByTestId('doc-formal').getByText('COTIZACIÓN').first().waitFor();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '⬇ Descargar PDF' }).click()]);
  const ruta = `${OUT}/COT-0007.pdf`; await dl.saveAs(ruta);
  const pdf = readFileSync(ruta);
  ok(dl.suggestedFilename() === 'COT-0007.pdf' && pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 20000 && pdf.toString('latin1').includes('/DCTDecode'), 'Descarga COT-0007.pdf (PDF real con el documento)');
  ok(await page.getByRole('button', { name: '📤 Compartir PDF' }).count() === 1, 'Botón «Compartir PDF» (en celular lo adjunta al correo o WhatsApp)');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
