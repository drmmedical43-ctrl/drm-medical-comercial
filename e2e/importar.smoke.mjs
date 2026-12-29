// Importar cartera (Cobranza) y clientes desde Excel, alta «nuevo / ya era cliente», remisión solo contado y datos fiscales al facturar.
// Uso: PW=<ruta playwright> node e2e/importar.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', cobranza: '00000000-0000-0000-0000-0000000000c1' };
const perfiles = [{ id: U.vendedor, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' },
  { id: U.cobranza, nombre: 'Cobranza', usuario: 'cobranza', rol: 'cobranza', activo: true, creado_en: '2026-12-01' }];
const clientes = [{ id: 1, nombre: 'Prospecto Sin RFC', tipo_persona: null, telefono: '6697770001', correo: null, direccion: 'Calle 1 Mazatlán', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-10', prospecto: true }];
const productos = [{ codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 0, activo: true }];
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function sesion(page, rol) {
  const uid = U[rol]; const log = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop(); const p = (k) => u.searchParams.get(k);
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); log.push({ t, b });
      if (t === 'importar_cartera') return r.fulfill({ json: { importadas: 1, clientes_nuevos: 1, omitidas: [], errores: [{ fila: 3, folio: 'A-1240', error: 'cliente nuevo «Dr. Juan Ejemplo»: falta su celular (10 dígitos)' }] } });
      if (t === 'importar_clientes') return r.fulfill({ json: { importados: 2, omitidos: [], errores: [] } });
      if (t === 'guardar_historial_previo') return r.fulfill({ json: { ...clientes[0], id: 9, nombre: 'Ya Era', prospecto: false, compras_previas: b.p_compras, monto_facturado_previo: b.p_monto } });
      if (t === 'marcar_cliente_existente') return r.fulfill({ json: { ...clientes[0], id: 9, nombre: 'Ya Era', prospecto: false } });
      if (t === 'crear_solicitud') return r.fulfill({ json: { id: 41, folio: 'REM-0041', tipo: 'remision', flujo: 'venta_directa', cliente_id: 1, vendedor_id: uid, estado: 'pendiente', total: 400, subtotal: 400, iva: 0, creado_en: new Date().toISOString() } });
      if (t === 'papeleria_estado') return r.fulfill({ json: [{ tipo_persona: null, faltantes: ['tipo_persona'], completa: false }] });
      return r.fulfill({ json: null });
    }
    if (t === 'clientes' && req.method() === 'POST') { log.push({ t: 'insert_cliente', b: req.postDataJSON() }); return send({ ...clientes[0], ...req.postDataJSON(), id: 9, prospecto: true }); }
    if (t === 'clientes' && req.method() === 'PATCH') { log.push({ t: 'update_cliente', b: req.postDataJSON() }); return send({ ...clientes[0], ...req.postDataJSON() }); }
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send(productos);
    if (t === 'v_cobranza_cuentas') return send([]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'cobranza');
  await page.goto(BASE + '/cobranza');
  await page.getByRole('button', { name: '📥 Importar cartera (Excel)' }).click();
  await page.getByLabel('Archivo de cartera').setInputFiles('public/plantillas/plantilla_cartera.xlsx');
  await page.getByTestId('vista-importar').waitFor();
  ok((await page.getByTestId('vista-importar').innerText()).includes('2 renglón(es)'), 'Cobranza: la plantilla se lee y muestra la vista previa (2 renglones)');
  await page.screenshot({ path: `${OUT}/I1_cartera_vista.png` });
  await page.getByRole('button', { name: 'Importar 2' }).click();
  await page.getByTestId('resultado-importar').waitFor();
  const c = log.find((x) => x.t === 'importar_cartera');
  const f = c?.b.p_filas?.[0];
  ok(f && f.cliente === 'Hospital Ejemplo SA de CV' && f.folio === 'A-1234' && f.fecha === '2026-10-15' && f.total === 30000 && f.pagado === 10000 && String(f.plazo) === '60' && f.vendedor === 'Ana Vendedora',
    'Manda cliente, folio, fecha, total, pagado, plazo y vendedor a la base');
  ok((await page.getByTestId('resultado-importar').innerText()).includes('falta su celular'), 'Muestra el resultado y los renglones que no entraron con su motivo');
  await page.screenshot({ path: `${OUT}/I2_cartera_resultado.png` });
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/clientes');
  await page.getByRole('button', { name: '📥 Importar clientes (Excel)' }).click();
  await page.getByLabel('Archivo de clientes').setInputFiles('public/plantillas/plantilla_clientes.xlsx');
  await page.getByRole('button', { name: 'Importar 2' }).click();
  await page.getByTestId('resultado-importar').waitFor();
  const c = log.find((x) => x.t === 'importar_clientes');
  ok(c && c.b.p_filas.length === 2 && c.b.p_filas[0].nombre === 'Clínica Ejemplo' && c.b.p_filas[0].celular === '6691112233' && c.b.p_filas[0].direccion === 'Av. Ejemplo 123, Mazatlán',
    'Vendedora: importa su cartera de clientes desde la plantilla');
  ok(c && c.b.p_filas[0].compras_previas === 8 && c.b.p_filas[0].monto_facturado_previo === 125400.5 && c.b.p_filas[1].compras_previas === null,
    'La plantilla trae «Veces que ha comprado» y «Monto facturado» (opcionales)');
  await page.keyboard.press('Escape'); await page.goto(BASE + '/clientes');
  await page.getByRole('button', { name: '+ Nuevo cliente' }).click();
  ok(await page.getByText('Dirección fiscal', { exact: true }).count() === 0 && await page.getByRole('button', { name: /Agregar datos fiscales/ }).count() === 1, 'Alta de cliente: RFC y dirección fiscal no se piden (opcionales, se piden al facturar)');
  await page.locator('.campo', { hasText: 'Nombre o razón social *' }).locator('input').fill('Ya Era');
  await page.locator('.campo', { hasText: 'Celular (WhatsApp) *' }).locator('input[inputmode="tel"]').fill('6691230000');
  await page.locator('.campo', { hasText: 'Dirección de entrega *' }).locator('input').fill('Calle Ya Era 1, Mazatlán');
  await page.getByRole('button', { name: 'Guardar cliente' }).click();
  await page.getByText('Indica si es un cliente nuevo').waitFor();
  ok(true, 'Pide elegir «Nuevo» o «Ya era cliente»');
  ok(await page.getByTestId('historial-form').count() === 0, 'Antes de elegir, no pide historial');
  await page.getByRole('button', { name: 'Nuevo (prospecto)' }).click();
  await page.getByRole('button', { name: 'Persona física' }).click();
  ok(await page.getByTestId('historial-form').count() === 0, 'Un prospecto no lleva historial de compras');
  await page.getByRole('button', { name: 'Ya era cliente (base de datos)' }).click();
  await page.getByLabel('Veces que ha comprado').fill('12');
  await page.getByLabel('Monto facturado en total ($)').fill('154,300.50');
  await page.screenshot({ path: `${OUT}/I3_alta.png` });
  await page.getByRole('button', { name: 'Guardar cliente' }).click();
  await page.waitForTimeout(500);
  ok(log.some((x) => x.t === 'insert_cliente') && log.some((x) => x.t === 'marcar_cliente_existente' && x.b.p_id === 9), '«Ya era cliente» lo guarda como cliente en base de datos');
  ok(log.some((x) => x.t === 'guardar_historial_previo' && x.b.p_id === 9 && x.b.p_compras === 12 && x.b.p_monto === 154300.5), 'Guarda las veces que ha comprado y el monto facturado');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Prospecto'); await page.getByText('Prospecto Sin RFC').first().click();
  await page.getByRole('button', { name: 'Factura (IVA 16 %)' }).click();
  await page.getByTestId('datos-fiscales').waitFor();
  ok(true, 'Prospecto sin RFC: al elegir factura se piden ahí sus datos fiscales');
  await page.locator('input[list="metodos"]').fill('PPD Pago en parcialidades o diferido');
  await page.getByRole('button', { name: 'Remisión (sin IVA)' }).click();
  ok(await page.getByTestId('remision-contado').count() === 1 && await page.getByLabel(/Pago a 15 días/).count() === 1, 'Remisión: queda «Contado», no hereda «parciales» de la factura y ofrece pago a 15 días');
  await page.getByLabel(/Pago a 15 días/).check();
  await page.screenshot({ path: `${OUT}/I4_remision.png` });
  await page.getByRole('button', { name: 'Guardar solicitud' }).click(); await page.waitForTimeout(400);
  const s = log.find((x) => x.t === 'crear_solicitud');
  ok(s && s.b.p_tipo === 'remision' && s.b.p_metodo_pago === 'Contado' && s.b.p_con_credito === false, 'La remisión se guarda de contado');
  const p15 = log.find((x) => x.t === 'pedir_pago_15_dias');
  ok(p15 && p15.b.p_si === true, 'Cliente sin RFC: la remisión pide pago a 15 días sin datos fiscales');
  await page.getByRole('button', { name: /Volver|Cerrar|×/ }).first().click().catch(() => {});
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Prospecto'); await page.getByText('Prospecto Sin RFC').first().click();
  await page.getByRole('button', { name: 'Factura (IVA 16 %)' }).click();
  await page.getByLabel('RFC *').fill('PSR800101AB1'); await page.getByLabel('Dirección fiscal *').fill('Calle Fiscal 1, Mazatlán');
  await page.getByLabel('Tipo de persona').selectOption('PM');
  await page.getByRole('button', { name: 'Guardar datos fiscales' }).click(); await page.waitForTimeout(400);
  const u = log.find((x) => x.t === 'update_cliente');
  ok(u && u.b.rfc === 'PSR800101AB1' && u.b.direccion_fiscal === 'Calle Fiscal 1, Mazatlán' && await page.getByTestId('datos-fiscales').count() === 0, 'Guarda RFC y dirección fiscal y ya deja facturar');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
