// Factura con papelería incompleta: se envía igual, Cobranza revisa y pide documentos; la vendedora los sube.
// Uso: PW=<ruta playwright> node e2e/documentos.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', cobranza: '00000000-0000-0000-0000-0000000000c1', director: '00000000-0000-0000-0000-0000000000d1' };
const perfiles = [{ id: U.vendedor, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' },
  { id: U.cobranza, nombre: 'Cobranza', usuario: 'cobranza', rol: 'cobranza', activo: true, creado_en: '2026-12-01' },
  { id: U.director, nombre: 'Director', usuario: 'director', rol: 'director', activo: true, creado_en: '2026-12-01' }];
const hace = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const clientes = [{ id: 1, nombre: 'Consultorio Nuevo', tipo_persona: 'PF', telefono: '6697770001', correo: null, direccion: 'Calle 1', rfc: 'CONU800101AB1', direccion_fiscal: 'Calle 1',
  vendedor_id: U.vendedor, activo: true, creado_en: hace(1), prospecto: true }];
const productos = [{ codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 0, activo: true }];
const base = { id: 60, folio: 'FACT-0060', tipo: 'factura', flujo: 'venta_directa', cliente_id: 1, vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-15', metodo_pago: 'PUE', uso_cfdi: 'G03', forma_pago: '03 Transferencia',
  con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 400, iva: 64, total: 464, monto_financiado: 0, fecha_procedimiento: null, notas_procedimiento: null,
  estado: 'pendiente', autorizada_por: null, autorizada_en: null, cancelada_motivo: null, creado_en: hace(1),
  docs_pedidos_nota: null, docs_pedidos_en: null, docs_pedidos_por: null, docs_listos_en: null, docs_revisados_en: null };
let sol = { ...base };
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function sesion(page, rol) {
  const uid = U[rol]; const log = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/storage/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const p = (k) => u.searchParams.get(k);
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); log.push({ t, b });
      if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: 'PF', faltantes: ['constancia_fiscal', 'comprobante_domicilio'], completa: false }] });
      if (t === 'crear_solicitud') return r.fulfill({ json: { ...base, id: 61, folio: 'FACT-0061' } });
      if (t === 'cancelar_pedidos_vencidos') return r.fulfill({ json: 0 });
      if (t === 'pedir_documentos') { sol = { ...sol, docs_pedidos_nota: b.p_nota, docs_pedidos_en: new Date().toISOString(), docs_pedidos_por: U.cobranza, docs_listos_en: null }; return r.fulfill({ json: sol }); }
      if (t === 'documentos_listos') { sol = { ...sol, docs_listos_en: new Date().toISOString() }; return r.fulfill({ json: sol }); }
      if (t === 'documentos_revisados') { sol = { ...sol, docs_revisados_en: new Date().toISOString() }; return r.fulfill({ json: sol }); }
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send(productos);
    if (t === 'cliente_documentos') return send([]);
    if (t === 'solicitudes') {
      let l = [sol];
      if (p('estado') === 'eq.cancelada') l = l.filter((s) => s.estado === 'cancelada');
      if (p('estado') === 'eq.pendiente') l = l.filter((s) => s.estado === 'pendiente');
      if (p('docs_pedidos_en') === 'not.is.null') l = l.filter((s) => s.docs_pedidos_en);
      if (p('docs_listos_en') === 'is.null') l = l.filter((s) => !s.docs_listos_en);
      if (p('docs_revisados_en') === 'is.null') l = l.filter((s) => !s.docs_revisados_en);
      return send(l);
    }
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
// 1) La vendedora factura a un cliente nuevo al que le faltan documentos: se guarda igual
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Consultorio'); await page.getByText('Consultorio Nuevo').first().click();
  await page.getByTestId('papeleria-factura').waitFor();
  ok((await page.getByTestId('papeleria-factura').innerText()).includes('la factura se envía igual'), 'Aviso: si falta papelería la factura se envía igual a Cobranza');
  await page.screenshot({ path: `${OUT}/D1_factura_sin_papeleria.png`, fullPage: true });
  await page.getByRole('button', { name: 'Guardar solicitud' }).click();
  await page.waitForTimeout(500);
  ok(log.some((x) => x.t === 'crear_solicitud'), 'La vendedora guarda la factura aunque falten documentos');
  await page.close();
}
// 2) Cobranza revisa la papelería y pide documentos
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'cobranza');
  await page.goto(BASE + '/flujo');
  await page.getByTestId('flujo-contado').waitFor();
  ok((await page.getByTestId('flujo-contado').innerText()).includes('revisa su papelería'), 'Cobranza: el pedido de cliente nuevo avisa que revise su papelería');
  await page.getByRole('button', { name: 'Ver solicitud' }).click();
  await page.getByTestId('papeleria-solicitud').waitFor();
  ok(await page.getByTestId('papeleria-solicitud').getByText('Papelería del cliente').count() === 1, 'Cobranza ve la papelería del cliente en la solicitud');
  const pedir = page.getByRole('button', { name: '📄 Pedir documentos a la vendedora' });
  ok(await pedir.isDisabled(), 'Sin nota no se pueden pedir documentos');
  await page.getByLabel('Documentos que se piden').fill('La INE no se lee; falta constancia y comprobante');
  await pedir.click();
  await page.getByTestId('docs-pedidos').waitFor();
  const r = log.find((x) => x.t === 'pedir_documentos');
  ok(r && r.b.p_id === 60 && r.b.p_nota.includes('INE no se lee'), 'Cobranza pide documentos con su nota');
  await page.screenshot({ path: `${OUT}/D2_cobranza_pide.png`, fullPage: true });
  await page.close();
}
// 3) La vendedora lo ve en su Flujo de trabajo, abre, sube y avisa «Ya los subí»
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/flujo');
  await page.getByTestId('flujo-documentos').waitFor();
  ok((await page.getByTestId('flujo-documentos').innerText()).includes('INE no se lee'), 'Vendedora: «Cobranza te pide documentos» con la nota');
  await page.screenshot({ path: `${OUT}/D3_flujo_vendedora.png`, fullPage: true });
  await page.getByRole('button', { name: 'Ver y subir' }).click();
  const listo = page.getByRole('button', { name: '✓ Ya los subí' });
  await listo.waitFor();
  ok(await page.getByRole('button', { name: '📄 Pedir documentos a la vendedora' }).count() === 0, 'La vendedora no ve «Pedir documentos»');
  await listo.click(); await page.waitForTimeout(400);
  ok(log.some((x) => x.t === 'documentos_listos' && x.b.p_id === 60), 'La vendedora avisa que ya los subió');
  await page.close();
}
// 4) Cobranza ve que ya están y los da por buenos
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'cobranza');
  await page.goto(BASE + '/flujo');
  await page.getByTestId('flujo-documentos').waitFor();
  ok((await page.getByTestId('flujo-documentos').innerText()).includes('Por revisar'), 'Cobranza: la solicitud aparece «Por revisar» en Flujo de trabajo');
  await page.getByRole('button', { name: 'Ver papelería' }).click();
  const bien = page.getByRole('button', { name: '✓ Documentos correctos' });
  await bien.waitFor();
  await page.screenshot({ path: `${OUT}/D4_cobranza_revisa.png`, fullPage: true });
  await bien.click(); await page.waitForTimeout(400);
  ok(log.some((x) => x.t === 'documentos_revisados' && x.b.p_id === 60), 'Cobranza marca «Documentos correctos»');
  await page.close();
}
// 5) Ya revisados: no aparece en el Flujo de Cobranza
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'cobranza');
  await page.goto(BASE + '/flujo');
  await page.getByText('Flujo de trabajo').first().waitFor(); await page.waitForTimeout(500);
  ok(await page.getByTestId('flujo-documentos').count() === 0, 'Revisados: ya no aparecen como pendientes');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
