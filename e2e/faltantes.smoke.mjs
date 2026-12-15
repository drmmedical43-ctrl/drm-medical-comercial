// Stock mínimo al importar (columna MÍNIMO, SKU de CONTPAQi) y avisos de pedidos que no alcanzan por stock o apartado.
// Uso: PW=<ruta playwright> node e2e/faltantes.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import ExcelJS from 'exceljs';
const [, , BASE, OUT] = process.argv;
const U = { almacen: '00000000-0000-0000-0000-0000000000e1', vendedor: '00000000-0000-0000-0000-0000000000b1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol === 'vendedor' ? 'Ana Vendedora' : 'Almacén', usuario: rol, rol, activo: true, creado_en: '2026-12-01' }));
const productos = [
  { codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 9, stock_minimo: 0, activo: true },
  { codigo: 102, nombre: 'Grapeo Endo Gia Morado', precio_lista: 950, descuento_distribuidores_pct: 0, stock: 100, stock_minimo: 10, activo: true },
];
const disponible = [{ codigo: 620, stock: 9, apartado: 7, disponible: 2 }, { codigo: 102, stock: 100, apartado: 0, disponible: 100 }];
const clientes = [{ id: 2, nombre: 'Hospital Antiguo', tipo_persona: 'PF', telefono: '6697770001', correo: null, direccion: 'Calle 1', rfc: 'HAN800101AB1', direccion_fiscal: 'Calle 1', vendedor_id: U.vendedor, activo: true, creado_en: '2026-12-01', prospecto: false }];
const sol = { id: 70, folio: 'REM-0070', tipo: 'remision', flujo: 'venta_directa', cliente_id: 2, vendedor_id: U.vendedor, cotizacion_id: null, fecha: '2026-12-15', metodo_pago: 'Contado', uso_cfdi: null, forma_pago: '01 Efectivo',
  con_credito: false, con_anticipo: false, anticipo: 0, subtotal: 2000, iva: 0, total: 2000, monto_financiado: 0, fecha_procedimiento: null, notas_procedimiento: null,
  estado: 'pendiente', autorizada_por: null, autorizada_en: null, cancelada_motivo: null, creado_en: new Date().toISOString() };
const faltas = [{ solicitud_id: 70, folio: 'REM-0070', estado: 'pendiente', vendedor_id: U.vendedor, cliente_id: 2, codigo: 620, nombre: 'Aguja de Veres', pedido: 5, stock: 9, apartado: 7, disponible: 2 }];
const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Existencias');
ws.addRow(['SKU', 'DESCRIPCIÓN', 'EXISTENCIA', 'MÍNIMO']);
ws.addRow([620, 'Aguja', 9, 4]); ws.addRow([102, 'Grapeo', 100, null]);
const archivo = `${OUT}/existencias_minimo.xlsx`; await wb.xlsx.writeFile(archivo);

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
      if (t === 'importar_stock') return r.fulfill({ json: { actualizados: 0, sin_cambio: 2, minimos: 1, no_encontrados: [], en_cero: [] } });
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [{ fecha: null, valor: 17.34, fuente: 'Respaldo', es_respaldo: true, dias_atraso: null }] });
      if (t === 'stock_disponible') return r.fulfill({ json: disponible });
      if (t === 'pedidos_sin_stock') return r.fulfill({ json: faltas });
      if (t === 'cancelar_pedidos_vencidos') return r.fulfill({ json: 0 });
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(p('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'productos') return send(productos);
    if (t === 'clientes') return send(clientes);
    if (t === 'solicitudes') return send(p('estado') === 'eq.cancelada' || p('docs_pedidos_en') ? [] : [sol]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
// 1) Almacén importa existencias con columna MÍNIMO (encabezado SKU como CONTPAQi)
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'almacen');
  await page.goto(BASE + '/catalogo');
  await page.getByText('Aguja de Veres').first().waitFor();
  await page.getByLabel('Archivo de stock').setInputFiles(archivo);
  await page.getByRole('heading', { name: 'Importar existencias' }).waitFor();
  const txt = await page.locator('.modal, [role=dialog], body').first().innerText();
  ok(/Mínimo ahora/.test(txt) && /1 cambian/.test(txt), 'Vista previa: lee SKU y muestra el mínimo nuevo (620: 0→4)');
  await page.screenshot({ path: `${OUT}/F1_minimo_vista_previa.png` });
  await page.getByRole('button', { name: 'Importar existencias' }).click();
  await page.waitForTimeout(500);
  const imp = log.find((x) => x.t === 'importar_stock');
  ok(imp && imp.b.p_filas.find((f) => f.codigo === 620).minimo === 4 && imp.b.p_filas.find((f) => f.codigo === 102).minimo === null, 'Manda el mínimo (vacío = conserva el actual)');
  ok(await page.getByText('Stock mínimo puesto en 1 producto(s)').count() === 1, 'Confirma cuántos mínimos se pusieron');
  await page.close();
}
// 2) Almacén ve los pedidos que no alcanzan junto a las alertas
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'almacen');
  await page.goto(BASE + '/almacen');
  await page.getByRole('button', { name: /Alertas de stock/ }).click();
  await page.getByTestId('almacen-sin-stock').waitFor();
  ok((await page.getByTestId('almacen-sin-stock').innerText()).includes('7 apartadas para otros pedidos'), 'Almacén: pedido que no alcanza (2 disponibles, 7 apartadas)');
  await page.screenshot({ path: `${OUT}/F2_almacen_sin_stock.png`, fullPage: true });
  await page.close();
}
// 3) La vendedora: aviso al capturar, en su Flujo de trabajo y en el detalle
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/solicitudes');
  await page.getByRole('button', { name: '+ Solicitud sin cotización' }).click();
  const b = page.getByPlaceholder('Buscar insumo por código o nombre…'); await b.fill('620'); await b.press('Enter');
  await page.getByLabel('Cantidad 620').fill('5');
  await page.getByTestId('falta-620').waitFor();
  ok((await page.getByTestId('falta-620').innerText()).includes('solo hay 2 disponibles (7 apartadas'), 'Al capturar: «No alcanza, solo hay 2 disponibles (7 apartadas)»');
  await page.getByLabel('Cantidad 620').fill('2');
  await page.waitForTimeout(200);
  ok(await page.getByTestId('falta-620').count() === 0, 'Si alcanza, no hay aviso');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/flujo');
  await page.getByTestId('flujo-sin-stock').waitFor();
  ok((await page.getByTestId('flujo-sin-stock').innerText()).includes('REM-0070'), 'Flujo de trabajo: «Tus pedidos que no alcanzan»');
  await page.screenshot({ path: `${OUT}/F3_flujo_sin_stock.png`, fullPage: true });
  await page.getByTestId('flujo-sin-stock').getByRole('button', { name: 'Ver solicitud' }).click();
  await page.getByTestId('falta-stock').waitFor();
  ok((await page.getByTestId('falta-stock').innerText()).includes('Aguja de Veres'), 'Detalle de la solicitud: «No alcanza el stock»');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
if (resultados.some((r) => r.startsWith('FALLA'))) process.exit(1);
