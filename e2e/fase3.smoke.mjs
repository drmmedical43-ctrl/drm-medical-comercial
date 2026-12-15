// Pantallas de la Fase 3 en Chrome real con Supabase simulado (la base se prueba aparte en PostgreSQL).
// Uso: PW=<ruta playwright> node e2e/fase3.smoke.mjs <url> <catalogo.json> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';

const [, , BASE, CATALOGO, OUT] = process.argv;
const cat = JSON.parse(readFileSync(CATALOGO, 'utf8'));
const productos = cat.map((f) => ({ codigo: f.codigo, nombre: f.nombre, precio_lista: f.precio_lista, venta_usd_ref: f.venta_usd_ref,
  descuento_distribuidores_pct: f.descuento_pct, stock: 50, stock_minimo: 5, activo: f.precio_lista > 0, actualizado_en: '2026-12-08' }));
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', almacen: '00000000-0000-0000-0000-0000000000e1', entrega: '00000000-0000-0000-0000-0000000000f1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol + ' prueba', usuario: rol, rol, activo: true, creado_en: '2026-12-08' }));
const clientes = [
  { id: 1, nombre: 'Dr. Persona Física', tipo_persona: 'PF', telefono: '6691112233', correo: null, direccion: 'Calle 1 #100, Mazatlán', rfc: 'PEPJ800101AB1', direccion_fiscal: 'Calle 1 #100, Mazatlán', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
  { id: 2, nombre: 'Mostrador contado', tipo_persona: null, telefono: '6690000000', correo: null, direccion: 'Av. del Mar 10', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
];
const cot = { id: 7, folio: 'COT-0007', cliente_id: 1, vendedor_id: U.vendedor, fecha: '2026-12-08', estado: 'confirmada', con_iva: true, subtotal: 720, iva: 115.2, total: 835.2 };
const cotItems = [{ id: 70, cotizacion_id: 7, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, precio_lista: 400, precio_aplicado: 360, descuento_pct: 10, importe: 720 }];
const solCir = { id: 5, folio: 'FACT-0005', tipo: 'factura', flujo: 'cirugia_programada', cliente_id: 1, vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-08',
  metodo_pago: 'PPD', uso_cfdi: 'G03', forma_pago: '99', con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 1080, iva: 172.8, total: 1252.8, monto_financiado: 0,
  fecha_procedimiento: '2026-12-15', notas_procedimiento: 'Colecistectomía', estado: 'entregada', creado_en: '2026-12-08', autorizada_por: U.gerente_comercial, autorizada_en: '2026-12-08T17:00:00Z', cancelada_motivo: null };
const solCirItems = [{ id: 50, solicitud_id: 5, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 3, precio_unitario: 360, precio_origen: 'cotizacion', precio_lista_ref: 400, descuento_heredado_pct: 10, importe: 1080, cantidad_surtida: 3, cantidad_consumida: null, devuelta_buen_estado: 0, devuelta_danada: 0 }];
const solVD = { ...solCir, id: 2, folio: 'FACT-0002', flujo: 'venta_directa', estado: 'surtida', subtotal: 800, iva: 128, total: 928, fecha_procedimiento: null, notas_procedimiento: null };
const envio = { id: 9, solicitud_id: 2, estado: 'en_transito', enviado_en: '2026-12-08T18:00:00Z', entregado_en: null, entregado_por: null, foto_path: null };
const envioCir = { id: 4, solicitud_id: 5, estado: 'entregado', enviado_en: '2026-12-08T18:00:00Z', enviado_por: U.almacen, entregado_en: '2026-12-08T20:00:00Z', entregado_por: U.entrega, foto_path: 'envios/4/f.jpg' };
const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
let rpcs = []; let subidas = [];

async function sesion(page, rol) {
  const uid = U[rol];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/storage/v1/**', (r) => {
    const u = new URL(r.request().url());
    if (r.request().method() === 'POST' && u.pathname.includes('/object/evidencias/')) { subidas.push(u.pathname.split('/object/evidencias/')[1]); return r.fulfill({ json: { Key: 'ok', Id: 'x' } }); }
    return r.fulfill({ status: 403, json: { message: 'sin acceso' } });
  });
  await page.route('**/rest/v1/**', async (r) => {
    const u = new URL(r.request().url()); const t = u.pathname.split('/').pop();
    const one = (r.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    const id = u.searchParams.get('id'); const sid = u.searchParams.get('solicitud_id');
    if (u.pathname.includes('/rpc/')) {
      const body = r.request().postDataJSON(); rpcs.push({ fn: t, body });
      if (t === 'crear_solicitud') return send({ ...solVD, id: 99, folio: 'FACT-0099', estado: 'pendiente' });
      return send(null);
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((p) => p.id === uid) : perfiles);
    if (t === 'productos') return send(productos.filter((p) => p.activo));
    if (t === 'clientes') return send(id ? clientes.filter((c) => `eq.${c.id}` === id) : clientes);
    if (t === 'cotizaciones') return send([cot]);
    if (t === 'cotizacion_items') return send(cotItems);
    if (t === 'solicitudes') {
      const todas = [solCir, solVD];
      if (id) return send(todas.filter((s) => `eq.${s.id}` === id || (id.startsWith('in.') && id.includes(String(s.id)))));
      return send(todas);
    }
    if (t === 'solicitud_items') return send(sid === 'eq.5' ? solCirItems : []);
    if (t === 'creditos' || t === 'documentos_venta') return send(one ? null : []);
    if (t === 'envios') return send(sid ? (sid === 'eq.2' ? envio : sid === 'eq.5' ? envioCir : null) : [envio]);
    if (t === 'envio_items') return send([{ id: 1, envio_id: 9, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, importe: 800 }]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Vendedor: solicitud desde cotización (R1) y R2 en pantalla ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/cotizaciones'); await page.getByText('COT-0007').click();
  await page.getByRole('button', { name: 'Generar solicitud →' }).click();
  await page.getByText('desde COT-0007').waitFor();
  ok(await page.getByText('precio heredado de la cotización y congelado').count() === 1, 'R1 en pantalla: la solicitud indica precio heredado y congelado');
  ok(await page.getByLabel('Precio 620').count() === 0 && await page.getByLabel('Cantidad 620').count() === 0, 'R1 en pantalla: precio y cantidad de la cotización no se editan');
  ok((await page.locator('.totales .total').first().innerText()).includes('835.20'), 'R1 en pantalla: 2 × $360 + IVA = $835.20');
  await page.screenshot({ path: `${OUT}/06_vendedor_solicitud_desde_cotizacion.png`, fullPage: true });
  await page.getByRole('button', { name: 'Guardar solicitud' }).click();
  await page.waitForTimeout(500);
  const c = rpcs.find((x) => x.fn === 'crear_solicitud');
  ok(c && c.body.p_cotizacion_id === 7 && c.body.p_items.every((i) => !('precio_unitario' in i) && !('precio_aplicado' in i)) && c.body.p_items[0].cotizacion_item_id === 70,
    'R1: la app manda solo código, cantidad y renglón de cotización; nunca el precio');
  await page.close();
}
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes'); await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…');
  await page.getByLabel('Cantidad').first().fill('20'); await b.fill('2'); await b.press('Enter');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Persona'); await page.getByText('Dr. Persona Física').first().click();
  await page.getByLabel('Solicitar crédito').check(); await page.getByLabel('Con anticipo').check(); await page.getByLabel('Monto del anticipo').fill('8000');
  const txt = await page.locator('.exito, .aviso').last().innerText();
  ok(txt.includes('26,800.00') && txt.includes('nivel B'), `R2 en pantalla: ${txt.split('(')[0].trim()}`);
  await page.screenshot({ path: `${OUT}/07_vendedor_solicitud_credito_anticipo.png`, fullPage: true });
  await page.getByRole('button', { name: 'Guardar solicitud' }).click(); await page.waitForTimeout(400);
  const c = rpcs.find((x) => x.fn === 'crear_solicitud');
  ok(c && c.body.p_con_credito && c.body.p_anticipo === 8000 && c.body.p_items[0].cantidad === 20, 'R2: el anticipo se captura en la solicitud y se manda con ella');
  await page.getByRole('button', { name: '← Volver' }).click().catch(() => {});
  await page.goto(BASE + '/solicitudes'); await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Mostrador'); await page.getByText('Mostrador contado').first().click();
  await page.getByRole('button', { name: 'Factura (IVA 16 %)' }).click();
  ok(await page.getByTestId('datos-fiscales').count() === 1, 'Cliente sin RFC: para factura pide ahí sus datos fiscales (remisión de contado no)');
  await page.goto(BASE + '/envios'); await page.getByText('FACT-0002').waitFor();
  ok(await page.getByText('📷 Marcar entregado').count() === 0, 'Vendedor: no puede marcar entregado');
  await page.close();
}

// ---------- Entrega: foto obligatoria ----------
{
  rpcs = []; subidas = [];
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'entrega');
  await page.goto(BASE); await page.waitForURL('**/envios');
  ok(page.url().endsWith('/envios'), 'Entrega abre en Envíos');
  await page.screenshot({ path: `${OUT}/08_entrega_envios_celular.png` });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file][capture]').setInputFiles({ name: 'entrega.png', mimeType: 'image/png', buffer: png });
  await page.getByText('Entrega registrada con foto.').waitFor({ timeout: 10000 });
  const m = rpcs.find((x) => x.fn === 'marcar_entregado');
  ok(subidas.length === 1 && subidas[0].startsWith('envios/9/') && m && m.body.p_foto_path === subidas[0], `Entrega: sube la foto a evidencias/${subidas[0]} y la base la verifica al marcar`);
  await page.close();
}

// ---------- Almacén: cirugía, consumo real y devolución ----------
{
  rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'almacen');
  await page.goto(BASE); await page.waitForURL('**/almacen');
  ok(page.url().endsWith('/almacen'), 'Almacén abre en Almacén');
  await page.getByRole('button', { name: /Cirugías: registrar consumo/ }).click(); await page.getByText('FACT-0005').click();
  const rastro = await page.getByTestId('rastro').innerText();
  ok(['Vendió: vendedor prueba', 'Autorizó: gerente_comercial prueba', 'Sacó de almacén: almacen prueba', 'Entregó: entrega prueba'].every((t) => rastro.includes(t)),
    'Solicitud muestra quién vendió, autorizó, sacó de almacén y entregó');
  await page.getByLabel('consumida 620').fill('2'); await page.getByLabel('buen 620').fill('1');
  await page.screenshot({ path: `${OUT}/09_almacen_consumo_cirugia.png` });
  await page.getByRole('button', { name: 'Registrar consumo y devolución' }).click(); await page.waitForTimeout(400);
  const r = rpcs.find((x) => x.fn === 'registrar_consumo');
  ok(r && r.body.p_renglones[0].consumida === 2 && r.body.p_renglones[0].buen_estado === 1 && r.body.p_renglones[0].danada === 0, 'Cirugía: consumo 2 + devuelto bueno 1 enviado a la base');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\nPASA: ${resultados.filter((r) => r.startsWith('PASA')).length}  FALLA: ${resultados.filter((r) => r.startsWith('FALLA')).length}`);
