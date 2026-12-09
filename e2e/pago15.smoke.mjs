// Papelería al facturar a un cliente nuevo, «Pago a 15 días» y celular del cliente.
// Uso: PW=<ruta playwright> node e2e/pago15.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', cobranza: '00000000-0000-0000-0000-0000000000c1', director: '00000000-0000-0000-0000-0000000000d1' };
const perfiles = [{ id: U.vendedor, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' },
  { id: U.cobranza, nombre: 'Cobranza', usuario: 'cobranza', rol: 'cobranza', activo: true, creado_en: '2026-12-01' },
  { id: U.director, nombre: 'Director', usuario: 'director', rol: 'director', activo: true, creado_en: '2026-12-01' }];
let solActual = null;
const hace = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const cli = (o) => ({ tipo_persona: 'PM', telefono: '6697770001', correo: null, direccion: 'Calle 1', rfc: 'CNP800101AB1', direccion_fiscal: 'Calle 1', vendedor_id: U.vendedor, activo: true, creado_en: hace(1), ...o });
const clientes = [cli({ id: 1, nombre: 'Clínica Nueva', prospecto: true }), cli({ id: 2, nombre: 'Hospital Antiguo', prospecto: false, rfc: 'HAN800101AB1' })];
const productos = [{ codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 0, activo: true }];
const sol = { id: 40, folio: 'FACT-0040', tipo: 'factura', flujo: 'venta_directa', cliente_id: 2, vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-09', metodo_pago: 'PPD', uso_cfdi: 'G03', forma_pago: '99 Por definir',
  con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 400, iva: 64, total: 464, monto_financiado: 0, fecha_procedimiento: null, notas_procedimiento: null,
  estado: 'pendiente', autorizada_por: null, autorizada_en: null, cancelada_motivo: null, creado_en: hace(1), pago_15_dias: true, nota_vendedor: 'Paga a 15 días' };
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
      if (t === 'papeleria_estado') return r.fulfill({ json: [b.p_cliente === 1 ? { tipo_persona: 'PM', faltantes: ['ine_frente', 'ine_reverso', 'constancia_fiscal', 'comprobante_domicilio', 'acta_constitutiva'], completa: false } : { tipo_persona: 'PM', faltantes: [], completa: true }] });
      if (t === 'crear_solicitud') return r.fulfill({ json: { ...sol, id: 41, folio: 'FACT-0041', cliente_id: b.p_cliente_id, pago_15_dias: false } });
      if (t === 'cancelar_pedidos_vencidos') return r.fulfill({ json: 0 });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send(productos);
    if (t === 'solicitudes') return send(solActual ? [solActual] : p('id') ? [{ ...sol, id: 41, folio: 'FACT-0041' }] : [sol]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Clínica'); await page.getByText('Clínica Nueva').first().click();
  await page.getByTestId('papeleria-factura').waitFor();
  ok((await page.getByTestId('papeleria-factura').innerText()).includes('acta constitutiva'), 'Cliente nuevo + factura: pide su papelería según el tipo de persona');
  await page.screenshot({ path: `${OUT}/P1_papeleria.png`, fullPage: true });
  await page.getByRole('button', { name: 'Remisión (sin IVA)' }).click();
  ok(await page.getByTestId('papeleria-factura').count() === 0, 'En remisión no se pide papelería');
  await page.getByRole('button', { name: 'Factura (IVA 16 %)' }).click();
  await page.getByText('Clínica Nueva').first().waitFor();
  await page.getByRole('button', { name: /Cambiar|×/ }).first().click().catch(() => {});
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Antiguo'); await page.getByText('Hospital Antiguo').first().click();
  await page.waitForTimeout(300);
  ok(await page.getByTestId('papeleria-factura').count() === 0, 'Cliente que ya está en la base: no se vuelve a pedir papelería');
  await page.getByLabel(/Pago a 15 días/).check();
  await page.getByRole('button', { name: 'Guardar solicitud' }).click();
  await page.getByTestId('pago15').waitFor().catch(() => {});
  const p15 = log.find((x) => x.t === 'pedir_pago_15_dias');
  ok(p15 && p15.b.p_id === 41 && p15.b.p_si === true, 'La vendedora pide «Pago a 15 días» al guardar');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'cobranza');
  await page.goto(BASE + '/flujo');
  const btn = page.getByRole('button', { name: '🗓 Aceptar con pago a 15 días' });
  await btn.waitFor();
  ok(await page.getByText('Pide pago a 15 días').count() >= 1, 'Cobranza ve que el pedido pide pago a 15 días');
  await page.screenshot({ path: `${OUT}/P2_cobranza.png` });
  await btn.click();
  await page.waitForTimeout(300);
  const a = log.find((x) => x.t === 'aceptar_pago_15_dias');
  ok(a && a.b.p_id === 40, 'Cobranza lo acepta sin el pago (abre cuenta a 15 días)');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/clientes');
  await page.getByRole('button', { name: /Nuevo cliente/ }).first().click();
  ok(await page.getByText('Celular (WhatsApp) *').count() === 1, 'El alta de cliente pide «Celular (WhatsApp)» obligatorio');
  await page.close();
}
{
  solActual = { ...sol, id: 50, folio: 'FACT-0050', estado: 'cancelada', cancelada_motivo: 'Prueba', pago_15_dias: false };
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'director');
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + '/solicitudes');
  await page.getByText('FACT-0050').first().click();
  const b = page.getByRole('button', { name: '🗑 Eliminar solicitud' });
  await b.waitFor();
  ok(await b.isDisabled(), 'Director: «Eliminar solicitud» en una cancelada, pide nota primero');
  await page.getByLabel('Nota para eliminar').fill('Era de prueba');
  await page.screenshot({ path: `${OUT}/P3_eliminar.png` });
  await b.click(); await page.waitForTimeout(400);
  const e = log.find((x) => x.t === 'eliminar_solicitud');
  ok(e && e.b.p_id === 50 && e.b.p_motivo === 'Era de prueba', 'Elimina con la nota');
  await page.close();
}
{
  solActual = { ...sol, id: 51, folio: 'FACT-0051', estado: 'cancelada', cancelada_motivo: 'Prueba', pago_15_dias: false };
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByText('FACT-0051').first().click(); await page.waitForTimeout(500);
  ok(await page.getByRole('button', { name: '🗑 Eliminar solicitud' }).count() === 0, 'La vendedora no ve «Eliminar»');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
