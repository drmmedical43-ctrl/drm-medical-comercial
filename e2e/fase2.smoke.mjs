// Prueba de pantallas de la Fase 2 en Chrome real, con las respuestas de Supabase simuladas
// (la base ya se probó aparte en PostgreSQL). Uso: node e2e/fase2.smoke.mjs <url> <excel> <catalogo.json> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import { readFileSync } from 'node:fs';

const [, , BASE, EXCEL, CATALOGO, OUT] = process.argv;
const cat = JSON.parse(readFileSync(CATALOGO, 'utf8'));
const productos = cat.map((f) => ({ codigo: f.codigo, nombre: f.nombre, precio_lista: f.precio_lista, venta_usd_ref: f.venta_usd_ref,
  descuento_distribuidores_pct: f.descuento_pct, stock: f.codigo === 102 ? 3 : 20, stock_minimo: f.codigo === 102 ? 5 : 0, activo: f.precio_lista > 0, actualizado_en: '2026-12-08' }));
const costos = cat.map((f) => ({ codigo: f.codigo, costo_unitario: f.costo }));
const U = { vendedor: '00000000-0000-0000-0000-0000000000b1', gerente_comercial: '00000000-0000-0000-0000-0000000000a1' };
const perfiles = [
  { id: U.vendedor, nombre: 'Vendedor Prueba', usuario: 'vendedor1', rol: 'vendedor', activo: true, creado_en: '2026-12-08' },
  { id: U.gerente_comercial, nombre: 'Gerente Prueba', usuario: 'gerente', rol: 'gerente_comercial', activo: true, creado_en: '2026-12-08' },
];
const clientes = [
  { id: 1, nombre: 'Dr. Persona Física', tipo_persona: 'PF', telefono: '6691112233', correo: null, direccion: 'Calle 1 #100, Mazatlán', rfc: 'PEPJ800101AB1', direccion_fiscal: 'Calle 1 #100, Mazatlán', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
  { id: 2, nombre: 'Mostrador contado', tipo_persona: null, telefono: '6690000000', correo: null, direccion: 'Av. del Mar 10', rfc: null, direccion_fiscal: null, vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-08' },
];
const resultados = []; const ok = (c, t) => { resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`); };
let llamadasCostos = 0; let rpcs = [];

async function sesion(page, rol) {
  const uid = U[rol];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/storage/v1/**', (r) => r.fulfill({ status: 403, json: { message: 'sin acceso' } }));
  await page.route('**/rest/v1/**', async (r) => {
    const u = new URL(r.request().url()); const t = u.pathname.split('/').pop();
    const one = (r.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const body = r.request().postDataJSON(); rpcs.push({ fn: t, body });
      if (t === 'papeleria_estado') return send([{ tipo_persona: 'PF', faltantes: ['constancia_fiscal', 'comprobante_domicilio'], completa: false }]);
      if (t === 'importar_productos') return send({ nuevos: body.p_filas.length, actualizados: 0, sin_cambio: 0, sin_precio_inactivos: [{ codigo: 621 }, { codigo: 1000 }], alertas_stock: [] });
      if (t === 'guardar_cotizacion') {
        const sub = body.p_items.reduce((s, i) => s + i.cantidad * i.precio_aplicado, 0); const iva = body.p_con_iva ? Math.round(sub * 16) / 100 : 0;
        return send({ id: 1, folio: 'COT-0001', cliente_id: body.p_cliente_id, vendedor_id: uid, fecha: '2026-12-08', estado: body.p_estado, con_iva: body.p_con_iva, subtotal: sub, iva, total: sub + iva });
      }
      return send([]);
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((p) => p.id === uid) : perfiles);
    if (t === 'productos') return send(u.searchParams.get('activo') ? productos.filter((p) => p.activo) : productos);
    if (t === 'producto_costos') { llamadasCostos++; return send(rol === 'vendedor' ? [] : costos); }
    if (t === 'clientes') return send(clientes);
    if (t === 'cliente_documentos') return send([]);
    if (t === 'cotizaciones') return send(u.searchParams.get('id') ? [{ id: 1, folio: 'COT-0001', cliente_id: 1, vendedor_id: uid, fecha: '2026-12-08', estado: 'en_espera', con_iva: true, subtotal: 720, iva: 115.2, total: 835.2 }] : []);
    if (t === 'cotizacion_items') return send([{ id: 1, cotizacion_id: 1, producto_codigo: 620, descripcion: 'Aguja de Veres', cantidad: 2, precio_lista: 400, precio_aplicado: 360, descuento_pct: 10, importe: 720 }]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// ---------- Vendedor (celular) ----------
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE);
  await page.waitForURL('**/rendimiento');
  ok(page.url().endsWith('/rendimiento'), 'Vendedor abre en Rendimiento (su pantalla de trabajo)');
  await page.goto(BASE + '/catalogo'); await page.getByText('Catálogo').first().waitFor();
  await page.getByRole('cell', { name: 'Aguja de Veres', exact: true }).waitFor();
  ok(llamadasCostos === 0, 'Vendedor: la app ni siquiera pide producto_costos');
  ok(await page.getByRole('columnheader', { name: 'Costo' }).count() === 0, 'Vendedor: catálogo sin columnas de costo/utilidad');
  ok(await page.getByText('Importar Excel').count() === 0, 'Vendedor: sin botón de importar');
  await page.screenshot({ path: `${OUT}/01_vendedor_catalogo_celular.png` });

  await page.goto(BASE + '/cotizaciones'); await page.getByRole('button', { name: '+ Nueva cotización' }).click();
  const buscador = page.getByPlaceholder('Buscar insumo por código o nombre…');
  await buscador.fill('620'); await buscador.press('Enter');
  ok(await buscador.inputValue() === '', 'Selector fijo: al elegir, el insumo baja a la lista y el buscador queda limpio');
  await page.getByLabel('Cantidad 620').fill('2');
  await page.getByLabel('Precio 620').fill('360');
  await page.getByPlaceholder('Buscar cliente (nombre, RFC o teléfono)…').fill('Persona'); await page.getByText('Dr. Persona Física').first().click();
  const total = await page.locator('.totales .total').innerText();
  ok(total.includes('835.20'), `Descuento 620 a $360: total con IVA ${total.replace(/\s+/g, ' ')}`);
  ok(await page.getByText('10.00%').count() > 0, 'Se muestra el descuento 10.00 % contra lista $400');
  await page.getByLabel('Precio 620').fill('401');
  ok(await page.getByText('No puede ser mayor a la lista').count() === 1, 'Precio $401 arriba de lista: marcado en rojo');
  await page.getByRole('button', { name: 'Confirmada' }).click(); await page.getByRole('button', { name: 'Guardar cotización' }).click();
  ok(await page.getByText('está arriba de la lista').count() === 1 && !rpcs.some((x) => x.fn === 'guardar_cotizacion'), 'Precio arriba de lista: no se guarda');
  await page.getByLabel('Precio 620').fill('360');
  for (const c of ['176', '102', '2', '210', '3', '4', '5', '6', '7']) { await buscador.fill(c); await buscador.press('Enter'); }
  await page.mouse.wheel(0, 1500); await page.waitForTimeout(300);
  const caja = await page.locator('.selector-fijo').boundingBox();
  ok(caja && caja.y >= 0 && caja.y < 120, `Selector fijo sigue visible arriba tras desplazarse (y=${Math.round(caja?.y ?? -1)})`);
  await page.screenshot({ path: `${OUT}/02_vendedor_cotizacion_selector_fijo_celular.png` });
  await page.getByRole('button', { name: 'Guardar cotización' }).click();
  await page.getByText('Cotización COT-0001 guardada').waitFor();
  const g = rpcs.find((x) => x.fn === 'guardar_cotizacion');
  ok(g && g.body.p_estado === 'confirmada' && g.body.p_items.find((i) => i.codigo === 620).precio_aplicado === 360, 'Guarda con guardar_cotizacion: 620 a $360, estado confirmada');

  await page.goto(BASE + '/clientes'); await page.getByText('Mostrador contado').first().waitFor();
  ok(await page.getByText('Solo remisión (contado)').count() === 1, 'Cliente sin RFC marcado como solo remisión de contado');
  await page.getByText('Dr. Persona Física').first().click(); await page.getByText('Papelería persona física').waitFor();
  ok(await page.getByRole('button', { name: 'Ver' }).count() === 0, 'Expediente: el vendedor puede subir pero no tiene «Ver»');
  ok(await page.getByText('📷 Subir').count() === 2, 'Expediente: muestra los 2 documentos que faltan para subir');
  await page.screenshot({ path: `${OUT}/03_vendedor_expediente_celular.png`, fullPage: true });
  await page.close();
}

// ---------- Gerente comercial (computadora) ----------
{
  llamadasCostos = 0; rpcs = [];
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  await sesion(page, 'gerente_comercial');
  await page.goto(BASE); await page.waitForURL('**/rendimiento');
  ok(page.url().endsWith('/rendimiento'), 'gerente_comercial abre en Rendimiento general');
  await page.goto(BASE + '/catalogo'); await page.getByRole('cell', { name: 'Aguja de Veres', exact: true }).waitFor();
  ok(await page.getByRole('columnheader', { name: 'Costo' }).count() === 1, 'gerente_comercial ve costo y utilidad');
  ok(await page.getByText('en o bajo el stock mínimo').count() === 1, 'Alerta de stock visible (102: 3 de mínimo 5)');
  await page.screenshot({ path: `${OUT}/04_gerente_catalogo.png` });
  await page.getByLabel('Archivo del catálogo').setInputFiles(EXCEL);
  await page.getByText('Vista previa de importación').waitFor({ timeout: 20000 });
  const etiquetas = await page.locator('.modal .etiqueta').allInnerTexts();
  ok(etiquetas.some((e) => e.includes('177 nuevos')) === false && etiquetas.some((e) => /sin cambio/.test(e)), `Vista previa contra catálogo actual: ${etiquetas.slice(0, 3).join(' · ')}`);
  ok(await page.getByText('precio $0').count() === 2, 'Vista previa avisa 621 y 1000 con precio $0 (entran inactivos)');
  await page.screenshot({ path: `${OUT}/05_gerente_vista_previa_importacion.png` });
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\nPASA: ${resultados.filter((r) => r.startsWith('PASA')).length}  FALLA: ${resultados.filter((r) => r.startsWith('FALLA')).length}`);
