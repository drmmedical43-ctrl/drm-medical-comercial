// Importar existencias desde Excel, corroborar los que quedan en 0 y poner precio a los artículos sin precio (almacén).
// Uso: PW=<ruta playwright> node e2e/stock.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
import ExcelJS from 'exceljs';
const [, , BASE, OUT] = process.argv;
const U = { almacen: '00000000-0000-0000-0000-0000000000e1', vendedor: '00000000-0000-0000-0000-0000000000b1' };
const perfiles = Object.entries(U).map(([rol, id]) => ({ id, nombre: rol, usuario: rol, rol, activo: true, creado_en: '2026-12-01' }));
const productos = [
  { codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 0, stock_minimo: 0, activo: true },
  { codigo: 102, nombre: 'Electrodo 102', precio_lista: 950, descuento_distribuidores_pct: 0, stock: 4, stock_minimo: 0, activo: true },
  { codigo: 210, nombre: 'Pinza 210', precio_lista: 1500, descuento_distribuidores_pct: 0, stock: 0, stock_minimo: 0, activo: true },
  { codigo: 621, nombre: 'PAQUETE Grapadora', precio_lista: 0, descuento_distribuidores_pct: null, stock: 0, stock_minimo: 0, activo: false },
];
const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Inventario');
ws.addRow(['Conteo diciembre']); ws.addRow(['CÓDIGO', 'DESCRIPCIÓN', 'EXISTENCIA']);
ws.addRow([620, 'Aguja', 12]); ws.addRow([102, 'Electrodo', 4]); ws.addRow([210, 'Pinza', 0]); ws.addRow([99999, 'No existe', 2]);
const archivo = `${OUT}/stock_prueba.xlsx`; await wb.xlsx.writeFile(archivo);

const resultados = []; const ok = (c, t) => resultados.push(`${c ? 'PASA ' : 'FALLA'}  ${t}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function sesion(page, rol) {
  const uid = U[rol]; const log = [];
  await page.route('**/auth/v1/**', (r) => r.fulfill({ json: {} }));
  await page.route('**/functions/v1/**', (r) => r.fulfill({ json: { ok: false } }));
  await page.route('**/rest/v1/**', async (r) => {
    const req = r.request(); const u = new URL(req.url()); const t = u.pathname.split('/').pop();
    const one = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const send = (x) => r.fulfill({ json: one ? (Array.isArray(x) ? x[0] ?? null : x) : x });
    if (u.pathname.includes('/rpc/')) {
      const b = req.postDataJSON(); log.push({ t, b });
      if (t === 'importar_stock') return r.fulfill({ json: { actualizados: 1, sin_cambio: 2, no_encontrados: [99999], en_cero: [{ codigo: 210, nombre: 'Pinza 210' }] } });
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [{ fecha: null, valor: 17.34, fuente: 'Respaldo', es_respaldo: true, dias_atraso: null }] });
      if (t === 'stock_disponible') return r.fulfill({ json: [] });
      return r.fulfill({ json: t === 'poner_precio_inicial' ? { ...productos[3], precio_lista: b.p_precio, activo: true } : null });
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'productos') return send(productos);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'almacen');
  await page.goto(BASE + '/catalogo');
  await page.getByText('Aguja de Veres').waitFor();
  ok(await page.getByText('Importar catálogo (Excel)').count() === 0, 'Almacén importa stock pero no el catálogo (precios y costos son de dirección)');
  await page.getByLabel('Archivo de stock').setInputFiles(archivo);
  await page.getByRole('heading', { name: 'Importar existencias' }).waitFor();
  const txt = await page.locator('body').innerText();
  ok(/Hoja «Inventario»/.test(txt) && /1 cambian/.test(txt) && /1 no están en el catálogo/.test(txt), 'Vista previa: hoja leída, 1 cambia (620: 0→12) y 1 código no está en el catálogo');
  await page.screenshot({ path: `${OUT}/S1_vista_previa_stock.png` });
  await page.getByRole('button', { name: 'Importar existencias' }).click();
  await page.getByRole('heading', { name: '1 producto(s) quedaron en 0' }).waitFor();
  const imp = log.find((x) => x.t === 'importar_stock');
  ok(imp && imp.b.p_filas.length === 4 && imp.b.p_filas.find((f) => f.codigo === 620).stock === 12 && /Conteo de existencias/.test(imp.b.p_motivo), 'Manda a la base los 4 renglones con su motivo');
  ok(await page.locator('table', { has: page.getByRole('button', { name: 'Dar de baja' }) }).getByRole('cell', { name: 'Pinza 210' }).count() === 1, 'Al terminar muestra los que quedaron en 0 para corroborar');
  await page.screenshot({ path: `${OUT}/S2_en_cero.png` });
  await page.getByRole('button', { name: 'Dar de baja' }).click();
  await page.getByText('dado de baja').waitFor();
  ok(log.some((x) => x.t === 'baja_producto' && x.b.p_codigo === 210 && x.b.p_motivo === 'Ya no se maneja'), '«Dar de baja» el 210 con motivo');
  await page.getByRole('button', { name: 'Listo' }).click();
  await page.locator('tr', { hasText: 'PAQUETE Grapadora' }).getByRole('button', { name: 'Poner precio' }).click();
  await page.locator('#pp-precio').fill('3200');
  await page.getByRole('button', { name: 'Guardar precio' }).click();
  await page.getByText('Precio de 621 guardado').waitFor();
  ok(log.some((x) => x.t === 'poner_precio_inicial' && x.b.p_codigo === 621 && x.b.p_precio === 3200), 'Almacén pone el precio del 621 (sin precio en el Excel)');
  ok(await page.locator('tr', { hasText: 'Aguja de Veres' }).getByRole('button', { name: 'Poner precio' }).count() === 0, '«Poner precio» solo aparece en artículos en $0');
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'vendedor');
  await page.goto(BASE + '/catalogo');
  await page.getByText('Aguja de Veres').waitFor();
  ok(await page.getByText('Importar stock').count() === 0 && await page.getByRole('button', { name: 'Poner precio' }).count() === 0, 'La vendedora no importa stock ni pone precios');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
