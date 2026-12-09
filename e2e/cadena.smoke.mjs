// Producto apartado/disponible, reasignar clientes de un vendedor dado de baja y mapa de la cadena de checklists.
// Uso: PW=<ruta playwright> node e2e/cadena.smoke.mjs <url> <carpeta-capturas>
const { chromium } = await import(process.env.PW ?? 'playwright');
const [, , BASE, OUT] = process.argv;
const U = { director: '00000000-0000-0000-0000-0000000000d1', almacen: '00000000-0000-0000-0000-0000000000e1', vendedor: '00000000-0000-0000-0000-0000000000b1', vendedor2: '00000000-0000-0000-0000-0000000000b2' };
const perfiles = [
  { id: U.director, nombre: 'Director', usuario: 'director', rol: 'director', activo: true, creado_en: '2026-12-01' },
  { id: U.almacen, nombre: 'Almacén', usuario: 'almacen', rol: 'almacen', activo: true, creado_en: '2026-12-01' },
  { id: U.vendedor, nombre: 'Ana Vendedora', usuario: 'vendedor', rol: 'vendedor', activo: true, creado_en: '2026-12-01' },
  { id: U.vendedor2, nombre: 'Beto Baja', usuario: 'vendedor2', rol: 'vendedor', activo: false, creado_en: '2026-12-01' },
];
let clientes = [1, 2, 3].map((i) => ({ id: i, nombre: `Cliente ${i}`, tipo_persona: null, telefono: '669777000' + i, correo: null, direccion: 'Calle ' + i, rfc: null, direccion_fiscal: null,
  vendedor_id: i === 1 ? U.vendedor : U.vendedor2, activo: true, creado_en: '2026-12-01', prospecto: false }));
const productos = [
  { codigo: 620, nombre: 'Aguja de Veres', precio_lista: 400, descuento_distribuidores_pct: 0, stock: 10, stock_minimo: 8, activo: true, actualizado_en: '2026-12-08' },
  { codigo: 102, nombre: 'Electrodo 102', precio_lista: 950, descuento_distribuidores_pct: 0, stock: 20, stock_minimo: 2, activo: true, actualizado_en: '2026-12-08' },
];
const disp = [{ codigo: 620, stock: 10, apartado: 3, disponible: 7 }, { codigo: 102, stock: 20, apartado: 0, disponible: 20 }];
const marcas = [
  { marca_id: 1, texto: 'Surtir 2 solicitud(es) autorizada(s)', orden: 1001, hecho: true, marcado_por: null, marcado_en: new Date().toISOString(), origen: 'auto' },
  { marca_id: 2, texto: 'Revisar 1 producto(s) en o bajo el mínimo: 620', orden: 1005, hecho: null, marcado_por: null, marcado_en: null, origen: 'auto' },
];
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
      if (t === 'stock_disponible') return r.fulfill({ json: disp });
      if (t === 'mi_checklist_hoy') return r.fulfill({ json: marcas });
      if (t === 'tipo_cambio_vigente') return r.fulfill({ json: [{ fecha: null, valor: 17.34, fuente: 'Respaldo', es_respaldo: true, dias_atraso: null }] });
      if (t === 'reasignar_clientes') { const n = clientes.filter((c) => c.vendedor_id === b.p_de).length; clientes = clientes.map((c) => (c.vendedor_id === b.p_de ? { ...c, vendedor_id: b.p_a } : c)); return r.fulfill({ json: n }); }
      return r.fulfill({ json: null });
    }
    if (t === 'perfiles') return send(u.searchParams.get('id') ? perfiles.filter((x) => x.id === uid) : perfiles);
    if (t === 'clientes') return send(clientes);
    if (t === 'productos') return send(productos);
    if (t === 'v_alertas_stock') return send([{ codigo: 620, nombre: 'Aguja de Veres', stock: 10, apartado: 3, disponible: 7, stock_minimo: 8 }]);
    return send([]);
  });
  const ses = { access_token: 'x', refresh_token: 'x', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: rol + '@prueba.mx' } };
  await page.addInitScript((s) => localStorage.setItem('sb-zatoysspzhtpzfobzrzy-auth-token', JSON.stringify(s)), ses);
  return log;
}

{ // Almacén: catálogo con apartado/disponible, alerta y checklist
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await sesion(page, 'almacen');
  await page.goto(BASE + '/catalogo');
  const fila = page.locator('tr', { hasText: 'Aguja de Veres' });
  await fila.waitFor();
  const celdas = (await fila.locator('td').allInnerTexts()).map((x) => x.trim());
  ok(celdas.includes('10') && celdas.includes('3') && celdas.includes('7'), 'Catálogo: 620 con existencia 10, apartado 3 y disponible 7');
  ok(await fila.locator('.etiqueta.vencida', { hasText: '7' }).count() === 1, 'Disponible 7 ≤ mínimo 8 → en rojo, aunque la existencia sea 10');
  ok(await page.getByText(/1 producto\(s\) en o bajo el stock mínimo: 620 \(7\/8\)/).count() === 1, 'Aviso del catálogo con lo disponible (7/8)');
  await page.screenshot({ path: `${OUT}/C1_catalogo_apartado.png` });
  await page.goto(BASE + '/checklist');
  await page.getByText('Revisar 1 producto(s) en o bajo el mínimo: 620').waitFor();
  ok(await page.getByText('La app (ya no hay pendiente)').count() === 1, 'Punto resuelto: la app lo marcó sola');
  await page.getByRole('button', { name: 'Cómo se conecta' }).click();
  const mapa = page.getByTestId('mapa');
  ok(await mapa.getByText('Contado: aceptar el pedido al recibir el pago (1 semana o se cancela)').count() === 1 && await mapa.getByText('Surtir lo autorizado (el producto ya quedó apartado)').count() === 1,
    'Mapa «Cómo se conecta»: la cadena de puestos, visible también para almacén');
  await page.screenshot({ path: `${OUT}/C2_mapa_cadena.png`, fullPage: true });
  await page.close();
}
{ // Director: pasar todos los clientes de un vendedor dado de baja
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const log = await sesion(page, 'director');
  await page.goto(BASE + '/clientes');
  const aviso = page.getByTestId('clientes-bajas');
  await aviso.waitFor();
  ok(await aviso.getByText(/Beto Baja.*\(dado de baja\) tiene/).count() === 1 && (await aviso.innerText()).includes('2'), 'Aviso: Beto Baja (dado de baja) tiene 2 clientes');
  ok(!(await aviso.locator('option').allInnerTexts()).some((o) => o.includes('Beto')), 'Solo se puede pasar a vendedoras activas');
  await aviso.getByLabel('Pasar clientes de Beto Baja a').selectOption(U.vendedor);
  await aviso.getByLabel('Motivo Beto Baja').fill('Salió de la empresa');
  await page.screenshot({ path: `${OUT}/C3_reasignar_bajas.png` });
  await aviso.getByRole('button', { name: 'Pasar' }).click();
  await page.getByText('2 cliente(s) de Beto Baja pasaron a Ana Vendedora.').waitFor();
  const rr = log.find((x) => x.t === 'reasignar_clientes');
  ok(rr && rr.b.p_de === U.vendedor2 && rr.b.p_a === U.vendedor && rr.b.p_motivo === 'Salió de la empresa', 'Llama a reasignar_clientes con de, a y motivo');
  ok(await page.getByTestId('clientes-bajas').count() === 0, 'Ya sin clientes pendientes, el aviso desaparece');
  await page.close();
}
await browser.close();
console.log(resultados.join('\n'));
console.log(`\n${resultados.filter((r) => r.startsWith('PASA')).length}/${resultados.length} casos pasan`);
